"""MuseTalk lip-sync worker (Colab GPU, T4 by default).

Turns a host portrait plus the episode's spoken audio into a lip-synced presenter MP4 that the Remotion
shell composites full-frame (`avatar`) or as the hybrid-PiP bubble. A fresh VM is self-sufficient (0493,
AC1): `bootstrap` clones the pinned upstream commit, builds a Python 3.10 venv with uv, installs the
pinned packages and streams every inference weight to a `.part` that must match a sha256 measured on the
host before it replaces the final path. A checkout that already has `scripts/inference.py` and every
weight, each still matching its pin (`--repo`/`KK_MUSETALK_REPO`, or one this VM bootstrapped earlier)
skips all of that (AC2).

Follows 0451's cache convention (`HF_HOME=$KK_COLAB_CACHE_DIR/hf` when writable) and prints one

    KK_COLAB_RESULT {"cache": "drive"|"local", "outputs": ["..."], "videos": 1}

line for the local runner. Upstream's inference runs as a streamed child: what it prints is forwarded to
stderr as it arrives, and a nonzero exit reports `musetalk: inference failed: exit N` followed by its
last lines. The portrait is the operator's own (or one with recorded consent); this worker never fetches
or discovers a face.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections import deque
from collections.abc import Callable
from pathlib import Path
from typing import NamedTuple

RESULT_MARKER = "KK_COLAB_RESULT "
CHUNK_BYTES = 8 * 1024 * 1024
DOWNLOAD_TIMEOUT_S = 60
# Lines of the inference child's output kept for the failure block; the stream itself is forwarded in full.
INFERENCE_TAIL_LINES = 80

MUSETALK_REPO_URL = "https://github.com/TMElyralab/MuseTalk.git"
MUSETALK_COMMIT = "c7513c27150a86d8c11222a5058940269fd06196"
BOOTSTRAP_ROOT = Path("/content/kk-musetalk")
# Upstream's install line. Each torch project needs its own wheel page for uv (a bare `+cu118` pin does
# not resolve from the index root), and gdown is this worker's own need: the face-parse file is on Drive.
PYTORCH_WHEEL_INDEX = "https://download.pytorch.org/whl/cu118"
PYTORCH_PROJECTS = ("torch", "torchvision", "torchaudio")
PIP_PINS = ("torch==2.0.1+cu118", "torchvision==0.15.2+cu118", "torchaudio==2.0.2+cu118", "gdown")
MIM_PINS = ("mmengine", "mmcv==2.0.1", "mmdet==3.1.0", "mmpose==1.1.0")
# `mim install mmcv` picks a wheel by the running torch/CUDA; the cu118 + torch 2.0 page is that choice, spelled out.
MMCV_WHEEL_INDEX = "https://download.openmmlab.com/mmcv/dist/cu118/torch2.0.0/index.html"


class WeightFile(NamedTuple):
    relative_path: str  # relative to the checkout: upstream's `models/` tree, or a path its code reads directly
    url: str
    sha256: str  # measured on the host (0493): the hub's LFS oid, or a hash of the downloaded file


WEIGHTS: tuple[WeightFile, ...] = (
    WeightFile(
        "models/musetalkV15/unet.pth",
        "https://huggingface.co/TMElyralab/MuseTalk/resolve/c9ac4cdcedcae22c186fbbf67261961e246c4760/musetalkV15/unet.pth",
        "7ebf6c98c181e20838e4c0054e96e944ac60d5d692cc01db42839fe11b787007",
    ),
    WeightFile(
        "models/musetalkV15/musetalk.json",
        "https://huggingface.co/TMElyralab/MuseTalk/resolve/c9ac4cdcedcae22c186fbbf67261961e246c4760/musetalkV15/musetalk.json",
        "5b6923aee04d71692e0e9846c471e0a4ea07a4f686d39545e472bd4ba17e1b47",
    ),
    WeightFile(
        "models/sd-vae/config.json",
        "https://huggingface.co/stabilityai/sd-vae-ft-mse/resolve/31f26fdeee1355a5c34592e401dd41e45d25a493/config.json",
        "92d3dfb746fca211a2c9e019e285f8597412211728dce3c5bcf4eda0f2d62e7e",
    ),
    WeightFile(
        "models/sd-vae/diffusion_pytorch_model.bin",
        "https://huggingface.co/stabilityai/sd-vae-ft-mse/resolve/31f26fdeee1355a5c34592e401dd41e45d25a493/diffusion_pytorch_model.bin",
        "1b4889b6b1d4ce7ae320a02dedaeff1780ad77d415ea0d744b476155c6377ddc",
    ),
    WeightFile(
        "models/whisper/config.json",
        "https://huggingface.co/openai/whisper-tiny/resolve/169d4a4341b33bc18d8881c4b69c2e104e1cc0af/config.json",
        "ffdccec4f3211f4c63310f2b7098f309fe70f3952cedc5e4d11e43f5b2379b98",
    ),
    WeightFile(
        "models/whisper/pytorch_model.bin",
        "https://huggingface.co/openai/whisper-tiny/resolve/169d4a4341b33bc18d8881c4b69c2e104e1cc0af/pytorch_model.bin",
        "9607f98a2b22d9e229ae43c52ecea79dcede9e0c5cfae67e8da6eda86d8aac1d",
    ),
    WeightFile(
        "models/whisper/preprocessor_config.json",
        "https://huggingface.co/openai/whisper-tiny/resolve/169d4a4341b33bc18d8881c4b69c2e104e1cc0af/preprocessor_config.json",
        "9b5cd03a36fbb8a627c64d98a5b5b126ead95a77720723944487311f0110b666",
    ),
    WeightFile(
        "models/dwpose/dw-ll_ucoco_384.pth",
        "https://huggingface.co/yzd-v/DWPose/resolve/1a7144101628d69ee7a3768d1ee3a094070dc388/dw-ll_ucoco_384.pth",
        "0d9408b13cd863c4e95a149dd31232f88f2a12aa6cf8964ed74d7d97748c7a07",
    ),
    WeightFile(
        "models/face-parse-bisent/79999_iter.pth",
        "https://drive.google.com/uc?id=154JgKpzCPW82qINcVieuPH3fZ2e0P812",
        "468e13ca13a9b43cc0881a9f99083a430e9c0a38abd935431d1c28ee94b26567",
    ),
    WeightFile(
        "models/face-parse-bisent/resnet18-5c106cde.pth",
        "https://download.pytorch.org/models/resnet18-5c106cde.pth",
        "5c106cde386e87d4033832f2996f5493238eda96ccf559d1d62760c4de0613f8",
    ),
    # Not in upstream's download_weights.sh: its SFD face detector fetches this pickle itself on first
    # use (musetalk/utils/face_detection/detection/sfd/sfd_detector.py), so the path is the one that
    # code reads before it would reach for the network; pinned, the run loads no unverified model.
    WeightFile(
        "musetalk/utils/face_detection/detection/sfd/s3fd.pth",
        "https://www.adrianbulat.com/downloads/python-fan/s3fd-619a316812.pth",
        "619a31681264d3f7f7fc7a16a42cbbe8b23f31a256f75a366e5a1bcd59b33543",
    ),
)


class BootstrapError(RuntimeError):
    """A bootstrap step broke; `step` is the frozen name the failure line reports."""

    def __init__(self, step: str, error: BaseException) -> None:
        super().__init__(str(error) or type(error).__name__)
        self.step = step


class InferenceError(RuntimeError):
    """Upstream's inference exited nonzero; `tail` is the last lines it printed, for the failure block."""

    def __init__(self, exit_code: int, tail: list[str]) -> None:
        super().__init__(f"exit {exit_code}")
        self.tail = tail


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


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(CHUNK_BYTES), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_weight(weight: WeightFile, dest: Path, python: Path) -> None:
    """Stream `weight` to a sibling `.part`, verify the pinned sha256, then replace `dest`.

    A file already at `dest` with the pinned hash is left alone (same-VM rerun). The `.part` never
    survives a failure, so nothing unverified is ever found at `dest`.
    """
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file() and file_sha256(dest) == weight.sha256:
        return
    part = dest.with_name(dest.name + ".part")
    try:
        if weight.url.startswith("https://drive.google.com/"):
            # Drive answers a plain GET with an HTML confirm page; gdown is what upstream's script uses.
            subprocess.run([str(python), "-m", "gdown", weight.url, "-O", str(part)], check=True)
        else:
            with urllib.request.urlopen(weight.url, timeout=DOWNLOAD_TIMEOUT_S) as response, part.open("wb") as sink:
                shutil.copyfileobj(response, sink, CHUNK_BYTES)
        actual = file_sha256(part)
        if actual != weight.sha256:
            raise ValueError(f"{weight.relative_path}: sha256 mismatch (expected {weight.sha256}, got {actual})")
        part.replace(dest)
    finally:
        part.unlink(missing_ok=True)


