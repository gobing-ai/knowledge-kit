#!/usr/bin/env python3
"""0492 R4 measurement spike: the shipped distilled Wan2.1 path on one rented A100.

A deployment step, not a worker: `main` runs the *shipped* `colab_wan21_i2v` functions (`choose_lora`,
`choose_weights` → `restore_from_drive`, `load_pipeline`, `render_clip`) and prints one machine-readable
line per phase, each as soon as it ends:

    SPIKE {"phase": "gpu"|"install"|"env"|"drive-restore"|"lora-acquire"|"lora-layout"|"hub-download"|"load"|"render", ...}

A failed phase prints its line with `"error"` and stops the spike (exit 1, no `KK_COLAB_RESULT`), so
whatever finished is still on record. The go/no-go sum is computed by the local driver from these lines.

Phase order is fail-fast, not the worker's: the cheap gates (diffusers/peft, the LoRA and its key layout)
run before the 90 GB snapshot, so an environment that cannot load the LoRA costs a minute, not a session.
Timings inside `load_pipeline` come from transparent wrappers on diffusers' pipeline methods; the shipped
function itself is untouched. The staged Drive token is removed exactly as the worker's `main` removes it.
"""

from __future__ import annotations

import functools
import hashlib
import importlib
import json
import os
import platform
import struct
import sys
import time
from collections.abc import Callable, Mapping
from pathlib import Path

_staged = Path(os.environ.get("KK_COLAB_SUPPORT_DIR") or "/content")  # the staged siblings, as the worker's support_dir resolves them
sys.path.insert(0, str(_staged if _staged.is_dir() else Path(__file__).resolve().parent))

import colab_wan21_i2v as worker  # noqa: E402  the shipped worker: every measured function is called from here

SPIKE_MARKER = "SPIKE "
RENDERS = 2
"""The last diffusers release WITHOUT `_convert_non_diffusers_wan_lora_to_diffusers` is 0.32.0: below this floor
every load of the pinned original-layout LoRA raises (0492 R4 source sweep of releases 0.30.0–0.43.0)."""
DIFFUSERS_CONVERTER_FLOOR = (0, 33, 0)
"""From here the converter also maps `head.head.diff`; earlier releases silently drop it."""
DIFFUSERS_HEAD_DIFF_FLOOR = (0, 34, 0)
CONVERTER_MODULE = "diffusers.loaders.lora_conversion_utils"
CONVERTER_NAME = "_convert_non_diffusers_wan_lora_to_diffusers"
# The diffusers pipeline methods `load_pipeline` calls, by the field each one's seconds are reported under.
LOAD_MARKS = {
    "from_pretrained": "pipelineSec",
    "load_lora_weights": "loraLoadSec",
    "fuse_lora": "loraFuseSec",
    "enable_model_cpu_offload": "offloadSec",
}


def emit(phase: str, **fields: object) -> None:
    print(SPIKE_MARKER + json.dumps({"phase": phase, **fields}, sort_keys=True), flush=True)


def _sec(start: float) -> float:
    return round(time.monotonic() - start, 1)


def _version(text: str) -> tuple[int, ...]:
    """`0.35.0.dev0` → (0, 35, 0): only the leading numeric segments order versions."""
    parts: list[int] = []
    for segment in text.split("."):
        if not segment.isdigit():
            break
        parts.append(int(segment))
    return tuple(parts)


def environment_gate() -> dict[str, object]:
    """What decides whether this VM can load the pinned LoRA: diffusers' version against the converter floor,
    with both versions and the converter's actual presence on record."""
    import diffusers

    try:
        peft_version: str | None = str(importlib.import_module("peft").__version__)
        peft_error: str | None = None
    except ImportError as error:
        peft_version, peft_error = None, f"{type(error).__name__}: {error}"
    try:  # the converter is private API: its presence is observed, never the thing the gate hangs on
        converter = hasattr(importlib.import_module(CONVERTER_MODULE), CONVERTER_NAME)
    except ImportError:
        converter = False
    version = _version(str(diffusers.__version__))
    return {
        "diffusers": diffusers.__version__,
        "peft": peft_version,
        "peftError": peft_error,
        "loraConverter": converter,
        "converterFloor": ".".join(map(str, DIFFUSERS_CONVERTER_FLOOR)),
        "headDiffMapped": version >= DIFFUSERS_HEAD_DIFF_FLOOR,
        "verdict": "ok" if version >= DIFFUSERS_CONVERTER_FLOOR else "unsupported",
    }


