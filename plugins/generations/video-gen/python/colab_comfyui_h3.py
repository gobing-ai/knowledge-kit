#!/usr/bin/env python3
"""MiniMax H3 first-frame motion worker for the Colab runtime (D91 R7, task 0459).

Contract (driven by `colab-runner.ts` through `KK_COLAB_ARGS`):

  --first-frame <uploaded image> --out-dir <remote dir> [--frames <n>]
  --api-graph <pinned json>      # defaults to the sibling comfyui-h3-i2v-api.json

Steps, each bounded by one deadline:
  1. restore the pinned weights through 0458's cache (`comfyui_model_cache.restore`) — no upstream
     download happens here;
  2. start ComfyUI on loopback and wait for `/object_info` to answer;
  3. verify every node the pinned graph needs is present — an image pinned to a newer ComfyUI fails
     here instead of producing a silent bad clip;
  4. submit the graph with the validated first frame, the fixed motion prompt and the bounded frame
     count, then poll `/history/<prompt_id>` until it reports the saved clip or the deadline passes;
  5. copy only the expected artifact (`clip-<i>.mp4`) into the out dir and print the worker result.

The narration is never regenerated: this worker produces a silent motion clip, and the shell keeps the
episode audio (`KK_COLAB_ARGS` carries no audio path on purpose).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import NoReturn

WORKER_RESULT_MARKER = "KK_COLAB_RESULT "
COMFYUI_URL = "http://127.0.0.1:8188"
DEFAULT_DEADLINE_SEC = 1500
POLL_INTERVAL_SEC = 3


def fail(message: str) -> NoReturn:
    print(f"colab_comfyui_h3: {message}", file=sys.stderr)
    raise SystemExit(1)


def http_json(url: str, payload: dict | None = None, timeout: int = 30) -> dict:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"} if data is not None else {},
        method="POST" if data is not None else "GET",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 — loopback only
        return json.loads(response.read().decode("utf-8"))


def load_graph(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise SystemExit(f"colab_comfyui_h3: api graph {path} is missing") from error
    except json.JSONDecodeError as error:
        raise SystemExit(f"colab_comfyui_h3: api graph {path} is not valid JSON: {error}") from error


def support_dir() -> Path:
    """Where the sibling modules, graph and manifest live.

    `colab exec --file` runs this source inside the VM's kernel, so its siblings are not next to it:
    the runner stages them into `KK_COLAB_SUPPORT_DIR` (default /content/kk-support). A local run, or
    a test, falls back to this file's own directory.
    """
    staged = Path(os.environ.get("KK_COLAB_SUPPORT_DIR", "/content/kk-support"))
    return staged if staged.is_dir() else Path(globals()["__file__"]).resolve().parent


def stage_first_frame(first_frame: Path, comfy_root: Path) -> str:
    """Copy the uploaded frame into ComfyUI's input/ folder, the only place LoadImage resolves names."""
    target_dir = comfy_root / "input"
    target_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(first_frame, target_dir / first_frame.name)
    return first_frame.name


def restore_weights(api_graph: dict, cache_dir: Path) -> dict:
    """Restore the pinned set through the verified cache; a missing cache is an operator step."""
    support = support_dir()
    if str(support) not in sys.path:
        sys.path.insert(0, str(support))
    manifest = support / api_graph["models"]["manifest"]
    from comfyui_model_cache import CacheError, load_manifest, restore
    from drive_client import DriveTransportError, drive_transport

    try:
        receipt = restore(load_manifest(manifest), cache_dir, drive_transport())
    except (CacheError, DriveTransportError) as error:
        fail(f"model restore failed: {error}")
    return receipt


def models_dir() -> Path:
    """Where weights restore: ComfyUI's own models/ folder, which its loaders read without extra config."""
    override = os.environ.get("KK_COMFYUI_MODELS")
    if override:
        return Path(override)
    return Path(os.environ.get("KK_COMFYUI_ROOT", "/content/ComfyUI")) / "models"


def runtime_commit(comfy_root: Path) -> str | None:
    """The checkout's real HEAD, so provenance reports what ran rather than what was pinned."""
    if not (comfy_root / ".git").exists():
        return None
    result = subprocess.run(  # noqa: S603 — fixed argv against the operator's checkout
        ["git", "-C", str(comfy_root), "rev-parse", "HEAD"], capture_output=True, text=True, check=False
    )
    return result.stdout.strip() or None if result.returncode == 0 else None


def ensure_comfyui(comfy_root: Path, repo: str, commit: str) -> None:
    """Bootstrap ComfyUI at the pinned commit when absent; an existing checkout is reused untouched."""
    if (comfy_root / "main.py").is_file():
        return
    steps = [
        ("clone", ["git", "clone", f"https://github.com/{repo}", str(comfy_root)]),
        ("checkout", ["git", "-C", str(comfy_root), "checkout", commit]),
        ("pip", ["pip", "install", "-r", str(comfy_root / "requirements.txt")]),
    ]
    for step, cmd in steps:
        result = subprocess.run(cmd, check=False)  # noqa: S603 — pinned repo/commit from comfyui-h3-i2v-api.json
        if result.returncode != 0:
            fail(f"comfyui bootstrap {step} failed (exit {result.returncode})")