def uv_binary() -> str:
    """The `uv` the venv step installed into the kernel, wherever pip put its console script."""
    from uv import find_uv_bin  # noqa: PLC0415 - not importable until the venv step has installed uv

    return find_uv_bin()


def install(python: Path, *args: object, cwd: Path | None = None) -> None:
    subprocess.run([uv_binary(), "pip", "install", "--python", str(python), *map(str, args)], check=True, cwd=cwd)


def checkout(repo: Path) -> None:
    if not (repo / ".git").is_dir():
        subprocess.run(["git", "clone", MUSETALK_REPO_URL, str(repo)], check=True)
    subprocess.run(["git", "-C", str(repo), "checkout", "--detach", MUSETALK_COMMIT], check=True)


def create_venv(venv: Path) -> None:
    if shutil.which("ffmpeg") is None:
        # upstream's inference.py shells out to ffmpeg to encode and mux; README's prerequisite, verbatim.
        subprocess.run(["apt-get", "update"], check=True)
        subprocess.run(["apt-get", "install", "-y", "ffmpeg"], check=True)
    subprocess.run([sys.executable, "-m", "pip", "install", "uv"], check=True)
    if not (venv / "bin" / "python").exists():
        subprocess.run([uv_binary(), "venv", "--python", "3.10", str(venv)], check=True)


