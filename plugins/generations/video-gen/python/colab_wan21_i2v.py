"""Wan2.1 I2V motion-loop worker (Colab GPU).

Runs on the rented VM. It turns each input still into a 3-5s 9:16 vertical
motion loop with `Wan-AI/Wan2.1-I2V-14B-480P-Diffusers`, writes the MP4s into `--out-dir`, and
prints one machine-readable line the local runner parses:

    KK_COLAB_RESULT {"cache": "drive"|"local", "outputs": ["..."], "videos": N}

Weight source (0453 R2): when the runner staged a Drive token (`KK_DRIVE_TOKEN_FILE`, 0463 R1), the
pinned snapshot `wan21-i2v-models.json` is restored through 0458's `comfyui_model_cache` over the
Drive REST API into `RESTORED_DIR` — no `drivemount`, so no browser consent. Any cache or transport
failure falls back to the hub download and reports `cache: "local"`, so a run never depends on the
Drive cache. `KK_COLAB_CACHE_DIR/hf` remains the hub-download cache when that directory is writable.

Step distill (0492): the lightx2v step+CFG-distill LoRA (`wan21-i2v-distill-lora.json`, its own
manifest, same Drive-first/hub-fallback path) is fused into the transformer, and the sampler runs
4 steps without CFG (`guidance_scale=1.0`) on a flow-shift-5 UniPC scheduler, per the LoRA card.

Perf knobs (0453 R1): `KK_WAN21_OFFLOAD=model|none` selects `enable_model_cpu_offload()` (default,
slower) or `pipe.to("cuda")` (faster, needs the whole pipeline to fit); `KK_WAN21_STEPS` sets the
default sampler steps. A timeout miss is an operator budget decision, never a silent raise.

The 14B checkpoint needs an A100 (or an L4 with CPU offload); the local runner refuses T4 before
launching, and this worker re-checks the device it actually landed on.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

RESULT_MARKER = "KK_COLAB_RESULT "
DEFAULT_MODEL = "Wan-AI/Wan2.1-I2V-14B-480P-Diffusers"
CLIP_SECONDS = 4
MODEL_WIDTH = 432
DEFAULT_STEPS = 4  # the distill LoRA's trained step count (0492); undistilled 25 steps cost 166 s/clip (0453)
GUIDANCE_SCALE = 1.0  # CFG is distilled into the LoRA: 1.0 skips the unconditional pass
FLOW_SHIFT = 5.0
DEFAULT_OFFLOAD = "model"
OFFLOAD_MODES = ("model", "none")
"""The pinned snapshot beside this worker; the runner stages it through `supportPaths`."""
MANIFEST = "wan21-i2v-models.json"
"""Where `comfyui_model_cache.restore` installs the snapshot (diffusers layout, loaded as a local path)."""
RESTORED_DIR = Path("/content/kk-wan21")
LORA_MANIFEST = "wan21-i2v-distill-lora.json"
LORA_RESTORED_DIR = Path("/content/kk-wan21-lora")
TOKEN_ENV = "KK_DRIVE_TOKEN_FILE"


def support_dir() -> Path:
    """Where the manifest and its support modules were staged.

    `colab exec --file` runs this source inside the VM's kernel, so its siblings are not next to it:
    the runner stages them into `KK_COLAB_SUPPORT_DIR` (default /content). A test falls back to
    this file's own directory, where the modules live in the repository.
    """
    # A blank value (an empty `--env` map entry) means unset: `Path("")` would be the cwd, not a staging dir.
    staged = Path(os.environ.get("KK_COLAB_SUPPORT_DIR") or "/content")
    return staged if staged.is_dir() else Path(globals()["__file__"]).resolve().parent


def choose_hf_home() -> None:
    """Point HF_HOME at `$KK_COLAB_CACHE_DIR/hf` when that directory is writable (the hub-download cache)."""
    cache_root = os.environ.get("KK_COLAB_CACHE_DIR", "").strip()
    if not cache_root or Path(cache_root).is_relative_to(Path("/content/drive")):
        return  # never mounted any more (0453 R2): the Drive path is never a usable cache
    hf_home = Path(cache_root) / "hf"
    try:
        hf_home.mkdir(parents=True, exist_ok=True)
        probe = hf_home / ".kk-write-probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        os.environ["HF_HOME"] = str(hf_home)
    except OSError as error:  # a read-only cache dir is a cost warning, not a failure
        print(f"wan21: cache dir {cache_root} unusable ({error}); keeping the VM-local HF_HOME", file=sys.stderr)


def restore_from_drive(manifest: Path, token_file: Path, dest: Path = RESTORED_DIR) -> None:
    """Install a pinned manifest into `dest` over the Drive REST API (0458's cache module)."""
    token_file.chmod(0o600)  # the CLI upload may leave the staged token world-readable
    sys.path.insert(0, str(support_dir()))
    from comfyui_model_cache import load_manifest, restore
    from drive_client import drive_transport

    restore(load_manifest(manifest), dest, drive_transport())


def choose_weights(hub_model_id: str, manifest: Path, token_file: Path | None) -> tuple[str, str]:
    """The model path to load and the cache to report: the Drive restore when a token was staged, else the hub."""
    if token_file is None or not token_file.is_file():
        return hub_model_id, "local"
    try:
        restore_from_drive(manifest, token_file)
    except Exception as error:  # noqa: BLE001 - any cache, transport or staging failure is a hub download
        print(f"wan21: Drive cache restore failed ({error}); downloading {hub_model_id} from the hub", file=sys.stderr)
        return hub_model_id, "local"
    return str(RESTORED_DIR), "drive"


def choose_lora(manifest: Path, token_file: Path | None) -> tuple[str, str]:
    """The distill LoRA file and the cache to report: the Drive restore when a token was staged, else the hub."""
    sys.path.insert(0, str(support_dir()))
    from comfyui_model_cache import load_manifest

    pinned = load_manifest(manifest)
    row = pinned.models[0]
    if token_file is not None and token_file.is_file():
        try:
            restore_from_drive(manifest, token_file, LORA_RESTORED_DIR)
            return str(LORA_RESTORED_DIR / row.relative_path), "drive"
        except Exception as error:  # noqa: BLE001 - same contract as the base snapshot: any failure is a hub download
            print(f"wan21: Drive LoRA restore failed ({error}); downloading {row.remote} from the hub", file=sys.stderr)
    from huggingface_hub import hf_hub_download

    return hf_hub_download(pinned.repo, row.remote, revision=pinned.revision), "local"


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="colab_wan21_i2v", description=__doc__)
    parser.add_argument("--images", nargs="+", required=True, help="input stills (9:16 preferred)")
    parser.add_argument("--out-dir", default="/content/kk-video", help="where the MP4 loops land")
    parser.add_argument("--model", default=os.environ.get("KK_WAN21_MODEL") or DEFAULT_MODEL)
    parser.add_argument("--seconds", type=int, default=CLIP_SECONDS)
    parser.add_argument("--steps", type=int, default=int(os.environ.get("KK_WAN21_STEPS") or DEFAULT_STEPS))
    parser.add_argument(
        "--offload",
        choices=OFFLOAD_MODES,
        default=os.environ.get("KK_WAN21_OFFLOAD", DEFAULT_OFFLOAD) or DEFAULT_OFFLOAD,
        help="model: enable_model_cpu_offload (fits a smaller GPU, slower); none: pipe.to(cuda)",
    )
    args = parser.parse_args(argv)
    if args.offload not in OFFLOAD_MODES:
        # argparse does not check a default it took from the environment; a silent "model" would lie in the ledger.
        parser.error(f"--offload must be one of {', '.join(OFFLOAD_MODES)} (KK_WAN21_OFFLOAD={args.offload!r})")
    return args