def start_comfyui(graph: dict, deadline: float) -> subprocess.Popen:
    """Start ComfyUI on loopback; the pinned commit's server is the only supported target."""
    comfy_root = os.environ.get("KK_COMFYUI_ROOT", "/content/ComfyUI")
    if not Path(comfy_root, "main.py").is_file():
        fail(f"ComfyUI checkout not found at {comfy_root} (set KK_COMFYUI_ROOT)")
    process = subprocess.Popen(  # noqa: S603 — operator-provided checkout, fixed argv
        [sys.executable, "main.py", "--listen", "127.0.0.1", "--port", "8188"],
        cwd=comfy_root,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    while time.time() < deadline:
        try:
            http_json(f"{COMFYUI_URL}/object_info", timeout=5)
            return process
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(POLL_INTERVAL_SEC)
    process.terminate()
    fail("ComfyUI did not answer /object_info before the deadline")


def assert_nodes(object_info: dict, required: list[str]) -> None:
    missing = [node for node in required if node not in object_info]
    if missing:
        fail(f"the pinned graph needs node(s) this ComfyUI lacks: {', '.join(missing)}")


def build_prompt(api_graph: dict, first_frame_name: str, frames: int, save_node: str) -> dict:
    """The pinned I2V graph, with the attempted first frame and the bounded frame count.

    Mirrors upstream's `Image to Video (MiniMax H3)` blueprint at the pinned commit, minus the turbo
    LoRA (not in the cached set) and the audio decode (narration is the shell's, never the clip's).
    """
    request = api_graph["request"]
    models = api_graph["models"]
    # Loaders resolve names inside models/<kind>/, so they take the basename, not the cache path.
    name = lambda key: Path(models[key]).name  # noqa: E731
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": name("diffusion"), "weight_dtype": "default"}},
        "2": {
            "class_type": "CLIPLoader",
            "inputs": {"clip_name": name("textEncoder"), "type": "minimax", "device": "default"},
        },
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": name("videoVae")}},
        "4": {"class_type": "LoadImage", "inputs": {"image": first_frame_name}},
        "5": {
            "class_type": "MiniMaxH3ImageToVideo",
            "inputs": {
                "clip": ["2", 0],
                "vae": ["3", 0],
                "prompt": request["prompt"],
                "width": request["width"],
                "height": request["height"],
                "length": frames,
                "first_frame": ["4", 0],
            },
        },
        "6": {"class_type": "RandomNoise", "inputs": {"noise_seed": request["seed"]}},
        "7": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": request["sampler"]}},
        "8": {
            "class_type": "BasicScheduler",
            "inputs": {"model": ["1", 0], "scheduler": request["scheduler"], "steps": request["steps"], "denoise": 1.0},
        },
        "9": {"class_type": "BasicGuider", "inputs": {"model": ["1", 0], "conditioning": ["5", 0]}},
        "10": {
            "class_type": "SamplerCustomAdvanced",
            "inputs": {
                "noise": ["6", 0],
                "guider": ["9", 0],
                "sampler": ["7", 0],
                "sigmas": ["8", 0],
                "latent_image": ["5", 1],
            },
        },
        "11": {"class_type": "VAEDecode", "inputs": {"samples": ["10", 0], "vae": ["3", 0]}},
        "12": {"class_type": "CreateVideo", "inputs": {"images": ["11", 0], "fps": request["fps"]}},
        save_node: {
            "class_type": "SaveVideo",
            # SaveVideo's format/codec are nested DynamicCombos, addressed by dotted input keys.
            "inputs": {
                "video": ["12", 0],
                "filename_prefix": api_graph["outputs"]["fileNamePrefix"],
                "format": "mp4",
                "format.codec": "h264",
            },
        },
    }


def wait_for_output(prompt_id: str, deadline: float) -> dict:
    while time.time() < deadline:
        try:
            history = http_json(f"{COMFYUI_URL}/history/{prompt_id}")
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            time.sleep(POLL_INTERVAL_SEC)
            continue
        entry = history.get(prompt_id)
        if entry is not None:
            status = entry.get("status", {})
            if status.get("status_str") == "error":
                fail(f"ComfyUI reported an error for prompt {prompt_id}: {status.get('messages')}")
            if status.get("completed") is True or status.get("status_str") == "success":
                return entry
        time.sleep(POLL_INTERVAL_SEC)
    fail(f"ComfyUI produced no output for prompt {prompt_id} before the deadline")