def mmlab_build_config(root: Path) -> Path:
    """mmpose still depends on `chumpy`, an sdist whose build imports pip; uv's file says so for uv."""
    root.mkdir(parents=True, exist_ok=True)
    (root / "uv.toml").write_text('[extra-build-dependencies]\nchumpy = ["pip"]\n', encoding="utf-8")
    return root


def bootstrap(root: Path | None = None) -> tuple[Path, Path]:
    """Build what a fresh VM lacks and return `(checkout, venv python)`.

    Every step is named, so a failure reports where the bootstrap broke (AC3), and timed on stderr: the
    bootstrap/inference split against the 600 s budget is the evidence a live run must leave behind.
    """
    root = root or BOOTSTRAP_ROOT
    repo, venv = root / "repo", root / "venv"
    python = venv / "bin" / "python"
    find_links = [
        flag for project in PYTORCH_PROJECTS for flag in ("--find-links", f"{PYTORCH_WHEEL_INDEX}/{project}/")
    ]
    steps: dict[str, Callable[[], object]] = {
        "clone": lambda: checkout(repo),
        "venv": lambda: create_venv(venv),
        "pip": lambda: install(python, "-r", repo / "requirements.txt", *PIP_PINS, *find_links),
        "mim": lambda: install(
            python, *MIM_PINS, "--only-binary", "mmcv", "--find-links", MMCV_WHEEL_INDEX, cwd=mmlab_build_config(root)
        ),
        "weights": lambda: [fetch_weight(weight, repo / weight.relative_path, python) for weight in WEIGHTS],
    }
    started = time.monotonic()
    for step, action in steps.items():
        step_started = time.monotonic()
        print(f"musetalk: bootstrap {step}: start", file=sys.stderr)
        try:
            action()
        except Exception as error:  # noqa: BLE001 - the runner turns this into a hard failure
            raise BootstrapError(step, error) from error
        print(f"musetalk: bootstrap {step}: done in {time.monotonic() - step_started:.0f}s", file=sys.stderr)
    print(f"musetalk: bootstrap finished in {time.monotonic() - started:.0f}s", file=sys.stderr)
    return repo, python


def is_prepared(repo: Path) -> bool:
    """Upstream's entry point plus every weight present with its pinned sha256 (a mismatch is never trusted)."""
    if not (repo / "scripts" / "inference.py").is_file():
        return False
    return all(
        (path := repo / weight.relative_path).is_file() and file_sha256(path) == weight.sha256 for weight in WEIGHTS
    )


def resolve_repo(explicit: str | None, root: Path | None = None) -> tuple[Path, Path]:
    """A prepared checkout wins over the bootstrap: the explicit one, then one this VM built earlier."""
    root = root or BOOTSTRAP_ROOT
    candidates = [(Path(explicit), Path(sys.executable))] if explicit else []
    candidates.append((root / "repo", root / "venv" / "bin" / "python"))
    for repo, python in candidates:
        if python.is_file() and is_prepared(repo):
            return repo, python
    return bootstrap(root)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="colab_musetalk", description=__doc__)
    parser.add_argument("--portrait", required=True, help="host portrait image")
    parser.add_argument("--audio", required=True, help="spoken audio to lip-sync to")
    parser.add_argument("--out", default="/content/kk-video/presenter.mp4")
    parser.add_argument("--repo", default=os.environ.get("KK_MUSETALK_REPO"), help="prepared MuseTalk checkout")
    return parser.parse_args(argv)