def ensure_ftfy() -> bool:
    """Install `ftfy` when missing: stock Colab ships diffusers without it, and Wan's `prompt_clean`
    calls `ftfy.fix_text` unconditionally, so every render would raise NameError (found live, 0453)."""
    import importlib.util
    import subprocess

    if importlib.util.find_spec("ftfy") is not None:
        return True
    result = subprocess.run([sys.executable, "-m", "pip", "install", "-q", "ftfy"], capture_output=True, text=True)
    if result.returncode != 0:
        print(f"wan21: installing ftfy failed (exit {result.returncode}): {result.stderr[-300:]}", file=sys.stderr)
        return False
    importlib.invalidate_caches()  # diffusers probes ftfy once at import; the path cache must see the new package
    return True


def load_pipeline(model_id: str, offload: str, lora_path: str):
    import torch
    from diffusers import AutoencoderKLWan, UniPCMultistepScheduler, WanImageToVideoPipeline
    from transformers import CLIPVisionModel

    image_encoder = CLIPVisionModel.from_pretrained(model_id, subfolder="image_encoder", torch_dtype=torch.float32)
    vae = AutoencoderKLWan.from_pretrained(model_id, subfolder="vae", torch_dtype=torch.float32)
    pipe = WanImageToVideoPipeline.from_pretrained(
        model_id, vae=vae, image_encoder=image_encoder, torch_dtype=torch.bfloat16
    )
    pipe.scheduler = UniPCMultistepScheduler.from_config(pipe.scheduler.config, flow_shift=FLOW_SHIFT)
    # Fused before placement: offload hooks then move one merged transformer, and no LoRA layers run per step.
    pipe.load_lora_weights(lora_path)
    pipe.fuse_lora()
    if offload == "none":
        pipe.to("cuda")
    else:
        pipe.enable_model_cpu_offload()
    return pipe