def lora_header(path: Path) -> dict[str, object]:
    """The LoRA's key layout from the safetensors header alone (stdlib): which naming scheme, and how many
    `.diff`/`.diff_b` delta tensors it carries — the ones diffusers' converter drops."""
    with path.open("rb") as handle:
        (length,) = struct.unpack("<Q", handle.read(8))
        header: Mapping[str, object] = json.loads(handle.read(length))
    tensors = {name: meta for name, meta in header.items() if name != "__metadata__"}
    names = sorted(tensors)
    return {
        # diffusers' own rule (`WanLoraLoaderMixin.load_lora_weights`): every key must contain "lora".
        "layout": "diffusers" if all("lora" in name for name in names) else "original",
        "tensors": len(names),
        "dtypes": sorted({str(meta["dtype"]) for meta in tensors.values() if isinstance(meta, dict)}),
        "prefixes": sorted({name.split(".", 1)[0] for name in names}),
        "deltaTensors": sum(name.endswith((".diff", ".diff_b")) for name in names),
    }


def time_pipeline_methods(marks: dict[str, float]) -> None:
    """Wrap the four diffusers pipeline methods `load_pipeline` calls so each reports its own seconds."""
    from diffusers import WanImageToVideoPipeline

    for name in LOAD_MARKS:
        original = getattr(WanImageToVideoPipeline, name)

        @functools.wraps(original)
        def timed(
            self: object, *args: object, _original: Callable[..., object] = original, _name: str = name, **kwargs: object
        ) -> object:
            start = time.monotonic()
            try:
                return _original(self, *args, **kwargs)  # a classmethod arrives already bound: `self` is its first real argument
            finally:
                marks[_name] = _sec(start)  # bound as a default: the loop variable would be late-bound

        setattr(WanImageToVideoPipeline, name, timed)


def _timed(phase: str, fn: Callable[[], dict[str, object]]) -> dict[str, object] | None:
    """Run one phase and print its line: the result, or the error that stopped the spike (`None`)."""
    start = time.monotonic()
    try:
        fields = fn()
    except Exception as error:  # noqa: BLE001 - the line is the evidence; the spike stops at the first failure
        emit(phase, sec=_sec(start), error=f"{type(error).__name__}: {error}")
        return None
    emit(phase, sec=_sec(start), **fields)
    return fields


