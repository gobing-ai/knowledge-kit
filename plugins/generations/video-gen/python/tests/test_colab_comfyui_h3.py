#!/usr/bin/env python3
"""Worker fixture for the MiniMax H3 ComfyUI worker (D91 R7, task 0459).

No ComfyUI and no network: the pinned graph, the node preflight, the prompt the worker submits and
the artifact collector are exercised against a temp directory, so the parts that would otherwise only
fail inside a live GPU run are covered here. The live cold/warm rehearsal stays a deployment step.
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import colab_comfyui_h3 as worker  # noqa: E402

API_GRAPH = Path(__file__).resolve().parents[1] / "comfyui-h3-i2v-api.json"


class H3WorkerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.graph = worker.load_graph(API_GRAPH)
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_pinned_graph_names_the_four_cached_weights_and_the_motion_prompt(self) -> None:
        models = self.graph["models"]
        manifest = json.loads((API_GRAPH.parent / models["manifest"]).read_text(encoding="utf-8"))
        pinned = {row["relativePath"] for row in manifest["models"]}
        self.assertEqual(
            pinned,
            {models["diffusion"], models["textEncoder"], models["videoVae"], models["audioVae"]},
            "the graph must reference exactly the four weights 0458 pins",
        )
        # Upstream Comfy-Org/ComfyUI commit verified to ship comfy_extras/nodes_minimax_h3.py.
        self.assertEqual(self.graph["comfyui"]["commit"], "5f0d863aa0c52425ff27d48747bc45f9ab83c454")
        self.assertEqual(models["manifest"], "comfyui-h3-models.json")
        # The preflight list is exactly the graph's node set, so neither can drift from the other.
        prompt = worker.build_prompt(self.graph, "kk-input-0.png", 73, self.graph["outputs"]["nodeId"])
        self.assertEqual(
            sorted(self.graph["comfyui"]["requiredNodes"]),
            sorted({node["class_type"] for node in prompt.values()}),
        )
        self.assertGreater(len(self.graph["request"]["prompt"]), 20)

    def test_prompt_carries_the_first_frame_the_frame_budget_and_no_audio(self) -> None:
        prompt = worker.build_prompt(self.graph, "kk-input-0.png", 73, self.graph["outputs"]["nodeId"])
        by_type = {node["class_type"]: node["inputs"] for node in prompt.values()}
        self.assertEqual(by_type["LoadImage"]["image"], "kk-input-0.png")
        # MiniMaxH3ImageToVideo's upstream schema (nodes_minimax_h3.py @ the pinned commit).
        i2v = by_type["MiniMaxH3ImageToVideo"]
        self.assertEqual(set(i2v), {"clip", "vae", "prompt", "width", "height", "length", "first_frame"})
        self.assertEqual(prompt[i2v["first_frame"][0]]["class_type"], "LoadImage")
        self.assertEqual(i2v["prompt"], self.graph["request"]["prompt"])
        self.assertEqual(i2v["length"], 73)
        self.assertEqual((i2v["length"] - 5) % 17, 0, "H3 snaps length up to the 17k+5 grid")
        self.assertEqual((i2v["width"] % 32, i2v["height"] % 32), (0, 0))
        self.assertEqual(by_type["CLIPLoader"]["type"], "minimax")
        # Loaders take names relative to their models/<kind>/ folder, not the cache's relative path.
        self.assertEqual(by_type["UNETLoader"]["unet_name"], "minimax_h3_fl2va_pruned_int8_convrot.safetensors")
        self.assertEqual(by_type["VAELoader"]["vae_name"], "minimax_h3_video_vae_int8_convrot.safetensors")
        self.assertEqual(by_type["CreateVideo"]["fps"], self.graph["request"]["fps"])
        save = prompt[self.graph["outputs"]["nodeId"]]
        self.assertEqual(save["class_type"], "SaveVideo")
        # The runner downloads clip-0.mp4, so the container must really be MP4.
        self.assertEqual((save["inputs"]["format"], save["inputs"]["format.codec"]), ("mp4", "h264"))
        # Narration is the shell's: the worker graph has no audio input at all.
        self.assertNotIn("audio", json.dumps(prompt).lower())

    def test_node_preflight_refuses_a_runtime_missing_a_pinned_node(self) -> None:
        info = {node: {} for node in self.graph["comfyui"]["requiredNodes"]}
        worker.assert_nodes(info, self.graph["comfyui"]["requiredNodes"])
        del info["MiniMaxH3ImageToVideo"]
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr), self.assertRaises(SystemExit) as refusal:
            worker.assert_nodes(info, self.graph["comfyui"]["requiredNodes"])
        self.assertEqual(refusal.exception.code, 1)
        self.assertIn("MiniMaxH3ImageToVideo", stderr.getvalue())

    def test_artifact_collection_accepts_exactly_one_expected_clip(self) -> None:
        comfy = self.root / "ComfyUI"
        (comfy / "output").mkdir(parents=True)
        (comfy / "main.py").write_text("# stub")
        (comfy / "output" / "kk-h3").mkdir()
        clip = comfy / "output" / "kk-h3" / "clip_00001_.mp4"
        clip.write_bytes(b"MP4")
        previous = os.environ.get("KK_COMFYUI_ROOT")
        os.environ["KK_COMFYUI_ROOT"] = str(comfy)
        try:
            # SaveVideo reports the basename plus the prefix's subfolder (ui.PreviewVideo).
            entry = {"outputs": {"save": {"images": [{"filename": "clip_00001_.mp4", "subfolder": "kk-h3"}]}}}
            out = self.root / "clip-0.mp4"
            worker.collect_artifact(entry, self.graph, out)
            self.assertEqual(out.read_bytes(), b"MP4")

            # Two artifacts, an unexpected name or a missing file are refused.
            for bad in (
                {"outputs": {"save": {"images": [{"filename": "clip_00001.mp4"}, {"filename": "clip_00002.mp4"}]}}},
                {"outputs": {"save": {"images": [{"filename": "other.mp4"}]}}},
                {"outputs": {"save": {"images": [{"filename": "clip_00002.mp4", "subfolder": "kk-h3"}]}}},
                {"outputs": {"save": {"images": [{"filename": "clip_00001_.mp4", "subfolder": "../kk-h3"}]}}},
                {"outputs": {"save": {"images": [{"filename": "clip_00001_.mp4", "subfolder": "elsewhere"}]}}},
            ):
                with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                    worker.collect_artifact(bad, self.graph, self.root / "bad.mp4")
        finally:
            if previous is None:
                del os.environ["KK_COMFYUI_ROOT"]
            else:
                os.environ["KK_COMFYUI_ROOT"] = previous

    def test_cli_refuses_a_missing_first_frame_and_an_out_of_range_frame_count(self) -> None:
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr), self.assertRaises(SystemExit) as missing:
            worker.main(["--first-frame", str(self.root / "gone.png"), "--out-dir", str(self.root)])
        self.assertEqual(missing.exception.code, 1)
        self.assertIn("missing or empty", stderr.getvalue())
        frame = self.root / "frame.png"
        frame.write_bytes(b"PNG")
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr), self.assertRaises(SystemExit) as frames:
            worker.main(["--first-frame", str(frame), "--out-dir", str(self.root), "--frames", "0"])
        self.assertEqual(frames.exception.code, 1)
        self.assertIn("frames must be between", stderr.getvalue())
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr), self.assertRaises(SystemExit) as off_grid:
            worker.main(["--first-frame", str(frame), "--out-dir", str(self.root), "--frames", "50"])
        self.assertEqual(off_grid.exception.code, 1)
        self.assertIn("17k+5", stderr.getvalue())

    def test_runtime_commit_is_read_from_the_checkout_not_copied_from_the_pin(self) -> None:
        checkout = self.root / "ComfyUI"
        checkout.mkdir()
        self.assertIsNone(worker.runtime_commit(checkout), "a non-git checkout reports no commit")
        git = ["git", "-C", str(checkout), "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
        subprocess.run([*git, "init", "-q"], check=True)
        subprocess.run([*git, "commit", "-q", "--allow-empty", "-m", "x"], check=True)
        head = subprocess.run([*git, "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()
        self.assertEqual(worker.runtime_commit(checkout), head)

    def test_weights_restore_into_the_comfyui_models_folder_by_default(self) -> None:
        saved = {key: os.environ.pop(key, None) for key in ("KK_COMFYUI_ROOT", "KK_COMFYUI_MODELS")}
        try:
            os.environ["KK_COMFYUI_ROOT"] = "/srv/ComfyUI"
            self.assertEqual(worker.models_dir(), Path("/srv/ComfyUI/models"))
            os.environ["KK_COMFYUI_MODELS"] = "/mnt/weights"
            self.assertEqual(worker.models_dir(), Path("/mnt/weights"))
        finally:
            for key, value in saved.items():
                os.environ.pop(key, None)
                if value is not None:
                    os.environ[key] = value

    def test_the_runner_args_arrive_through_KK_COLAB_ARGS_not_the_kernel_argv(self) -> None:
        # `colab exec` runs the file inside a kernel whose argv is the kernel's own; the runner's
        # contract is the KK_COLAB_ARGS env, exactly as the Wan and presenter workers read it.
        env = {**os.environ, "KK_COLAB_ARGS": json.dumps(["--first-frame", str(self.root / "gone.png"), "--out-dir", str(self.root)])}
        result = subprocess.run(
            [sys.executable, str(Path(worker.__file__)), "--kernel-junk"], env=env, capture_output=True, text=True, check=False
        )
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("missing or empty", result.stderr)

    def test_support_files_come_from_the_staged_dir_on_the_vm(self) -> None:
        saved = os.environ.pop("KK_COLAB_SUPPORT_DIR", None)
        try:
            os.environ["KK_COLAB_SUPPORT_DIR"] = str(self.root / "absent")
            self.assertEqual(worker.support_dir(), API_GRAPH.parent, "a local run reads its own siblings")
            os.environ["KK_COLAB_SUPPORT_DIR"] = str(self.root)
            self.assertEqual(worker.support_dir(), self.root, "the VM reads what the runner staged")
        finally:
            os.environ.pop("KK_COLAB_SUPPORT_DIR", None)
            if saved is not None:
                os.environ["KK_COLAB_SUPPORT_DIR"] = saved

    def test_the_first_frame_is_staged_where_LoadImage_reads(self) -> None:
        frame = self.root / "kk-input-0.png"
        frame.write_bytes(b"PNG")
        checkout = self.root / "ComfyUI"
        name = worker.stage_first_frame(frame, checkout)
        self.assertEqual(name, "kk-input-0.png")
        self.assertEqual((checkout / "input" / name).read_bytes(), b"PNG")

    def test_ensure_comfyui_bootstraps_absent_checkout_and_skips_present(self) -> None:
        checkout = self.root / "ComfyUI"
        calls: list[list[str]] = []

        def fake_run(cmd: list[str], **_kwargs: object) -> subprocess.CompletedProcess[str]:
            calls.append(cmd)
            return subprocess.CompletedProcess(cmd, 0)

        with mock.patch.object(worker.subprocess, "run", side_effect=fake_run):
            worker.ensure_comfyui(checkout, "Comfy-Org/ComfyUI", "5f0d863aa0c52425ff27d48747bc45f9ab83c454")

        self.assertEqual(
            calls,
            [
                ["git", "clone", "https://github.com/Comfy-Org/ComfyUI", str(checkout)],
                ["git", "-C", str(checkout), "checkout", "5f0d863aa0c52425ff27d48747bc45f9ab83c454"],
                ["pip", "install", "-r", str(checkout / "requirements.txt")],
            ],
        )

        # Present checkout: untouched.
        checkout.mkdir(parents=True, exist_ok=True)
        (checkout / "main.py").write_text("# existing", encoding="utf-8")
        calls.clear()
        with mock.patch.object(worker.subprocess, "run", side_effect=fake_run):
            worker.ensure_comfyui(checkout, "Comfy-Org/ComfyUI", "5f0d863aa0c52425ff27d48747bc45f9ab83c454")
        self.assertEqual(calls, [])

    def test_ensure_comfyui_names_failing_step_on_stderr(self) -> None:
        checkout = self.root / "ComfyUI"
        for failing_index, step_name in [(0, "clone"), (1, "checkout"), (2, "pip")]:
            calls = 0

            def fake_run(cmd: list[str], **_kwargs: object) -> subprocess.CompletedProcess[str]:
                nonlocal calls
                idx = calls
                calls += 1
                return subprocess.CompletedProcess(cmd, 1 if idx == failing_index else 0)

            stderr = io.StringIO()
            with (
                mock.patch.object(worker.subprocess, "run", side_effect=fake_run),
                contextlib.redirect_stderr(stderr),
                self.assertRaises(SystemExit) as ctx,
            ):
                worker.ensure_comfyui(checkout, "Comfy-Org/ComfyUI", "deadbeef")
            self.assertEqual(ctx.exception.code, 1)
            self.assertIn(f"comfyui bootstrap {step_name} failed", stderr.getvalue())

    def test_main_chmods_and_unlinks_drive_token(self) -> None:
        token = self.root / "drive-token.json"
        token.write_text('{"access_token":"secret"}', encoding="utf-8")
        os.chmod(token, 0o644)
        frame = self.root / "frame.png"
        frame.write_bytes(b"PNG")
        out_dir = self.root / "out"
        graph = Path(worker.__file__).resolve().parent / "comfyui-h3-i2v-api.json"
        observed_mode: list[int] = []

        def fake_restore(_graph: dict, _cache: Path) -> dict:
            observed_mode.append(os.stat(token).st_mode & 0o777)
            raise SystemExit(1)

        saved_token = os.environ.get("KK_DRIVE_TOKEN_FILE")
        try:
            os.environ["KK_DRIVE_TOKEN_FILE"] = str(token)
            with (
                mock.patch.object(worker, "ensure_comfyui"),
                mock.patch.object(worker, "restore_weights", side_effect=fake_restore),
                self.assertRaises(SystemExit),
            ):
                worker.main(
                    [
                        "--first-frame",
                        str(frame),
                        "--out-dir",
                        str(out_dir),
                        "--api-graph",
                        str(graph),
                    ]
                )
        finally:
            if saved_token is None:
                os.environ.pop("KK_DRIVE_TOKEN_FILE", None)
            else:
                os.environ["KK_DRIVE_TOKEN_FILE"] = saved_token

        self.assertEqual(observed_mode, [0o600])
        self.assertFalse(token.exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
