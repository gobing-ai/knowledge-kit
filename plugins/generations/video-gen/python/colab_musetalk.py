"""MuseTalk lip-sync worker (Colab GPU, T4 by default).

Turns a host portrait plus the episode's spoken audio into a lip-synced presenter MP4 that the
Remotion shell composites full-frame (`avatar`) or as the hybrid-PiP bubble. Follows 0451's cache
convention (`HF_HOME=$KK_COLAB_CACHE_DIR/hf` when writable) and prints one

    KK_COLAB_RESULT {"cache": "drive"|"local", "outputs": ["..."], "videos": 1}

line for the local runner. The portrait is the operator's own (or one with recorded consent); this
worker never fetches or discovers a face.

Fresh-VM bootstrap (0493): the runner never reuses a VM, so unless `--repo` / `KK_MUSETALK_REPO` names
a prepared checkout with every weight, the worker clones MuseTalk at a pinned commit, builds an isolated
Python 3.10 env with upstream's pins (they cannot coexist with the Colab kernel's packages), fetches the
v15 weights from pinned URLs verified by sha256, and runs inference with that env's interpreter.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import NamedTuple

RESULT_MARKER = "KK_COLAB_RESULT "

MUSETALK_REPO_URL = "https://github.com/TMElyralab/MuseTalk.git"
MUSETALK_COMMIT = "c7513c27150a86d8c11222a5058940269fd06196"
BOOTSTRAP_ROOT = Path("/content/kk-musetalk")
TORCH_INDEX = "https://download.pytorch.org/whl/cu118"
PIP_PINS = ["torch==2.0.1", "torchvision==0.15.2", "torchaudio==2.0.2"]
MIM_PINS = ["mmengine", "mmcv==2.0.1", "mmdet==3.1.0", "mmpose==1.1.0"]
# Prebuilt mmcv wheels for torch 2.0 / cu118, so mmcv is never compiled on the VM.
MMCV_FIND_LINKS = "https://download.openmmlab.com/mmcv/dist/cu118/torch2.0/index.html"
# mmpose's chumpy and xtcocotools sdists import pip / numpy at build time without declaring them.
NO_ISOLATION = ["chumpy", "xtcocotools"]


class WeightFile(NamedTuple):
    relative_path: str  # under <repo>/models/, where upstream inference reads it
    url: str
    sha256: str


def _hf(repo: str, revision: str, path: str) -> str:
    return f"https://huggingface.co/{repo}/resolve/{revision}/{path}"


_MUSETALK_HF = ("TMElyralab/MuseTalk", "c9ac4cdcedcae22c186fbbf67261961e246c4760")
_VAE_HF = ("stabilityai/sd-vae-ft-mse", "31f26fdeee1355a5c34592e401dd41e45d25a493")
_WHISPER_HF = ("openai/whisper-tiny", "169d4a4341b33bc18d8881c4b69c2e104e1cc0af")
_DWPOSE_HF = ("yzd-v/DWPose", "1a7144101628d69ee7a3768d1ee3a094070dc388")
# Upstream download_weights.sh sources at MUSETALK_COMMIT, minus the unused v1.0 and SyncNet weights and
# its unpinned hf-mirror endpoint; sha256 measured 2026-12-05.
WEIGHTS: list[WeightFile] = [
    WeightFile("musetalkV15/unet.pth", _hf(*_MUSETALK_HF, "musetalkV15/unet.pth"),
               "7ebf6c98c181e20838e4c0054e96e944ac60d5d692cc01db42839fe11b787007"),
    WeightFile("musetalkV15/musetalk.json", _hf(*_MUSETALK_HF, "musetalkV15/musetalk.json"),
               "5b6923aee04d71692e0e9846c471e0a4ea07a4f686d39545e472bd4ba17e1b47"),
    WeightFile("sd-vae/config.json", _hf(*_VAE_HF, "config.json"),
               "92d3dfb746fca211a2c9e019e285f8597412211728dce3c5bcf4eda0f2d62e7e"),
    WeightFile("sd-vae/diffusion_pytorch_model.bin", _hf(*_VAE_HF, "diffusion_pytorch_model.bin"),
               "1b4889b6b1d4ce7ae320a02dedaeff1780ad77d415ea0d744b476155c6377ddc"),
    WeightFile("whisper/config.json", _hf(*_WHISPER_HF, "config.json"),
               "ffdccec4f3211f4c63310f2b7098f309fe70f3952cedc5e4d11e43f5b2379b98"),
    WeightFile("whisper/pytorch_model.bin", _hf(*_WHISPER_HF, "pytorch_model.bin"),
               "9607f98a2b22d9e229ae43c52ecea79dcede9e0c5cfae67e8da6eda86d8aac1d"),
    WeightFile("whisper/preprocessor_config.json", _hf(*_WHISPER_HF, "preprocessor_config.json"),
               "9b5cd03a36fbb8a627c64d98a5b5b126ead95a77720723944487311f0110b666"),
    WeightFile("dwpose/dw-ll_ucoco_384.pth", _hf(*_DWPOSE_HF, "dw-ll_ucoco_384.pth"),
               "0d9408b13cd863c4e95a149dd31232f88f2a12aa6cf8964ed74d7d97748c7a07"),
    # upstream's gdown id, fetched directly (the confirm=t endpoint serves the file without gdown)
    WeightFile("face-parse-bisent/79999_iter.pth",
               "https://drive.usercontent.google.com/download?id=154JgKpzCPW82qINcVieuPH3fZ2e0P812"
               "&export=download&confirm=t",
               "468e13ca13a9b43cc0881a9f99083a430e9c0a38abd935431d1c28ee94b26567"),
    WeightFile("face-parse-bisent/resnet18-5c106cde.pth", "https://download.pytorch.org/models/resnet18-5c106cde.pth",
               "5c106cde386e87d4033832f2996f5493238eda96ccf559d1d62760c4de0613f8"),
]


class BootstrapError(RuntimeError):
    def __init__(self, step: str, cause: object) -> None:
        super().__init__(f"{step}: {cause}")
        self.step = step


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_weight(weight: WeightFile, dest: Path) -> None:
    """Download to `<dest>.part`, verify sha256, then move into place; never leave a bad file behind."""
    if dest.is_file() and _sha256(dest) == weight.sha256:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    digest = hashlib.sha256()
    try:
        with urllib.request.urlopen(weight.url, timeout=60) as response, part.open("wb") as out:
            for chunk in iter(lambda: response.read(1 << 20), b""):
                digest.update(chunk)
                out.write(chunk)
        if digest.hexdigest() != weight.sha256:
            raise ValueError(f"sha256 mismatch for {weight.relative_path}: got {digest.hexdigest()}")
        part.replace(dest)
    finally:
        part.unlink(missing_ok=True)


def prepared(repo: Path) -> bool:
    """A checkout the operator prepared: upstream inference plus every weight at its upstream path."""
    return (repo / "scripts" / "inference.py").is_file() and all(
        (repo / "models" / w.relative_path).is_file() for w in WEIGHTS)


def _echo_run(cmd: list[str], **kwargs: object) -> None:
    """Run a child, streaming its merged output line by line into this process's stderr.

    Colab exec runs the worker inside the IPython kernel, where an inheriting child writes to the
    kernel's real fds, outside the captured cell streams, so its traceback never reached the worker log.
    Streaming (not capture-at-exit) keeps the progress of a run the runner kills at its deadline.
    """
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, **kwargs) as proc:
        for line in proc.stdout:
            sys.stderr.write(line)
            sys.stderr.flush()
    if proc.returncode != 0:
        raise subprocess.CalledProcessError(proc.returncode, cmd)


def _run(step: str, cmd: list[str], **kwargs: object) -> None:
    try:
        _echo_run(cmd, **kwargs)
    except (OSError, subprocess.CalledProcessError) as error:
        raise BootstrapError(step, error) from error


def bootstrap(root: Path) -> tuple[Path, Path]:
    """Clone, build the env and fetch weights under `root`; returns (checkout, env python). Rerun-safe."""
    repo, venv = root / "repo", root / "venv"
    python = venv / "bin" / "python"
    root.mkdir(parents=True, exist_ok=True)
    if not (repo / ".git").exists():
        _run("clone", ["git", "clone", "--quiet", MUSETALK_REPO_URL, str(repo)])
    _run("clone", ["git", "-C", str(repo), "checkout", "--quiet", MUSETALK_COMMIT])
    uv = [sys.executable, "-m", "uv"]
    if not python.exists():
        _run("venv", [sys.executable, "-m", "pip", "install", "-q", "uv"])
        _run("venv", [*uv, "venv", "--quiet", "--python", "3.10", str(venv)])
    install = [*uv, "pip", "install", "--quiet", "--python", str(python)]
    _run("pip", [*install, *PIP_PINS, "--index-url", TORCH_INDEX])
    _run("pip", [*install, "-r", str(repo / "requirements.txt"), "pip", "setuptools==69.5.1", "wheel"])  # mmengine needs pkg_resources
    no_isolation = [arg for name in NO_ISOLATION for arg in ("--no-build-isolation-package", name)]
    _run("mim", [*install, *MIM_PINS, "--find-links", MMCV_FIND_LINKS, *no_isolation])
    for weight in WEIGHTS:
        try:
            fetch_weight(weight, repo / "models" / weight.relative_path)
        except Exception as error:  # noqa: BLE001 - any download or checksum failure is the weights step
            raise BootstrapError("weights", error) from error
    return repo, python


def choose_cache() -> str:
    """Point HF_HOME at the Drive cache when writable; report which one we landed on."""
    cache_root = os.environ.get("KK_COLAB_CACHE_DIR", "").strip()
    drive = Path("/content/drive")
    if cache_root and Path(cache_root).is_relative_to(drive) and not drive.is_mount():
        return "local"
    if cache_root:
        hf_home = Path(cache_root) / "hf"
        try:
            hf_home.mkdir(parents=True, exist_ok=True)
            probe = hf_home / ".kk-write-probe"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
            os.environ["HF_HOME"] = str(hf_home)
            return "drive"
        except OSError as error:
            print(f"musetalk: Drive cache unusable ({error}); using VM-local HF_HOME", file=sys.stderr)
    return "local"


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="colab_musetalk", description=__doc__)
    parser.add_argument("--portrait", required=True, help="host portrait image")
    # Repeatable paired --audio/--out: one segment per pair, rendered sequentially in one session.
    parser.add_argument("--audio", action="append", required=True,
                        help="spoken audio to lip-sync to (repeatable, paired with --out)")
    parser.add_argument("--out", action="append", default=None,
                        help="output mp4 for the matching --audio (repeatable)")
    parser.add_argument("--repo", default=os.environ.get("KK_MUSETALK_REPO") or None,
                        help="prepared MuseTalk checkout with weights; omitted = bootstrap on this VM")
    return parser.parse_args(argv)


def _child_env() -> dict[str, str]:
    """The kernel's env minus what breaks the isolated 3.10 env: Colab's inline matplotlib backend
    (rejected by upstream's matplotlib at import) and its package path."""
    env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    env["MPLBACKEND"] = "Agg"
    env["PYTHONUNBUFFERED"] = "1"  # streamed by _echo_run; a piped child block-buffers otherwise
    return env


def render_presenter(repo: Path, python: Path, portrait: Path, audio: Path, out_path: Path) -> None:
    with tempfile.TemporaryDirectory(prefix="kk-musetalk-", dir=out_path.parent) as work_dir:
        scratch = Path(work_dir)
        config = scratch / "inference.json"
        config.write_text(json.dumps({"presenter": {
            "video_path": str(portrait), "audio_path": str(audio), "result_name": out_path.name,
        }}), encoding="utf-8")
        result_dir = scratch / "results"
        _echo_run([
            str(python), "-m", "scripts.inference",
            "--inference_config", str(config),
            "--result_dir", str(result_dir),
            "--unet_model_path", "models/musetalkV15/unet.pth",
            "--unet_config", "models/musetalkV15/musetalk.json",
            "--version", "v15", "--use_float16",
        ], cwd=repo, env=_child_env())
        (result_dir / "v15" / out_path.name).replace(out_path)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    portrait = Path(args.portrait)
    audios = [Path(audio) for audio in args.audio]
    outs_raw = args.out if args.out else ["/content/kk-video/presenter.mp4"]
    if len(outs_raw) != len(audios):
        print(f"musetalk: {len(audios)} --audio value(s) need the same number of --out values (got {len(outs_raw)})",
              file=sys.stderr)
        return 1
    for label, path in [("portrait", portrait), *(("audio", audio) for audio in audios)]:
        if not path.is_file():
            print(f"musetalk: {label} missing: {path}", file=sys.stderr)
            return 1

    import torch  # late: argument errors never pay the torch import

    if not torch.cuda.is_available():
        print("musetalk: no CUDA device on this runtime", file=sys.stderr)
        return 1

    cache = choose_cache()
    out_paths = [Path(out).resolve() for out in outs_raw]
    for out_path in out_paths:
        out_path.parent.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    if args.repo and prepared(Path(args.repo)):
        repo, python = Path(args.repo), Path(sys.executable)
    else:
        try:
            repo, python = bootstrap(BOOTSTRAP_ROOT)
        except BootstrapError as error:
            print(f"musetalk: bootstrap failed: {error}", file=sys.stderr)
            return 1
    print(f"musetalk: env ready after {time.monotonic() - started:.1f}s", file=sys.stderr, flush=True)
    for audio, out_path in zip(audios, out_paths):
        try:
            render_presenter(repo, python, portrait.resolve(), audio.resolve(), out_path)
        except Exception as error:  # noqa: BLE001 - the runner turns this into a hard failure
            print(f"musetalk: synthesis failed: {error}", file=sys.stderr)
            return 1
        if not out_path.is_file():
            print(f"musetalk: no output written at {out_path}", file=sys.stderr)
            return 1

    print(f"musetalk: inference done after {time.monotonic() - started:.1f}s", file=sys.stderr, flush=True)
    print(RESULT_MARKER + json.dumps(
        {"cache": cache, "outputs": [str(out_path) for out_path in out_paths], "videos": len(out_paths)}))
    return 0


if __name__ == "__main__":
    remote_args = os.environ.get("KK_COLAB_ARGS")
    raise SystemExit(main(json.loads(remote_args) if remote_args is not None else sys.argv[1:]))