def _sha256(path: Path) -> str:
    sha = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(8 * 1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def main(argv: list[str]) -> int:
    args = worker.parse_args(argv)  # the worker's own contract: --images, --out-dir, --model, --seconds, --steps, --offload
    images = [Path(path) for path in args.images]
    missing = [str(path) for path in images if not path.is_file()]
    if missing:
        print(f"spike: input image(s) missing: {', '.join(missing)}", file=sys.stderr)
        return 1

    import torch

    if not torch.cuda.is_available():
        print("spike: no CUDA device on this runtime", file=sys.stderr)
        return 1
    name = torch.cuda.get_device_name(0)
    if "T4" in name:  # the worker's refusal: the 14B checkpoint does not fit
        print(f"spike: refused on {name} — the 14B checkpoint needs an A100 (or an L4 with offload)", file=sys.stderr)
        return 1
    emit(
        "gpu",
        name=name,
        vramGiB=round(torch.cuda.get_device_properties(0).total_memory / 2**30, 1),
        torch=torch.__version__,
        python=platform.python_version(),
    )

    worker.choose_hf_home()
    token_env = os.environ.get(worker.TOKEN_ENV)
    token_file = Path(token_env) if token_env else None
    shipped_restore = worker.restore_from_drive
    try:
        installed = _timed("install", lambda: {"ftfy": worker.ensure_ftfy()})
        if installed is None or not installed["ftfy"]:
            return 1
        gate = _timed("env", environment_gate)
        if gate is None or gate["verdict"] != "ok":
            return 1

        def timed_restore(pinned: object, token: Path, dest: Path) -> None:
            """Stands in for the shipped restore, which the worker's `choose_*` look up by name at call time."""
            pin = "lora" if dest == worker.LORA_RESTORED_DIR else "snapshot"
            start = time.monotonic()
            try:
                shipped_restore(pinned, token, dest)
            except Exception as error:  # noqa: BLE001 - re-raised: the worker turns it into the hub download
                emit("drive-restore", pin=pin, sec=_sec(start), ok=False, error=f"{type(error).__name__}: {error}")
                raise
            emit("drive-restore", pin=pin, sec=_sec(start), ok=True, bytes=pinned.total_bytes)

        worker.restore_from_drive = timed_restore

        def acquire_lora() -> dict[str, object]:
            lora_path, cache = worker.choose_lora(worker.support_dir() / worker.LORA_MANIFEST, token_file)
            path = Path(lora_path)
            return {"cache": cache, "path": lora_path, "bytes": path.stat().st_size, "sha256": _sha256(path)}

        lora = _timed("lora-acquire", acquire_lora)
        if lora is None:
            return 1
        if _timed("lora-layout", lambda: lora_header(Path(str(lora["path"])))) is None:
            return 1

        model_id, snapshot_cache = worker.choose_weights(args.model, worker.support_dir() / worker.MANIFEST, token_file)
        if snapshot_cache == "local":
            from huggingface_hub import snapshot_download

            # The same identity the shipped load uses (`from_pretrained(model_id)`, revision main), so the
            # download is measured apart from the load without the load downloading it a second time.
            if _timed("hub-download", lambda: {"dir": snapshot_download(model_id)}) is None:
                return 1

        marks: dict[str, float] = {}
        time_pipeline_methods(marks)
        # Not `_timed`: the pipeline object must survive the phase for the renders.
        start = time.monotonic()
        try:
            pipe = worker.load_pipeline(model_id, args.offload, str(lora["path"]))
        except Exception as error:  # noqa: BLE001 - the line is the evidence; the spike stops at the first failure
            emit("load", sec=_sec(start), error=f"{type(error).__name__}: {error}")
            return 1
        emit("load", offload=args.offload, sec=_sec(start), **{field: marks.get(name) for name, field in LOAD_MARKS.items()})

        out_dir = Path(args.out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        outputs: list[str] = []
        for index in range(RENDERS):  # two renders of one still: the second is the warmed steady state
            out_path = out_dir / f"clip-{index}.mp4"
            torch.cuda.reset_peak_memory_stats()

            def render(out_path: Path = out_path) -> dict[str, object]:
                worker.render_clip(pipe, images[0], out_path, args.seconds, args.steps)
                return {
                    "offload": args.offload,
                    "steps": args.steps,
                    "guidance": worker.GUIDANCE_SCALE,
                    "shift": worker.FLOW_SHIFT,
                    "peakGiB": round(torch.cuda.max_memory_allocated() / 2**30, 1),
                    "out": str(out_path),
                }

            if _timed("render", render) is None:
                return 1
            outputs.append(str(out_path))
    finally:
        worker.restore_from_drive = shipped_restore
        if token_file is not None:
            token_file.unlink(missing_ok=True)  # the staged copy must not outlive the session

    # "drive" is a claim about every weight this session loaded, so it takes both pins (the worker's rule).
    cache = "drive" if snapshot_cache == lora["cache"] == "drive" else "local"
    print(worker.RESULT_MARKER + json.dumps({"cache": cache, "outputs": outputs, "videos": len(outputs)}))
    return 0


if __name__ == "__main__":
    remote_args = os.environ.get("KK_COLAB_ARGS")
    raise SystemExit(main(json.loads(remote_args) if remote_args is not None else sys.argv[1:]))