def render_clip(pipe, image: Path, out_path: Path, seconds: int, steps: int) -> None:
    """One image → one vertical motion loop."""
    from diffusers.utils import export_to_video, load_image
    from PIL import ImageOps

    stride = pipe.vae_scale_factor_spatial * pipe.transformer.config.patch_size[1]
    scale = MODEL_WIDTH // (9 * stride) * stride
    width, height = 9 * scale, 16 * scale
    frames = seconds * 8 + 1
    result = pipe(
        image=ImageOps.fit(load_image(str(image)), (width, height)),
        prompt="subtle cinematic camera push, crisp product lighting, vertical short-form look",
        num_inference_steps=steps,
        guidance_scale=GUIDANCE_SCALE,
        num_frames=frames,
        height=height,
        width=width,
    )
    export_to_video(result.frames[0], str(out_path), fps=8)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    images = [Path(path) for path in args.images]
    missing = [str(path) for path in images if not path.is_file()]
    if missing:
        print(f"wan21: input image(s) missing: {', '.join(missing)}", file=sys.stderr)
        return 1

    import torch  # imported here so argument errors never pay the torch import

    if not torch.cuda.is_available():
        print("wan21: no CUDA device on this runtime", file=sys.stderr)
        return 1
    name = torch.cuda.get_device_name(0)
    if "T4" in name:
        print(f"wan21: refused on {name} — the 14B checkpoint needs an A100 (or an L4 with offload)", file=sys.stderr)
        return 1

    choose_hf_home()
    token_env = os.environ.get(TOKEN_ENV)
    token_file = Path(token_env) if token_env else None
    try:
        if not ensure_ftfy():  # before the weights: without it no clip can render
            return 1
        model_id, base_cache = choose_weights(args.model, support_dir() / MANIFEST, token_file)
        lora_path, lora_cache = choose_lora(support_dir() / LORA_MANIFEST, token_file)
        cache = "drive" if base_cache == lora_cache == "drive" else "local"
        pipe = load_pipeline(model_id, args.offload, lora_path)
        out_dir = Path(args.out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        outputs: list[str] = []
        for index, image in enumerate(images):
            out_path = out_dir / f"clip-{index}.mp4"
            try:
                render_clip(pipe, image, out_path, args.seconds, args.steps)
            except Exception as error:  # noqa: BLE001 - the local runner turns this into a fallback
                print(f"wan21: rendering {image.name} failed: {error}", file=sys.stderr)
                return 1
            outputs.append(str(out_path))
    finally:
        if token_file is not None:
            token_file.unlink(missing_ok=True)  # the staged copy must not outlive the session

    print(RESULT_MARKER + json.dumps({"cache": cache, "outputs": outputs, "videos": len(outputs)}))
    return 0


if __name__ == "__main__":
    remote_args = os.environ.get("KK_COLAB_ARGS")
    raise SystemExit(main(json.loads(remote_args) if remote_args is not None else sys.argv[1:]))