def collect_artifact(entry: dict, api_graph: dict, out_path: Path) -> None:
    """Copy exactly one expected clip; reject missing, unexpected or out-of-directory artifacts."""
    accepted = tuple(api_graph["outputs"]["acceptedExtensions"])
    prefix = api_graph["outputs"]["fileNamePrefix"]
    expected_subfolder = str(Path(prefix).parent) if Path(prefix).parent != Path(".") else ""
    candidates: list[Path] = []
    for node_output in (entry.get("outputs") or {}).values():
        for key in ("images", "videos", "gifs"):
            for item in node_output.get(key) or []:
                filename = item.get("filename") if isinstance(item, dict) else None
                if not isinstance(filename, str) or not filename.endswith(accepted):
                    continue
                if not filename.startswith(Path(prefix).name):
                    continue
                # ComfyUI reports the prefix's directory as `subfolder`; anything else is not ours.
                if item.get("subfolder", "") != expected_subfolder:
                    continue
                candidates.append(Path(expected_subfolder, filename))
    if len(candidates) != 1:
        fail(f"expected exactly one {accepted} artifact from the H3 graph, got {len(candidates)}")
    chosen = candidates[0]
    if chosen.is_absolute() or ".." in chosen.parts:
        fail(f"ComfyUI reported an artifact outside its output directory: {chosen}")
    comfy_root = Path(os.environ.get("KK_COMFYUI_ROOT", "/content/ComfyUI"))
    source = comfy_root / "output" / chosen
    if not source.is_file():
        fail(f"ComfyUI reported {chosen} but {source} does not exist")
    shutil.copyfile(source, out_path)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="colab_comfyui_h3", description=__doc__)
    parser.add_argument("--first-frame", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--frames", type=int, default=None)
    parser.add_argument("--api-graph", default=str(support_dir() / "comfyui-h3-i2v-api.json"))
    parser.add_argument("--deadline-sec", type=int, default=DEFAULT_DEADLINE_SEC)
    args = parser.parse_args(list(argv) if argv is not None else None)

    graph = load_graph(Path(args.api_graph))
    # An explicit 0 is a refusal, not "use the default": the bound below is what catches it.
    frames = int(graph["request"]["frames"]) if args.frames is None else args.frames
    if frames < 1 or frames > 4 * int(graph["request"]["fps"]):
        fail(f"frames must be between 1 and 4 seconds at {graph['request']['fps']} fps (got {frames})")
    if (frames - 5) % 17 != 0:
        # H3 snaps length up to its 17k+5 grid, so an off-grid count would silently render longer.
        fail(f"frames must sit on the H3 17k+5 grid (5, 22, 39, 56, 73, 90; got {frames})")
    first_frame = Path(args.first_frame)
    if not first_frame.is_file() or first_frame.stat().st_size == 0:
        fail(f"first frame {first_frame} is missing or empty")
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    deadline = time.time() + args.deadline_sec
    comfy_root = Path(os.environ.get("KK_COMFYUI_ROOT", "/content/ComfyUI"))
    token_env = os.environ.get("KK_DRIVE_TOKEN_FILE")
    token_file = Path(token_env) if token_env else None
    if token_file is not None and token_file.is_file():
        os.chmod(token_file, 0o600)
    try:
        ensure_comfyui(comfy_root, graph["comfyui"]["repo"], graph["comfyui"]["commit"])
        cache_dir = models_dir()
        receipt = restore_weights(graph, cache_dir)
        process = start_comfyui(graph, deadline)
        try:
            info = http_json(f"{COMFYUI_URL}/object_info", timeout=30)
            assert_nodes(info, graph["comfyui"]["requiredNodes"])
            frame_name = stage_first_frame(first_frame, comfy_root)
            submitted = http_json(
                f"{COMFYUI_URL}/prompt",
                {"prompt": build_prompt(graph, frame_name, frames, graph["outputs"]["nodeId"]), "client_id": "kk-video"},
            )
            prompt_id = submitted.get("prompt_id")
            if not isinstance(prompt_id, str) or prompt_id == "":
                fail("ComfyUI accepted no prompt id")
            entry = wait_for_output(prompt_id, deadline)
            out_path = out_dir / "clip-0.mp4"
            collect_artifact(entry, graph, out_path)
        finally:
            process.terminate()
    finally:
        if token_file is not None:
            token_file.unlink(missing_ok=True)
    print(
        f"{WORKER_RESULT_MARKER}"
        + json.dumps(
            {
                "cache": "drive",
                "outputs": [str(out_path)],
                "provider": "comfyui-minimax-h3",
                "comfyuiCommit": graph["comfyui"]["commit"],
                "comfyuiRuntimeCommit": runtime_commit(comfy_root),
                "modelCache": {"verified": receipt.get("verified", False), "restored": len(receipt.get("restored", []))},
                "frames": frames,
            }
        )
    )
    return 0


if __name__ == "__main__":
    # The runner's argv contract is KK_COLAB_ARGS; inside the Colab kernel sys.argv is the kernel's own.
    remote_args = os.environ.get("KK_COLAB_ARGS")
    sys.exit(main(json.loads(remote_args) if remote_args is not None else None))
