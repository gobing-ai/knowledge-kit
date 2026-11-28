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
import sys
import tempfile
import unittest
from pathlib import Path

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
        self.assertEqual(self.graph["comfyui"]["commit"], "1b6a71c2a1d4a1e9a2b1d0d3ec0c0a6b5d4f9e77")
        self.assertEqual(models["manifest"], "comfyui-h3-models.json")
        self.assertEqual(len(self.graph["comfyui"]["requiredNodes"]), 8)
        self.assertGreater(len(self.graph["request"]["prompt"]), 20)

    def test_prompt_carries_the_first_frame_the_frame_budget_and_no_audio(self) -> None:
        prompt = worker.build_prompt(self.graph, "kk-input-0.png", 73, self.graph["outputs"]["nodeId"])
        self.assertEqual(prompt["4"]["inputs"]["image"], "kk-input-0.png")
        self.assertEqual(prompt["5"]["inputs"]["length"], 73)
        self.assertEqual(prompt["5"]["inputs"]["fps"], self.graph["request"]["fps"])
        self.assertEqual(prompt[self.graph["request"]["promptKey"]]["inputs"]["text"], self.graph["request"]["prompt"])
        save = prompt[self.graph["outputs"]["nodeId"]]
        self.assertEqual(save["class_type"], "SaveWEBM")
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
        clip = comfy / "output" / "clip_00001.mp4"
        clip.write_bytes(b"MP4")
        previous = os.environ.get("KK_COMFYUI_ROOT")
        os.environ["KK_COMFYUI_ROOT"] = str(comfy)
        try:
            entry = {"outputs": {"save": {"images": [{"filename": "clip_00001.mp4"}]}}}
            out = self.root / "clip-0.mp4"
            worker.collect_artifact(entry, self.graph, out)
            self.assertEqual(out.read_bytes(), b"MP4")

            # Two artifacts, an unexpected name or a missing file are refused.
            for bad in (
                {"outputs": {"save": {"images": [{"filename": "clip_00001.mp4"}, {"filename": "clip_00002.mp4"}]}}},
                {"outputs": {"save": {"images": [{"filename": "other.mp4"}]}}},
                {"outputs": {"save": {"images": [{"filename": "clip_00002.mp4"}]}}},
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


if __name__ == "__main__":
    unittest.main(verbosity=2)
