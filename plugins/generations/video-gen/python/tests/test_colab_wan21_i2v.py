#!/usr/bin/env python3
"""Worker fixture for the Wan2.1 I2V worker (0453 R1/R2, 0492 R2/R4).

No torch, no diffusers and no network: the pinned manifests, the Drive-first weight sources with their
hub fallback, the distilled sampler defaults and the offload knob are exercised against fakes, so the
parts that would otherwise only fail inside a live GPU run are covered here. The timing spikes stay
deployment steps.
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import colab_wan21_i2v as worker  # noqa: E402
import comfyui_model_cache  # noqa: E402
from comfyui_model_cache import CacheError, load_manifest  # noqa: E402
from drive_client import DriveTransportError  # noqa: E402

MANIFEST = Path(__file__).resolve().parents[1] / "wan21-i2v-models.json"
HUB = "Wan-AI/Wan2.1-I2V-14B-480P-Diffusers"
LORA_MANIFEST = Path(__file__).resolve().parents[1] / "wan21-i2v-distill-lora.json"
LORA = "lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v"
LORA_FILE = "loras/Wan21_I2V_14B_lightx2v_cfg_step_distill_lora_rank64.safetensors"
LORA_REVISION = "9bedb7ceaf40d43b47d892382612ff157ca15c52"
LORA_SHA256 = "8833bd4fd7c8eabebf0bc8ee5cfaf47f4f310ce116928a02c1adf8941dd4b0f1"
HUB_LORA = f"/hf-cache/{LORA_FILE}"
"""The stock scheduler config the pipeline arrives with; the worker must hand it to the shift-5 rebuild."""
STOCK_SCHEDULER_CONFIG = types.SimpleNamespace(flow_shift="stock")


class FakePipe:
    """Records, in order, what the worker did to the pipeline before the first render."""

    def __init__(self) -> None:
        self.events: list[str] = []
        self._scheduler = types.SimpleNamespace(config=STOCK_SCHEDULER_CONFIG)
        self.lora_paths: list[str] = []
        self.fused = 0

    @property
    def scheduler(self) -> types.SimpleNamespace:
        return self._scheduler

    @scheduler.setter
    def scheduler(self, value: object) -> None:
        self._scheduler = value
        self.events.append("scheduler")

    def load_lora_weights(self, path: str) -> None:
        self.lora_paths.append(path)
        self.events.append("lora")

    def fuse_lora(self) -> None:
        self.fused += 1
        self.events.append("fuse")

    def to(self, device: str) -> "FakePipe":
        self.events.append(f"to:{device}")
        return self

    def enable_model_cpu_offload(self) -> None:
        self.events.append("offload")


class FakeRenderPipe(FakePipe):
    """A pipeline whose call answers one clip and keeps the sampler arguments it received."""

    vae_scale_factor_spatial = 2
    transformer = types.SimpleNamespace(config=types.SimpleNamespace(patch_size=(1, 2)))

    def __init__(self) -> None:
        super().__init__()
        self.calls: list[dict[str, object]] = []

    def __call__(self, **kwargs: object) -> types.SimpleNamespace:
        self.events.append("call")
        self.calls.append(kwargs)
        return types.SimpleNamespace(frames=[[object()]])


def fake_ml(pipe: FakePipe, scheduler: object) -> dict[str, object]:
    """Stub `diffusers`/`transformers`/`PIL` modules: one pipeline, one recording scheduler factory."""
    diffusers = types.ModuleType("diffusers")
    diffusers.AutoencoderKLWan = types.SimpleNamespace(from_pretrained=mock.Mock(return_value=object()))
    diffusers.WanImageToVideoPipeline = types.SimpleNamespace(from_pretrained=mock.Mock(return_value=pipe))
    diffusers.UniPCMultistepScheduler = types.SimpleNamespace(from_config=mock.Mock(return_value=scheduler))
    utils = types.ModuleType("diffusers.utils")
    utils.load_image = mock.Mock(return_value=object())
    utils.export_to_video = mock.Mock(side_effect=lambda _frames, path, fps: Path(path).write_bytes(b"mp4"))
    diffusers.utils = utils
    transformers = types.ModuleType("transformers")
    transformers.CLIPVisionModel = types.SimpleNamespace(from_pretrained=mock.Mock(return_value=object()))
    pil = types.ModuleType("PIL")
    pil.ImageOps = types.SimpleNamespace(fit=lambda image, size: image)
    return {"diffusers": diffusers, "diffusers.utils": utils, "transformers": transformers, "PIL": pil}


NO_CUDA_TORCH = types.SimpleNamespace(
    cuda=types.SimpleNamespace(is_available=lambda: False), float32="fp32", bfloat16="bf16"
)


def result_of(stdout: str) -> dict[str, object]:
    """The worker's single machine-readable result line, decoded."""
    return json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])


