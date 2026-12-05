#!/usr/bin/env python3
"""Fixture for the 0492 R4 measurement spike (`colab_wan21_spike.py`).

No GPU and no network: the spike must measure the shipped worker (never a copy of it), stop at its
first failed phase with that phase's error on a `SPIKE` line, remove the staged Drive token, report
`drive` only when both pins came from Drive, and keep the timed diffusers methods working. The live
A100 numbers stay a deployment step (one session, `.spur/run/0492-spike.log`).
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import struct
import sys
import tempfile
import types
import unittest
from collections.abc import Iterable
from contextlib import AbstractContextManager
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import colab_wan21_i2v as worker  # noqa: E402
import colab_wan21_spike as spike  # noqa: E402
import comfyui_model_cache  # noqa: E402
from comfyui_model_cache import CacheError  # noqa: E402
from test_colab_wan21_i2v import HUB, LORA_FILE, FakeRenderPipe, fake_ml  # noqa: E402

A100 = "NVIDIA A100-SXM4-40GB"
SHIPPED = ("load_pipeline", "render_clip", "choose_lora", "choose_weights", "restore_from_drive")
TIMED_METHODS = ["enable_model_cpu_offload", "from_pretrained", "fuse_lora", "load_lora_weights"]
ORIGINAL_KEYS = {  # lightx2v/ComfyUI layout: `diffusion_model.` prefix, lora_down/lora_up, norm deltas
    "diffusion_model.blocks.0.self_attn.q.lora_down.weight": [64, 5120],
    "diffusion_model.blocks.0.self_attn.q.lora_up.weight": [5120, 64],
    "diffusion_model.blocks.0.self_attn.norm_q.diff": [5120],
}
DIFFUSERS_KEYS = {"transformer.blocks.0.attn1.to_q.lora_A.weight": [64, 5120]}


def safetensors(path: Path, tensors: dict[str, list[int]]) -> None:
    """A header-only safetensors file: the layout audit reads names, never tensor bytes."""
    header, offset = {}, 0
    for name, shape in tensors.items():
        header[name] = {"dtype": "BF16", "shape": shape, "data_offsets": [offset, offset + 2]}
        offset += 2
    raw = json.dumps(header).encode("utf-8")
    raw += b" " * (-len(raw) % 8)  # the header is padded to a multiple of 8
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<Q", len(raw)) + raw + b"\0" * offset)


def cuda_torch(peaks: list[int]) -> types.SimpleNamespace:
    """CUDA-capable `torch`: an A100 with 39.5 GiB and a peak-memory probe the spike resets per render."""
    stats = types.SimpleNamespace(resets=0)
    torch = types.SimpleNamespace(
        __version__="2.9.0",
        cuda=types.SimpleNamespace(
            is_available=lambda: True,
            get_device_name=lambda _index: A100,
            get_device_properties=lambda _index: types.SimpleNamespace(total_memory=39 * 2**30 + 2**29),
            reset_peak_memory_stats=lambda: stats.__setattr__("resets", stats.resets + 1),
            max_memory_allocated=lambda: peaks.pop(0),
        ),
        float32="fp32",
        bfloat16="bf16",
    )
    torch.stats = stats
    return torch


class FakeWanPipeline(FakeRenderPipe):
    """A class whose `from_pretrained` is a classmethod, as in diffusers, so the timed wrappers are real."""

    @classmethod
    def from_pretrained(cls, _model_id: object, **_kwargs: object) -> "FakeWanPipeline":
        return cls()

    def enable_model_cpu_offload(self) -> None:
        self.events.append("offload")


def fake_diffusers(pipe: object, scheduler: object, version: str, converter: bool) -> dict[str, object]:
    modules = fake_ml(pipe, scheduler)
    modules["diffusers"].WanImageToVideoPipeline = FakeWanPipeline
    modules["diffusers"].__version__ = version
    if converter:
        conversion = types.ModuleType(spike.CONVERTER_MODULE)
        setattr(conversion, spike.CONVERTER_NAME, lambda **kwargs: kwargs)
        modules[spike.CONVERTER_MODULE] = conversion
    return modules


def lines(stdout: str, phase: str) -> list[dict[str, object]]:
    """Every SPIKE line of one phase, decoded."""
    found = [
        json.loads(line[len(spike.SPIKE_MARKER) :])
        for line in stdout.splitlines()
        if line.startswith(spike.SPIKE_MARKER)
    ]
    return [entry for entry in found if entry["phase"] == phase]


def phases(stdout: str) -> list[str]:
    return [entry["phase"] for line in stdout.splitlines() if line.startswith(spike.SPIKE_MARKER) for entry in [json.loads(line[len(spike.SPIKE_MARKER) :])]]


class Wan21SpikeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        still = self.root / "still.png"
        still.write_bytes(b"png")
        self.argv = ["--images", str(still), "--out-dir", str(self.root / "out")]
        names = (
            "KK_DRIVE_TOKEN_FILE",
            "KK_DRIVE_CACHE_FOLDER_ID",
            "KK_COLAB_SUPPORT_DIR",
            "KK_COLAB_CACHE_DIR",
            "KK_COLAB_ARGS",
            "KK_WAN21_STEPS",
            "KK_WAN21_OFFLOAD",
        )
        env = mock.patch.dict(os.environ, {name: "" for name in names}, clear=False)
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(self.tmp.cleanup)
        self.hub_lora = self.root / "hub-lora.safetensors"
        safetensors(self.hub_lora, ORIGINAL_KEYS)
        self.hub = types.ModuleType("huggingface_hub")
        self.hub.hf_hub_download = mock.Mock(return_value=str(self.hub_lora))
        self.hub.snapshot_download = mock.Mock(return_value="/hf-cache/snapshots/pinned")
        for name, module in {
            "huggingface_hub": self.hub,
            "peft": types.SimpleNamespace(__version__="0.17.1"),
        }.items():
            patch = mock.patch.dict(sys.modules, {name: module})
            patch.start()
            self.addCleanup(patch.stop)
        self.stderr = io.StringIO()

    def run_spike(
        self, modules: dict[str, object], torch: object, patches: Iterable[AbstractContextManager] | None = None
    ) -> tuple[int, str, list]:
        """The exit code, the stdout and what each supplied patch put in place (its new mock or object)."""
        stdout = io.StringIO()
        started: list = []
        with (
            mock.patch.dict(sys.modules, {"torch": torch, **modules}),
            mock.patch.object(worker, "ensure_ftfy", return_value=True),
            contextlib.ExitStack() as stack,
        ):
            for patch in patches or []:
                started.append(patch.start())
                stack.callback(patch.stop)
            stack.enter_context(contextlib.redirect_stdout(stdout))
            stack.enter_context(contextlib.redirect_stderr(self.stderr))
            code = spike.main(self.argv)
        return code, stdout.getvalue(), started

    def test_the_spike_measures_the_shipped_worker_and_ships_no_copy_of_it(self) -> None:
        for name in SHIPPED:
            self.assertFalse(hasattr(spike, name), f"the spike must call colab_wan21_i2v.{name}, not redefine it")

    def test_environment_gate_records_both_versions_and_passes_at_or_above_the_converter_floor(self) -> None:
        modules = fake_diffusers(FakeWanPipeline(), object(), "0.35.0", converter=True)
        with mock.patch.dict(sys.modules, modules):
            gate = spike.environment_gate()
        self.assertEqual(
            (gate["diffusers"], gate["peft"], gate["peftError"], gate["loraConverter"], gate["headDiffMapped"], gate["verdict"]),
            ("0.35.0", "0.17.1", None, True, True, "ok"),
        )
        self.assertEqual(gate["converterFloor"], "0.33.0")
        with mock.patch.dict(sys.modules, {**modules, "peft": None}):  # `import peft` then raises ImportError
            gate = spike.environment_gate()
        self.assertIsNone(gate["peft"])
        self.assertTrue(str(gate["peftError"]).startswith(("ImportError", "ModuleNotFoundError")))
        early = fake_diffusers(FakeWanPipeline(), object(), "0.33.0", converter=True)
        with mock.patch.dict(sys.modules, early):
            gate = spike.environment_gate()
        # 0.33.0 converts the LoRA but predates the `head.head.diff` mapping: loadable, not yet faithful.
        self.assertEqual((gate["verdict"], gate["headDiffMapped"]), ("ok", False))

    def test_a_diffusers_below_the_lora_converter_floor_stops_the_spike_before_any_weight(self) -> None:
        modules = fake_diffusers(FakeWanPipeline(), object(), "0.32.2", converter=False)
        with (
            mock.patch.object(worker, "choose_lora") as lora,
            mock.patch.object(worker, "load_pipeline") as load,
        ):
            code, stdout, _started = self.run_spike(modules, cuda_torch([0, 0]))
        self.assertEqual(code, 1)
        lora.assert_not_called()
        load.assert_not_called()
        self.assertEqual(lines(stdout, "env")[0]["verdict"], "unsupported")
        self.assertEqual(phases(stdout), ["gpu", "install", "env"], "no phase may run after a failed gate")
        self.assertNotIn(worker.RESULT_MARKER, stdout)

    def test_lora_header_tells_the_original_lightx2v_layout_from_a_diffusers_native_one(self) -> None:
        original = self.root / "original.safetensors"
        safetensors(original, ORIGINAL_KEYS)
        native = self.root / "native.safetensors"
        safetensors(native, DIFFUSERS_KEYS)
        audit = spike.lora_header(original)
        self.assertEqual(
            (audit["layout"], audit["tensors"], audit["dtypes"], audit["prefixes"], audit["deltaTensors"]),
            ("original", 3, ["BF16"], ["diffusion_model"], 1),
        )
        native_audit = spike.lora_header(native)
        self.assertEqual(
            (native_audit["layout"], native_audit["prefixes"], native_audit["deltaTensors"]),
            ("diffusers", ["transformer"], 0),
        )

    def test_timed_pipeline_methods_keep_the_classmethod_and_the_instance_methods_working(self) -> None:
        modules = fake_diffusers(FakeWanPipeline(), object(), "0.35.0", converter=True)
        marks: dict[str, float] = {}
        with mock.patch.dict(sys.modules, modules):
            spike.time_pipeline_methods(marks)
            pipe = modules["diffusers"].WanImageToVideoPipeline.from_pretrained(HUB, vae=object())
            pipe.load_lora_weights("/lora")
            pipe.fuse_lora()
            pipe.enable_model_cpu_offload()
        self.assertIsInstance(pipe, FakeWanPipeline, "from_pretrained must still build through the class")
        self.assertEqual(pipe.events, ["lora", "fuse", "offload"])
        self.assertEqual(pipe.lora_paths, ["/lora"])
        self.assertEqual(sorted(marks), TIMED_METHODS, "each method reports under its own name")
        self.assertTrue(all(isinstance(sec, float) and sec >= 0 for sec in marks.values()))

    def test_a_failed_load_reports_its_error_on_its_own_line_and_no_result(self) -> None:
        modules = fake_diffusers(FakeWanPipeline(), object(), "0.35.0", converter=True)
        with mock.patch.object(worker, "load_pipeline", side_effect=RuntimeError("boom")):
            code, stdout, _started = self.run_spike(modules, cuda_torch([0, 0]))
        self.assertEqual(code, 1)
        self.assertEqual(phases(stdout), ["gpu", "install", "env", "lora-acquire", "lora-layout", "hub-download", "load"])
        self.assertEqual(lines(stdout, "load")[0]["error"], "RuntimeError: boom")
        self.assertEqual(lines(stdout, "render"), [])
        self.assertNotIn(worker.RESULT_MARKER, stdout)

    def test_hub_path_renders_two_four_step_clips_and_times_every_phase(self) -> None:
        modules = fake_diffusers(FakeWanPipeline(), object(), "0.35.0", converter=True)
        torch = cuda_torch([35 * 2**30, 36 * 2**30])
        render = mock.patch.object(worker, "render_clip", side_effect=lambda _p, _i, out, _s, _st: Path(out).write_bytes(b"mp4"))
        code, stdout, (render_mock,) = self.run_spike(modules, torch, [render])
        self.assertEqual(code, 0, self.stderr.getvalue())
        pipe = render_mock.call_args.args[0]  # the pipeline the shipped load_pipeline built
        self.hub.snapshot_download.assert_called_once_with(HUB)
        self.hub.hf_hub_download.assert_called_once()
        (acquire,) = lines(stdout, "lora-acquire")
        self.assertEqual(
            (acquire["cache"], acquire["path"], acquire["bytes"]), ("local", str(self.hub_lora), self.hub_lora.stat().st_size)
        )
        (layout,) = lines(stdout, "lora-layout")
        self.assertEqual((layout["layout"], layout["deltaTensors"]), ("original", 1))
        self.assertEqual(lines(stdout, "hub-download")[0]["dir"], "/hf-cache/snapshots/pinned")
        self.assertEqual(lines(stdout, "drive-restore"), [], "no token was staged, so Drive is never tried")
        (load,) = lines(stdout, "load")
        self.assertEqual(load["offload"], "model")
        for key in ("sec", "pipelineSec", "loraLoadSec", "loraFuseSec", "offloadSec"):
            self.assertIsInstance(load[key], float, key)
        self.assertEqual(pipe.events, ["scheduler", "lora", "fuse", "offload"])  # `render_clip` is faked: no `call`
        self.assertEqual(pipe.lora_paths, [str(self.hub_lora)], "the pipeline is fused from the file the spike acquired")
        renders = lines(stdout, "render")
        self.assertEqual(
            [(r["steps"], r["guidance"], r["shift"], r["peakGiB"]) for r in renders], [(4, 1.0, 5.0, 35.0), (4, 1.0, 5.0, 36.0)]
        )
        self.assertEqual([Path(r["out"]).name for r in renders], ["clip-0.mp4", "clip-1.mp4"])
        self.assertEqual(torch.stats.resets, 2, "the peak probe is reset before every render")
        # The shipped sampler contract reaches `render_clip` unchanged: 4 s clip, 4 steps, same still twice.
        self.assertEqual(render_mock.call_args_list[1].args[1:], (Path(self.argv[1]), self.root / "out" / "clip-1.mp4", 4, 4))
        result = json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])
        self.assertEqual((result["cache"], result["videos"]), ("local", 2))
        self.assertTrue(all(Path(path).is_file() for path in result["outputs"]))

    def test_drive_path_times_each_restore_and_reports_drive_only_when_both_pins_came_from_it(self) -> None:
        shipped_restore = worker.restore_from_drive
        cases = ((False, False, "drive"), (False, True, "local"), (True, False, "local"), (True, True, "local"))
        for snapshot_fails, lora_fails, expected in cases:
            with self.subTest(snapshot_fails=snapshot_fails, lora_fails=lora_fails):
                token = self.root / "kk-drive-token.json"
                token.write_text("{}", encoding="utf-8")
                lora_dir = self.root / "lora"
                safetensors(lora_dir / LORA_FILE, ORIGINAL_KEYS)  # where a successful LoRA restore lands
                self.hub.hf_hub_download.reset_mock()
                self.hub.snapshot_download.reset_mock()

                def restore(_manifest: object, dest: Path, _transport: object) -> dict[str, bool]:
                    # Resolved at call time: `LORA_RESTORED_DIR` is patched inside the run below.
                    fails = {worker.RESTORED_DIR: snapshot_fails, lora_dir: lora_fails}
                    if fails.get(dest):
                        raise CacheError("the Drive cache has no verified object")
                    return {"verified": True}

                restore_mock = mock.patch.object(comfyui_model_cache, "restore", side_effect=restore)
                load = mock.patch.object(worker, "load_pipeline", return_value=FakeRenderPipe())
                patches = [
                    mock.patch.dict(os.environ, {"KK_DRIVE_TOKEN_FILE": str(token)}),
                    mock.patch.object(worker, "LORA_RESTORED_DIR", lora_dir),
                    restore_mock,
                    mock.patch.object(comfyui_model_cache, "drive_transport", return_value=object()),
                    load,
                    mock.patch.object(worker, "render_clip", side_effect=lambda _p, _i, out, _s, _st: Path(out).write_bytes(b"mp4")),
                ]
                modules = fake_diffusers(FakeWanPipeline(), object(), "0.35.0", converter=True)
                code, stdout, started = self.run_spike(modules, cuda_torch([0, 0]), patches)
                self.assertEqual(code, 0, self.stderr.getvalue())
                restore_mock, load = started[2], started[4]
                restores = lines(stdout, "drive-restore")
                # The spike is fail-fast: the cheap LoRA restore is tried before the 90 GB snapshot.
                self.assertEqual([(entry["pin"], entry["ok"]) for entry in restores], [("lora", not lora_fails), ("snapshot", not snapshot_fails)])
                failed = [entry for entry in restores if not entry["ok"]]
                self.assertEqual(len(failed), int(snapshot_fails) + int(lora_fails))
                for entry in failed:
                    self.assertIn("CacheError", entry["error"])
                self.assertEqual(bool(lines(stdout, "hub-download")), snapshot_fails, "only a failed snapshot restore downloads")
                model_id = HUB if snapshot_fails else str(worker.RESTORED_DIR)
                lora_path = str(self.hub_lora) if lora_fails else str(lora_dir / LORA_FILE)
                self.assertEqual(load.call_args.args, (model_id, "model", lora_path))
                self.assertEqual([call.args[1] for call in restore_mock.call_args_list], [lora_dir, worker.RESTORED_DIR])
                self.assertEqual(self.hub.hf_hub_download.call_count, int(lora_fails))
                self.assertEqual(json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])["cache"], expected)
                self.assertFalse(token.exists(), "the staged token must not outlive the session")
                self.assertIs(worker.restore_from_drive, shipped_restore, "the shipped restore is put back after the run")


if __name__ == "__main__":
    unittest.main()
