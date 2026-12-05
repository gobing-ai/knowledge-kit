#!/usr/bin/env python3
"""Worker fixture for the Wan2.1 I2V worker (0453 R1/R2).

No torch, no diffusers and no network: the pinned manifest, the Drive-first weight source with its
hub fallback, and the offload knob are exercised against fakes, so the parts that would otherwise
only fail inside a live GPU run are covered here. The single-clip timing spike stays a deployment step.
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
LORA_MANIFEST = Path(__file__).resolve().parents[1] / "wan21-i2v-distill-lora.json"
HUB = "Wan-AI/Wan2.1-I2V-14B-480P-Diffusers"
LORA_REPO = "lightx2v/Wan2.1-I2V-14B-480P-StepDistill-CfgDistill-Lightx2v"
LORA_FILE = "loras/Wan21_I2V_14B_lightx2v_cfg_step_distill_lora_rank64.safetensors"
LORA = "/content/kk-wan21-lora/" + LORA_FILE


class FakePipe:
    """Records how the pipeline was placed on the device."""

    def __init__(self) -> None:
        self.moved_to: list[str] = []
        self.offloaded = 0
        self.calls: list[tuple] = []
        self.scheduler = types.SimpleNamespace(config={"name": "base"})

    def to(self, device: str) -> "FakePipe":
        self.moved_to.append(device)
        self.calls.append(("to", device))
        return self

    def enable_model_cpu_offload(self) -> None:
        self.offloaded += 1
        self.calls.append(("offload",))

    def load_lora_weights(self, path: str) -> None:
        self.calls.append(("load_lora_weights", path))

    def fuse_lora(self) -> None:
        self.calls.append(("fuse_lora",))


class Wan21WorkerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.manifest = load_manifest(MANIFEST)
        env = {key: "" for key in ("KK_DRIVE_TOKEN_FILE", "KK_DRIVE_CACHE_FOLDER_ID", "KK_COLAB_SUPPORT_DIR", "KK_WAN21_STEPS", "KK_WAN21_OFFLOAD")}
        self.env = mock.patch.dict(os.environ, env, clear=False)
        self.env.start()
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

    # --- perf knobs (R1) ---

    def build_pipeline(self, offload: str) -> tuple[FakePipe, mock.Mock]:
        pipe = FakePipe()
        scheduler = object()
        unipc = types.SimpleNamespace(from_config=mock.Mock(return_value=scheduler))
        fake_diffusers = types.ModuleType("diffusers")
        fake_diffusers.AutoencoderKLWan = types.SimpleNamespace(from_pretrained=mock.Mock(return_value=object()))
        fake_diffusers.WanImageToVideoPipeline = types.SimpleNamespace(from_pretrained=mock.Mock(return_value=pipe))
        fake_diffusers.UniPCMultistepScheduler = unipc
        fake_transformers = types.ModuleType("transformers")
        fake_transformers.CLIPVisionModel = types.SimpleNamespace(from_pretrained=mock.Mock(return_value=object()))
        torch = types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: False), float32="fp32", bfloat16="bf16")
        with mock.patch.dict(sys.modules, {"torch": torch, "diffusers": fake_diffusers, "transformers": fake_transformers}):
            self.assertIs(worker.load_pipeline(HUB, offload, LORA), pipe)
        self.assertIs(pipe.scheduler, scheduler)
        return pipe, unipc.from_config

    def test_offload_none_moves_the_pipeline_to_cuda_and_model_offloads_it(self) -> None:
        for offload, expected_to, expected_offload in (("none", ["cuda"], 0), ("model", [], 1)):
            with self.subTest(offload=offload):
                pipe, _from_config = self.build_pipeline(offload)
                self.assertEqual((pipe.moved_to, pipe.offloaded), (expected_to, expected_offload))

    # --- step distill (0492 R2/R4) ---

    def test_the_distill_lora_is_fused_on_a_flow_shift_5_scheduler_before_placement(self) -> None:
        for offload, placement in (("model", ("offload",)), ("none", ("to", "cuda"))):
            with self.subTest(offload=offload):
                pipe, from_config = self.build_pipeline(offload)
                from_config.assert_called_once_with({"name": "base"}, flow_shift=5.0)
                self.assertEqual(pipe.calls, [("load_lora_weights", LORA), ("fuse_lora",), placement])

    def test_render_samples_without_cfg_at_the_requested_steps(self) -> None:
        pipe = mock.Mock()
        pipe.vae_scale_factor_spatial = 8
        pipe.transformer.config.patch_size = (1, 2, 2)
        pipe.return_value.frames = [["frame"]]
        utils = types.ModuleType("diffusers.utils")
        utils.export_to_video = mock.Mock()
        utils.load_image = mock.Mock(return_value="image")
        pil = types.ModuleType("PIL")
        pil.ImageOps = types.SimpleNamespace(fit=lambda image, _size: image)
        with mock.patch.dict(sys.modules, {"diffusers": types.ModuleType("diffusers"), "diffusers.utils": utils, "PIL": pil}):
            worker.render_clip(pipe, self.root / "still.png", self.root / "clip-0.mp4", 4, worker.DEFAULT_STEPS)
        kwargs = pipe.call_args.kwargs
        self.assertEqual((kwargs["num_inference_steps"], kwargs["guidance_scale"]), (4, 1.0))
        self.assertEqual(kwargs["num_frames"], 33)
        utils.export_to_video.assert_called_once()

    def test_lora_manifest_pins_one_file_of_the_distill_repo(self) -> None:
        lora = load_manifest(LORA_MANIFEST)
        self.assertEqual((lora.repo, lora.revision), (LORA_REPO, "9bedb7ceaf40d43b47d892382612ff157ca15c52"))
        self.assertEqual([(row.relative_path, row.remote, row.bytes) for row in lora.models], [(LORA_FILE, LORA_FILE, 739_472_104)])
        self.assertEqual({row.relative_path for row in lora.models} & {row.relative_path for row in self.manifest.models}, set())

    def test_a_delivered_token_restores_the_lora_from_drive(self) -> None:
        token = self.root / "kk-drive-token.json"
        token.write_text("{}", encoding="utf-8")
        token.chmod(0o644)
        with (
            mock.patch.object(comfyui_model_cache, "restore", return_value={"verified": True}) as restore,
            mock.patch.object(comfyui_model_cache, "drive_transport", return_value=object()),
            mock.patch("huggingface_hub.hf_hub_download") as download,
        ):
            self.assertEqual(worker.choose_lora(LORA_MANIFEST, token), (LORA, "drive"))
        self.assertEqual(restore.call_args.args[:2], (load_manifest(LORA_MANIFEST), worker.LORA_RESTORED_DIR))
        self.assertEqual(token.stat().st_mode & 0o777, 0o600)
        download.assert_not_called()

    def test_a_failed_or_skipped_lora_restore_downloads_the_pinned_file_from_the_hub(self) -> None:
        token = self.root / "kk-drive-token.json"
        token.write_text("{}", encoding="utf-8")
        cases = (("restore raises", token, CacheError("no verified object")), ("no token", None, None))
        for label, token_file, failure in cases:
            with (
                self.subTest(label),
                mock.patch.object(comfyui_model_cache, "restore", side_effect=failure) as restore,
                mock.patch.object(comfyui_model_cache, "drive_transport", return_value=object()),
                mock.patch("huggingface_hub.hf_hub_download", return_value="/hf/lora.safetensors") as download,
                contextlib.redirect_stderr(self.stderr),
            ):
                self.assertEqual(worker.choose_lora(LORA_MANIFEST, token_file), ("/hf/lora.safetensors", "local"))
            download.assert_called_once_with(LORA_REPO, LORA_FILE, revision="9bedb7ceaf40d43b47d892382612ff157ca15c52")
            self.assertEqual(restore.called, token_file is not None)
        self.assertIn("LoRA restore failed", self.stderr.getvalue())

    def test_steps_and_offload_default_and_follow_the_environment(self) -> None:
        defaults = worker.parse_args(["--images", "a.png"])
        self.assertEqual((defaults.steps, defaults.offload), (4, "model"))  # step-distilled sampler (0492 R4)
        with mock.patch.dict(os.environ, {"KK_WAN21_STEPS": "8"}):
            self.assertEqual(worker.parse_args(["--images", "a.png"]).steps, 8)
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

    def run_main(self, device: str, argv: list[str], ftfy_ok: bool = True) -> tuple[int, str]:
        stdout, stderr = io.StringIO(), io.StringIO()
        torch = types.SimpleNamespace(
            cuda=types.SimpleNamespace(is_available=lambda: True, get_device_name=lambda _index: device)
        )
        with (
            mock.patch.dict(sys.modules, {"torch": torch}),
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
            mock.patch.object(worker, "choose_lora", return_value=("/hf/lora.safetensors", "local")),
            mock.patch.object(worker, "load_pipeline", return_value=FakePipe()) as load,
            mock.patch.object(worker, "render_clip", side_effect=fake_render) as render,
        ):
            code, stdout = self.run_main("NVIDIA A100-SXM4-40GB", ["--images", *map(str, images), "--out-dir", str(out_dir), "--steps", "20"])
        self.assertEqual(code, 0)
        self.assertEqual(load.call_args.args, (HUB, "model", "/hf/lora.safetensors"))
        self.assertEqual(render.call_args.args[-1], 20, "the step budget must reach the sampler")
        result = json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])
        self.assertEqual(result["cache"], "local")
        self.assertEqual(result["videos"], 3)
        self.assertEqual([Path(path).name for path in result["outputs"]], ["clip-0.mp4", "clip-1.mp4", "clip-2.mp4"])
        self.assertTrue(all(Path(path).is_file() for path in result["outputs"]))

    def test_main_restores_from_drive_then_deletes_the_staged_token(self) -> None:
        image = self.root / "still.png"
        image.write_bytes(b"png")
        token = self.root / "kk-drive-token.json"
        token.write_text("{}", encoding="utf-8")
        with (
            mock.patch.dict(os.environ, {"KK_DRIVE_TOKEN_FILE": str(token)}),
            mock.patch.object(comfyui_model_cache, "restore", return_value={"verified": True}) as restore,
            mock.patch.object(comfyui_model_cache, "drive_transport", return_value=object()),
            mock.patch.object(worker, "load_pipeline", return_value=FakePipe()) as load,
            mock.patch.object(worker, "render_clip"),
        ):
            code, stdout = self.run_main("NVIDIA A100-SXM4-40GB", ["--images", str(image), "--out-dir", str(self.root / "out")])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])["cache"], "drive")
        self.assertEqual([call.args[1] for call in restore.call_args_list], [worker.RESTORED_DIR, worker.LORA_RESTORED_DIR])
        self.assertEqual(load.call_args.args, (str(worker.RESTORED_DIR), "model", LORA))
        self.assertFalse(token.exists(), "the staged token must not outlive the session")

    def test_main_reports_drive_only_when_both_the_base_and_the_lora_came_from_drive(self) -> None:
        image = self.root / "still.png"
        image.write_bytes(b"png")
        for base, lora, expected in (("drive", "local", "local"), ("local", "drive", "local"), ("drive", "drive", "drive")):
            with (
                self.subTest(base=base, lora=lora),
                mock.patch.object(worker, "choose_weights", return_value=(HUB, base)),
                mock.patch.object(worker, "choose_lora", return_value=(LORA, lora)),
                mock.patch.object(worker, "load_pipeline", return_value=FakePipe()),
                mock.patch.object(worker, "render_clip"),
            ):
                code, stdout = self.run_main("NVIDIA A100-SXM4-40GB", ["--images", str(image), "--out-dir", str(self.root / "out")])
            self.assertEqual(code, 0)
            self.assertEqual(json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])["cache"], expected)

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