class Wan21WorkerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.manifest = load_manifest(MANIFEST)
        env = {key: "" for key in ("KK_DRIVE_TOKEN_FILE", "KK_DRIVE_CACHE_FOLDER_ID", "KK_COLAB_SUPPORT_DIR", "KK_WAN21_STEPS", "KK_WAN21_OFFLOAD")}
        self.env = mock.patch.dict(os.environ, env, clear=False)
        self.env.start()
        # The hub is the only network edge under test: every download is recorded instead of attempted.
        self.hub = types.ModuleType("huggingface_hub")
        self.hub.hf_hub_download = mock.Mock(return_value=HUB_LORA)
        hub_patch = mock.patch.dict(sys.modules, {"huggingface_hub": self.hub})
        hub_patch.start()
        self.addCleanup(hub_patch.stop)
        self.stderr = io.StringIO()

    def tearDown(self) -> None:
        self.env.stop()
        self.tmp.cleanup()

    # --- manifest (R2) ---

    def test_manifest_pins_the_whole_diffusers_snapshot_at_one_revision(self) -> None:
        pinned = {row.relative_path for row in self.manifest.models}
        self.assertEqual(self.manifest.repo, HUB)
        self.assertEqual(self.manifest.revision, "b184e23a8a16b20f108f727c902e769e873ffc73")
        self.assertEqual(len(self.manifest.models), 34)
        for name in (
            "model_index.json",
            "transformer/diffusion_pytorch_model-00014-of-00014.safetensors",
            "text_encoder/model-00005-of-00005.safetensors",
            "image_encoder/model.safetensors",
            "vae/diffusion_pytorch_model.safetensors",
        ):
            self.assertIn(name, pinned)
        # Only what `from_pretrained` reads: no README, no marketing assets.
        self.assertFalse(any(path.startswith(("assets/", "examples/")) for path in pinned))
        self.assertGreater(sum(row.bytes for row in self.manifest.models), 80_000_000_000)
        # Every Drive object name is distinct from the H3 cache's, so one folder serves both manifests.
        h3 = json.loads((MANIFEST.parent / "comfyui-h3-models.json").read_text(encoding="utf-8"))
        self.assertEqual(pinned & {row["relativePath"] for row in h3["models"]}, set())

    # --- weight source (R2) ---

    def test_a_delivered_token_restores_the_pinned_snapshot_from_drive(self) -> None:
        token = self.root / "kk-drive-token.json"
        token.write_text(json.dumps({"access_token": "x"}), encoding="utf-8")
        token.chmod(0o644)
        with (
            mock.patch.object(comfyui_model_cache, "restore", return_value={"verified": True}) as restore,
            mock.patch.object(comfyui_model_cache, "drive_transport", return_value=object()),
        ):
            self.assertEqual(worker.choose_weights(HUB, MANIFEST, token), (str(worker.RESTORED_DIR), "drive"))
        (manifest_arg, dest_arg, _transport_arg) = restore.call_args.args
        self.assertEqual((manifest_arg, dest_arg), (self.manifest, worker.RESTORED_DIR))
        self.assertEqual(token.stat().st_mode & 0o777, 0o600, "the staged token must not stay world-readable")

    def test_a_missing_token_skips_drive_and_downloads_from_the_hub(self) -> None:
        with mock.patch.object(comfyui_model_cache, "restore") as restore:
            self.assertEqual(worker.choose_weights(HUB, MANIFEST, None), (HUB, "local"))
            self.assertEqual(worker.choose_weights(HUB, MANIFEST, self.root / "absent.json"), (HUB, "local"))
        restore.assert_not_called()

    def test_any_cache_or_transport_failure_falls_back_to_the_hub_download(self) -> None:
        token = self.root / "kk-drive-token.json"
        token.write_text("{}", encoding="utf-8")
        for failure in (CacheError("the Drive cache has no verified object"), DriveTransportError("token expired")):
            with (
                self.subTest(failure=type(failure).__name__),
                mock.patch.object(comfyui_model_cache, "restore", side_effect=failure),
                contextlib.redirect_stderr(self.stderr),
            ):
                self.assertEqual(worker.choose_weights(HUB, MANIFEST, token), (HUB, "local"))
        self.assertIn("Drive cache restore failed", self.stderr.getvalue())
        self.assertIn(f"downloading {HUB}", self.stderr.getvalue())

    # --- distill LoRA source (0492 R2) ---

    def test_the_lora_manifest_pins_one_distill_file_beside_the_base_snapshot(self) -> None:
        lora = load_manifest(LORA_MANIFEST)  # the strict loader: the LoRA manifest keeps the base schema
        (row,) = lora.models
        self.assertEqual(worker.LORA_MANIFEST, LORA_MANIFEST.name)
        self.assertEqual((lora.repo, lora.revision), (LORA, LORA_REVISION))
        self.assertEqual((row.relative_path, row.remote), (LORA_FILE, LORA_FILE))
        self.assertEqual(row.bytes, 739_472_104)
        self.assertEqual(row.sha256, LORA_SHA256)
        # One Drive folder serves every manifest, so the LoRA needs an object name of its own.
        h3 = json.loads((MANIFEST.parent / "comfyui-h3-models.json").read_text(encoding="utf-8"))
        taken = {row.relative_path for row in self.manifest.models} | {row["relativePath"] for row in h3["models"]}
        self.assertNotIn(row.relative_path, taken)

    def test_a_staged_token_restores_the_lora_from_drive_into_its_own_directory(self) -> None:
        token = self.root / "kk-drive-token.json"
        token.write_text(json.dumps({"access_token": "x"}), encoding="utf-8")
        token.chmod(0o644)
        transport = object()
        with (
            mock.patch.object(comfyui_model_cache, "restore", return_value={"verified": True}) as restore,
            mock.patch.object(comfyui_model_cache, "drive_transport", return_value=transport),
        ):
            lora_path, cache = worker.choose_lora(LORA_MANIFEST, token)
        self.assertEqual((lora_path, cache), (str(worker.LORA_RESTORED_DIR / LORA_FILE), "drive"))
        self.assertTrue(Path(lora_path).is_relative_to(worker.LORA_RESTORED_DIR))
        self.assertEqual(restore.call_args.args, (load_manifest(LORA_MANIFEST), worker.LORA_RESTORED_DIR, transport))
        self.assertEqual(token.stat().st_mode & 0o777, 0o600, "the staged token must not stay world-readable")
        self.hub.hf_hub_download.assert_not_called()

    def test_without_a_token_the_lora_is_downloaded_at_the_pinned_revision(self) -> None:
        with mock.patch.object(comfyui_model_cache, "restore") as restore:
            self.assertEqual(worker.choose_lora(LORA_MANIFEST, None), (HUB_LORA, "local"))
            self.assertEqual(worker.choose_lora(LORA_MANIFEST, self.root / "absent.json"), (HUB_LORA, "local"))
        restore.assert_not_called()
        pinned_download = mock.call(LORA, LORA_FILE, revision=LORA_REVISION)
        self.assertEqual(self.hub.hf_hub_download.call_args_list, [pinned_download, pinned_download])

    def test_any_lora_restore_failure_falls_back_to_the_pinned_hub_download(self) -> None:
        token = self.root / "kk-drive-token.json"
        token.write_text("{}", encoding="utf-8")
        for failure in (CacheError("the Drive cache has no verified object"), DriveTransportError("token expired")):
            with (
                self.subTest(failure=type(failure).__name__),
                mock.patch.object(comfyui_model_cache, "restore", side_effect=failure),
                contextlib.redirect_stderr(self.stderr),
            ):
                self.assertEqual(worker.choose_lora(LORA_MANIFEST, token), (HUB_LORA, "local"))
        self.assertIn("distill LoRA", self.stderr.getvalue())
        self.assertIn("downloading", self.stderr.getvalue())
        pinned_download = mock.call(LORA, LORA_FILE, revision=LORA_REVISION)
        self.assertEqual(self.hub.hf_hub_download.call_args_list, [pinned_download, pinned_download])

    # --- distilled pipeline (0492 R4) ---

    def test_load_pipeline_rebuilds_the_scheduler_and_fuses_the_lora_before_either_offload_mode(self) -> None:
        scheduler = object()
        for offload, placement in (("none", "to:cuda"), ("model", "offload")):
            with self.subTest(offload=offload):
                pipe = FakePipe()
                modules = fake_ml(pipe, scheduler)
                with mock.patch.dict(sys.modules, {"torch": NO_CUDA_TORCH, **modules}):
                    self.assertIs(worker.load_pipeline(HUB, offload, "/lora/file.safetensors"), pipe)
                self.assertIs(pipe.scheduler, scheduler)
                fake_diffusers = modules["diffusers"]
                fake_diffusers.UniPCMultistepScheduler.from_config.assert_called_once_with(
                    STOCK_SCHEDULER_CONFIG, flow_shift=5.0
                )
                self.assertEqual(pipe.events, ["scheduler", "lora", "fuse", placement])
                self.assertEqual(pipe.lora_paths, ["/lora/file.safetensors"])

    def test_steps_and_offload_default_and_follow_the_environment(self) -> None:
        defaults = worker.parse_args(["--images", "a.png"])
        self.assertEqual((defaults.steps, defaults.offload), (4, "model"))  # lightx2v distill default (0492 R4)
        with mock.patch.dict(os.environ, {"KK_WAN21_STEPS": "20", "KK_WAN21_OFFLOAD": "none"}):
            tuned = worker.parse_args(["--images", "a.png", "--steps", "30"])
        self.assertEqual((tuned.steps, tuned.offload), (30, "none"))
        with mock.patch.dict(os.environ, {"KK_WAN21_STEPS": "20", "KK_WAN21_OFFLOAD": "none"}):
            env_only = worker.parse_args(["--images", "a.png"])
        self.assertEqual((env_only.steps, env_only.offload), (20, "none"))
        with mock.patch.dict(os.environ, {"KK_WAN21_OFFLOAD": "sometimes"}), contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                worker.parse_args(["--images", "a.png"])

    # --- ftfy (stock Colab ships diffusers without it; Wan's prompt_clean then raises NameError) ---

    def test_ensure_ftfy_installs_it_only_when_missing(self) -> None:
        with (
            mock.patch("importlib.util.find_spec", return_value=None),
            mock.patch("subprocess.run", return_value=types.SimpleNamespace(returncode=0, stderr="")) as run,
        ):
            self.assertTrue(worker.ensure_ftfy())
        self.assertIn("ftfy", run.call_args.args[0])
        with mock.patch("importlib.util.find_spec", return_value=object()), mock.patch("subprocess.run") as run:
            self.assertTrue(worker.ensure_ftfy())
        run.assert_not_called()

    def test_ensure_ftfy_reports_a_failed_install(self) -> None:
        with (
            mock.patch("importlib.util.find_spec", return_value=None),
            mock.patch("subprocess.run", return_value=types.SimpleNamespace(returncode=1, stderr="no network")),
            contextlib.redirect_stderr(self.stderr),
        ):
            self.assertFalse(worker.ensure_ftfy())
        self.assertIn("no network", self.stderr.getvalue())

    def test_main_stops_before_loading_weights_when_ftfy_cannot_be_installed(self) -> None:
        still = self.root / "still.png"
        still.write_bytes(b"png")
        with mock.patch.object(worker, "load_pipeline") as load:
            code, stdout = self.run_main("NVIDIA A100-SXM4-40GB", ["--images", str(still)], ftfy_ok=False)
        self.assertEqual(code, 1)
        load.assert_not_called()
        self.assertNotIn(worker.RESULT_MARKER, stdout)

    # --- main ---

    def run_main(
        self, device: str, argv: list[str], ftfy_ok: bool = True, modules: dict[str, object] | None = None
    ) -> tuple[int, str]:
        stdout, stderr = io.StringIO(), io.StringIO()
        torch = types.SimpleNamespace(
            cuda=types.SimpleNamespace(is_available=lambda: True, get_device_name=lambda _index: device),
            float32="fp32",
            bfloat16="bf16",
        )
        with (
            mock.patch.dict(sys.modules, {"torch": torch, **(modules or {})}),
            mock.patch.object(worker, "ensure_ftfy", return_value=ftfy_ok),
            contextlib.redirect_stdout(stdout),
            contextlib.redirect_stderr(stderr),
        ):
            code = worker.main(argv)
        self.stderr.write(stderr.getvalue())
        return code, stdout.getvalue()

    def test_main_reports_the_hub_download_and_writes_one_clip_per_still(self) -> None:
        images = [self.root / f"still-{index}.png" for index in range(3)]
        for image in images:
            image.write_bytes(b"png")
        out_dir = self.root / "out"

        def fake_render(_pipe: object, _image: Path, out_path: Path, _seconds: int, _steps: int) -> None:
            out_path.write_bytes(b"mp4")

        with (
            mock.patch.object(worker, "load_pipeline", return_value=FakePipe()) as load,
            mock.patch.object(worker, "render_clip", side_effect=fake_render) as render,
        ):
            code, stdout = self.run_main("NVIDIA A100-SXM4-40GB", ["--images", *map(str, images), "--out-dir", str(out_dir), "--steps", "20"])
        self.assertEqual(code, 0)
        self.assertEqual(load.call_args.args, (HUB, "model", HUB_LORA))
        self.hub.hf_hub_download.assert_called_once_with(LORA, LORA_FILE, revision=LORA_REVISION)
        self.assertEqual(render.call_args.args[-1], 20, "the step budget must reach the sampler")
        result = json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])
        self.assertEqual(result["cache"], "local")
        self.assertEqual(result["videos"], 3)
        self.assertEqual([Path(path).name for path in result["outputs"]], ["clip-0.mp4", "clip-1.mp4", "clip-2.mp4"])
        self.assertTrue(all(Path(path).is_file() for path in result["outputs"]))

    def test_main_renders_four_steps_without_cfg_from_the_fused_distill_lora(self) -> None:
        still = self.root / "still.png"
        still.write_bytes(b"png")
        token = self.root / "kk-drive-token.json"
        token.write_text("{}", encoding="utf-8")
        pipe, scheduler = FakeRenderPipe(), object()
        modules = fake_ml(pipe, scheduler)
        argv = ["--images", str(still), "--out-dir", str(self.root / "out")]
        with (
            mock.patch.dict(os.environ, {"KK_DRIVE_TOKEN_FILE": str(token)}),
            mock.patch.object(comfyui_model_cache, "restore", return_value={"verified": True}),
            mock.patch.object(comfyui_model_cache, "drive_transport", return_value=object()),
        ):
            code, stdout = self.run_main("NVIDIA A100-SXM4-40GB", argv, modules=modules)

        self.assertEqual(code, 0)
        self.assertEqual(pipe.lora_paths, [str(worker.LORA_RESTORED_DIR / LORA_FILE)], "the restored LoRA is fused")
        self.assertEqual(pipe.events, ["scheduler", "lora", "fuse", "offload", "call"])
        modules["diffusers"].UniPCMultistepScheduler.from_config.assert_called_once_with(
            STOCK_SCHEDULER_CONFIG, flow_shift=5.0
        )
        (call,) = pipe.calls
        self.assertEqual((call["num_inference_steps"], call["guidance_scale"]), (4, 1.0))
        self.assertEqual(result_of(stdout)["cache"], "drive")
        # R4: the env knob still overrides the distilled default; CFG stays off either way.
        tuned = FakeRenderPipe()  # a fresh pipeline: the first one's scheduler is already the rebuilt one
        with mock.patch.dict(os.environ, {"KK_WAN21_STEPS": "8"}):
            code, _ = self.run_main("NVIDIA A100-SXM4-40GB", argv, modules=fake_ml(tuned, object()))
        self.assertEqual(code, 0)
        (call,) = tuned.calls
        self.assertEqual((call["num_inference_steps"], call["guidance_scale"]), (8, 1.0))

    def test_main_restores_both_pins_from_drive_and_reports_drive_only_when_both_came_from_it(self) -> None:
        image = self.root / "still.png"
        image.write_bytes(b"png")
        token = self.root / "kk-drive-token.json"
        cases = ((False, False, "drive"), (False, True, "local"), (True, False, "local"))
        for snapshot_fails, lora_fails, expected in cases:
            with self.subTest(snapshot_fails=snapshot_fails, lora_fails=lora_fails):
                token.write_text("{}", encoding="utf-8")
                self.hub.hf_hub_download.reset_mock()
                failed_dest = None
                if snapshot_fails:
                    failed_dest = worker.RESTORED_DIR
                elif lora_fails:
                    failed_dest = worker.LORA_RESTORED_DIR

                def restore(
                    _manifest: object, dest: Path, _transport: object, failed_dest: Path | None = failed_dest
                ) -> dict[str, bool]:
                    if dest == failed_dest:
                        raise CacheError("the Drive cache has no verified object")
                    return {"verified": True}

                with (
                    mock.patch.dict(os.environ, {"KK_DRIVE_TOKEN_FILE": str(token)}),
                    mock.patch.object(comfyui_model_cache, "restore", side_effect=restore) as restore_mock,
                    mock.patch.object(comfyui_model_cache, "drive_transport", return_value=object()),
                    mock.patch.object(worker, "load_pipeline", return_value=FakePipe()) as load,
                    mock.patch.object(worker, "render_clip"),
                ):
                    code, stdout = self.run_main("NVIDIA A100-SXM4-40GB", ["--images", str(image), "--out-dir", str(self.root / "out")])
                self.assertEqual(code, 0)
                self.assertEqual(result_of(stdout)["cache"], expected)
                model_id = HUB if snapshot_fails else str(worker.RESTORED_DIR)
                lora_path = HUB_LORA if lora_fails else str(worker.LORA_RESTORED_DIR / LORA_FILE)
                self.assertEqual(load.call_args.args, (model_id, "model", lora_path))
                self.assertEqual(
                    [call.args[1] for call in restore_mock.call_args_list], [worker.RESTORED_DIR, worker.LORA_RESTORED_DIR]
                )
                # Only the LoRA uses the hub client: the snapshot's fallback is diffusers' own `from_pretrained`.
                self.assertEqual(self.hub.hf_hub_download.call_count, int(lora_fails))
                self.assertFalse(token.exists(), "the staged token must not outlive the session")

    def test_main_refuses_a_t4_before_touching_any_weight(self) -> None:
        still = self.root / "still.png"
        still.write_bytes(b"png")
        with mock.patch.object(worker, "load_pipeline") as load:
            code, stdout = self.run_main("Tesla T4", ["--images", str(still)])
        self.assertEqual(code, 1)
        self.assertIn("refused on Tesla T4", self.stderr.getvalue())
        load.assert_not_called()
        self.assertNotIn(worker.RESULT_MARKER, stdout)


if __name__ == "__main__":
    unittest.main()