def run_inference(argv: list[str], cwd: Path) -> None:
    """Run upstream's inference, forwarding what it prints to stderr as it arrives; raise on a nonzero exit.

    A pipe, not `subprocess.run(check=True)`: the Colab kernel forwards only Python-level `sys.stderr`,
    so a child's own fd 2 never reaches `colab exec` (a live run failed with no captured cause).
    """
    tail: deque[str] = deque(maxlen=INFERENCE_TAIL_LINES)
    with subprocess.Popen(
        argv,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",  # one undecodable byte must not kill a running inference
        # The child's stdout is a pipe, so its Python block-buffers it; unbuffered, a child that is killed
        # has already handed over every line it printed.
        env={
            **os.environ,
            "PYTHONUNBUFFERED": "1",
            # The Colab kernel exports its own `module://matplotlib_inline.backend_inline` for its Python 3.13; the
            # venv child has no matplotlib_inline and dies at import (session 2, 2026-12-05). Agg is headless.
            "MPLBACKEND": "Agg",
        },
    ) as child:
        for raw in child.stdout:
            line = raw.rstrip("\n")
            tail.append(line)
            print(line, file=sys.stderr, flush=True)
        code = child.wait()
    if code != 0:
        raise InferenceError(code, list(tail))


def render_presenter(repo: Path, python: Path, portrait: Path, audio: Path, out_path: Path) -> None:
    if not (repo / "scripts" / "inference.py").is_file():
        raise FileNotFoundError(f"MuseTalk checkout not found at {repo}")
    with tempfile.TemporaryDirectory(prefix="kk-musetalk-", dir=out_path.parent) as work_dir:
        scratch = Path(work_dir)
        config = scratch / "inference.json"
        config.write_text(json.dumps({"presenter": {
            "video_path": str(portrait), "audio_path": str(audio), "result_name": out_path.name,
        }}), encoding="utf-8")
        result_dir = scratch / "results"
        run_inference([
            str(python), "-m", "scripts.inference",
            "--inference_config", str(config),
            "--result_dir", str(result_dir),
            "--unet_model_path", "models/musetalkV15/unet.pth",
            "--unet_config", "models/musetalkV15/musetalk.json",
            "--version", "v15", "--use_float16",
        ], cwd=repo)
        (result_dir / "v15" / out_path.name).replace(out_path)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    portrait = Path(args.portrait)
    audio = Path(args.audio)
    for label, path in (("portrait", portrait), ("audio", audio)):
        if not path.is_file():
            print(f"musetalk: {label} missing: {path}", file=sys.stderr)
            return 1

    import torch  # late: argument errors never pay the torch import

    if not torch.cuda.is_available():
        print("musetalk: no CUDA device on this runtime", file=sys.stderr)
        return 1

    cache = choose_cache()
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        repo, python = resolve_repo(args.repo)
        started = time.monotonic()
        render_presenter(repo, python, portrait.resolve(), audio.resolve(), out_path)
    except BootstrapError as error:
        print(f"musetalk: bootstrap failed: {error.step}: {error}", file=sys.stderr)
        return 1
    except InferenceError as error:
        print(f"musetalk: inference failed: {error}", file=sys.stderr)
        for line in error.tail:
            print(line, file=sys.stderr)
        return 1
    except Exception as error:  # noqa: BLE001 - the runner turns this into a hard failure
        print(f"musetalk: synthesis failed: {error}", file=sys.stderr)
        return 1
    print(f"musetalk: inference: done in {time.monotonic() - started:.0f}s", file=sys.stderr)

    if not out_path.is_file():
        print(f"musetalk: no output written at {out_path}", file=sys.stderr)
        return 1
    print(RESULT_MARKER + json.dumps({"cache": cache, "outputs": [str(out_path)], "videos": 1}))
    return 0


if __name__ == "__main__":
    remote_args = os.environ.get("KK_COLAB_ARGS")
    raise SystemExit(main(json.loads(remote_args) if remote_args is not None else sys.argv[1:]))
