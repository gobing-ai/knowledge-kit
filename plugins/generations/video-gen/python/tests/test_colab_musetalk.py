#!/usr/bin/env python3
"""Worker fixture for the MuseTalk fresh-VM bootstrap (0493 R1/R3).

No torch, no network and no GPU: `subprocess.run` and `urllib.request.urlopen` are stubbed, so the
command order, the interpreter that runs inference, checksum handling and exit codes are observed here.
The live T4 run stays a deployment step (0493 AC4).
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import colab_musetalk as worker  # noqa: E402

FAKE_BYTES = b"weight-bytes"
FAKE_SHA = hashlib.sha256(FAKE_BYTES).hexdigest()


def fake_weights() -> list[worker.WeightFile]:
    return [worker.WeightFile(w.relative_path, w.url, FAKE_SHA) for w in worker.WEIGHTS]


class FakeResponse(io.BytesIO):
    def __enter__(self) -> FakeResponse:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


def fake_urlopen(body: bytes = FAKE_BYTES):
    return mock.patch.object(worker.urllib.request, "urlopen", side_effect=lambda *a, **k: FakeResponse(body))


class Recorder:
    """Stands in for subprocess.run; `fail_on` names a substring whose command raises."""

    def __init__(self, fail_on: str | None = None) -> None:
        self.calls: list[tuple[list[str], dict]] = []
        self.fail_on = fail_on

    def __call__(self, cmd: list[str], **kwargs: object) -> subprocess.CompletedProcess:
        self.calls.append((list(cmd), kwargs))
        if self.fail_on and any(self.fail_on in part for part in cmd):
            raise subprocess.CalledProcessError(1, cmd)
        return subprocess.CompletedProcess(cmd, 0)

    def find(self, needle: str) -> list[list[str]]:
        return [cmd for cmd, _ in self.calls if any(needle in part for part in cmd)]


class FakePopen:
    """Adapts a subprocess.run-style fake (returns CompletedProcess or raises) to the Popen surface."""

    def __init__(self, run, cmd: list[str], **kwargs: object) -> None:
        try:
            result = run(cmd, **kwargs)
            self.returncode, out = result.returncode, result.stdout or ""
        except subprocess.CalledProcessError as error:
            self.returncode, out = error.returncode, ""
        self.stdout = io.StringIO(out)

    def __enter__(self) -> "FakePopen":
        return self

    def __exit__(self, *exc: object) -> None:
        return None


def fake_popen(run):
    return mock.patch.object(worker.subprocess, "Popen", lambda cmd, **kw: FakePopen(run, cmd, **kw))


class MuseTalkBootstrapTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="kk-musetalk-test-"))
        self.addCleanup(lambda: __import__("shutil").rmtree(self.tmp, ignore_errors=True))
        self.portrait = self.tmp / "portrait.png"
        self.audio = self.tmp / "hook.wav"
        self.portrait.write_bytes(b"png")
        self.audio.write_bytes(b"wav")
        torch = types.ModuleType("torch")
        torch.cuda = types.SimpleNamespace(is_available=lambda: True)
        patcher = mock.patch.dict(sys.modules, {"torch": torch})
        patcher.start()
        self.addCleanup(patcher.stop)

    def run_main(self, *extra: str) -> tuple[int, str]:
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = worker.main(["--portrait", str(self.portrait), "--audio", str(self.audio),
                                "--out", str(self.tmp / "out" / "presenter.mp4"), *extra])
        return code, err.getvalue()

    def test_weights_cover_every_v15_inference_file_with_a_pinned_source_and_sha256(self) -> None:
        paths = {w.relative_path for w in worker.WEIGHTS}
        self.assertEqual(paths, {
            "musetalkV15/unet.pth", "musetalkV15/musetalk.json", "sd-vae/config.json",
            "sd-vae/diffusion_pytorch_model.bin", "whisper/config.json", "whisper/pytorch_model.bin",
            "whisper/preprocessor_config.json", "dwpose/dw-ll_ucoco_384.pth",
            "face-parse-bisent/79999_iter.pth", "face-parse-bisent/resnet18-5c106cde.pth",
        })
        for w in worker.WEIGHTS:
            self.assertRegex(w.sha256, r"^[0-9a-f]{64}$", w.relative_path)
            self.assertNotIn("hf-mirror", w.url)
            if "huggingface.co" in w.url:
                # a resolve URL pinned to a 40-hex revision, never `main`
                self.assertRegex(w.url, r"^https://huggingface\.co/[^/]+/[^/]+/resolve/[0-9a-f]{40}/", w.url)

    def test_fresh_vm_clones_builds_the_env_installs_pins_and_fetches_weights_in_order(self) -> None:
        rec = Recorder()
        with fake_popen(rec), fake_urlopen(), \
                mock.patch.object(worker, "WEIGHTS", fake_weights()):
            repo, python = worker.bootstrap(self.tmp / "kk")
        self.assertEqual(repo, self.tmp / "kk" / "repo")
        self.assertEqual(python, self.tmp / "kk" / "venv" / "bin" / "python")
        flat = [" ".join(cmd) for cmd, _ in rec.calls]
        order = [next(i for i, c in enumerate(flat) if needle in c) for needle in (
            "git clone", worker.MUSETALK_COMMIT, "pip install", "--python 3.10",
            "torch==2.0.1", "requirements.txt", "mmcv==2.0.1")]
        self.assertEqual(order, sorted(order), flat)
        torch_cmd = rec.find("torch==2.0.1")[0]
        self.assertIn("https://download.pytorch.org/whl/cu118", torch_cmd)
        self.assertIn(str(python), torch_cmd)
        # mmengine imports pkg_resources, which current setuptools no longer ships (live 0493 run 4)
        self.assertIn("setuptools==69.5.1", rec.find("requirements.txt")[0])
        mim_cmd = rec.find("mmcv==2.0.1")[0]
        for pin in worker.MIM_PINS:
            self.assertIn(pin, mim_cmd)
        self.assertTrue(any("download.openmmlab.com/mmcv/dist/cu118/torch2.0" in part for part in mim_cmd))
        # nothing MuseTalk pins is ever installed into the kernel interpreter, only uv itself
        kernel_installs = [cmd for cmd in rec.find("install") if cmd[:3] == [sys.executable, "-m", "pip"]]
        self.assertEqual([cmd[-1] for cmd in kernel_installs], ["uv"])
        self.assertTrue(all("--python" in cmd for cmd in rec.find("uv") if "pip" in cmd and cmd[-1] != "uv"))
        for w in worker.WEIGHTS:
            dest = repo / "models" / w.relative_path
            self.assertEqual(dest.read_bytes(), FAKE_BYTES)
            self.assertFalse(dest.with_suffix(dest.suffix + ".part").exists())

    def test_a_fresh_vm_runs_inference_with_the_env_python_in_the_checkout(self) -> None:
        repo, python = self.tmp / "kk" / "repo", self.tmp / "kk" / "venv" / "bin" / "python"
        rendered: list[tuple] = []
        with mock.patch.object(worker, "BOOTSTRAP_ROOT", self.tmp / "kk"), \
                mock.patch.object(worker, "bootstrap", return_value=(repo, python)) as boot, \
                mock.patch.object(worker, "render_presenter", side_effect=lambda *a: (rendered.append(a),
                                                                                    a[4].write_bytes(b"mp4"))):
            code, err = self.run_main()
        self.assertEqual(code, 0, err)
        boot.assert_called_once_with(self.tmp / "kk")
        self.assertEqual(rendered[0][:2], (repo, python))

    def test_render_presenter_invokes_upstream_inference_with_the_given_interpreter(self) -> None:
        repo = self.tmp / "repo"
        (repo / "scripts").mkdir(parents=True)
        (repo / "scripts" / "inference.py").write_text("")
        out = self.tmp / "presenter.mp4"
        python = Path("/content/kk-musetalk/venv/bin/python")

        def run(cmd: list[str], **kwargs: object) -> subprocess.CompletedProcess:
            result_dir = Path(cmd[cmd.index("--result_dir") + 1])
            (result_dir / "v15").mkdir(parents=True)
            (result_dir / "v15" / out.name).write_bytes(b"mp4")
            run.seen = (cmd, kwargs)
            return subprocess.CompletedProcess(cmd, 0)

        kernel_env = {"MPLBACKEND": "module://matplotlib_inline.backend_inline", "PYTHONPATH": "/env/python"}
        with fake_popen(run), mock.patch.dict("os.environ", kernel_env):
            worker.render_presenter(repo, python, self.portrait, self.audio, out)
        cmd, kwargs = run.seen
        self.assertEqual(cmd[:3], [str(python), "-m", "scripts.inference"])
        self.assertEqual(kwargs["cwd"], repo)
        # the Colab kernel's inline backend and package path must not leak into the 3.10 env (live 0493 run)
        self.assertEqual(kwargs["env"]["MPLBACKEND"], "Agg")
        self.assertNotIn("PYTHONPATH", kwargs["env"])
        self.assertEqual(kwargs["env"]["PYTHONUNBUFFERED"], "1")  # a piped child block-buffers otherwise
        self.assertEqual(out.read_bytes(), b"mp4")

    def test_child_output_reaches_the_worker_stderr_when_inference_or_an_install_fails(self) -> None:
        # Colab exec runs the worker in the IPython kernel: an inheriting child writes to the kernel's
        # real fds, outside the captured cell streams, so its traceback never reached the worker log.
        def failing(cmd: list[str], **kwargs: object) -> subprocess.CompletedProcess:
            return subprocess.CompletedProcess(cmd, 1, stdout=f"Traceback: boom in {cmd[-1]}\n")

        repo = self.tmp / "repo"
        err = io.StringIO()
        with fake_popen(failing), contextlib.redirect_stderr(err):
            with self.assertRaises(subprocess.CalledProcessError):
                worker.render_presenter(repo, Path("py"), self.portrait, self.audio, self.tmp / "p.mp4")
        self.assertIn("Traceback: boom in --use_float16", err.getvalue())

        with mock.patch.object(worker, "BOOTSTRAP_ROOT", self.tmp / "kk-out"), \
                fake_popen(failing):
            code, err_text = self.run_main()
        self.assertEqual(code, 1)
        self.assertIn("Traceback: boom in", err_text)
        self.assertIn("musetalk: bootstrap failed: clone:", err_text)

    def test_a_prepared_checkout_with_all_weights_skips_the_bootstrap(self) -> None:
        repo = self.tmp / "prepared"
        (repo / "scripts").mkdir(parents=True)
        (repo / "scripts" / "inference.py").write_text("")
        for w in worker.WEIGHTS:
            (repo / "models" / w.relative_path).parent.mkdir(parents=True, exist_ok=True)
            (repo / "models" / w.relative_path).write_bytes(b"x")
        rec = Recorder()
        with fake_popen(rec), \
                mock.patch.object(worker.urllib.request, "urlopen") as urlopen, \
                mock.patch.object(worker, "bootstrap") as boot, \
                mock.patch.object(worker, "render_presenter",
                                  side_effect=lambda *a: a[4].write_bytes(b"mp4")) as render:
            code, err = self.run_main("--repo", str(repo))
        self.assertEqual(code, 0, err)
        boot.assert_not_called()
        urlopen.assert_not_called()
        self.assertEqual(rec.calls, [])
        self.assertEqual(render.call_args.args[:2], (repo, Path(sys.executable)))

    def test_a_checkout_missing_a_weight_is_not_prepared(self) -> None:
        repo = self.tmp / "partial"
        (repo / "scripts").mkdir(parents=True)
        (repo / "scripts" / "inference.py").write_text("")
        self.assertFalse(worker.prepared(repo))

    def test_the_old_hf_home_checkout_default_is_gone(self) -> None:
        with mock.patch.dict("os.environ", {"KK_MUSETALK_REPO": ""}, clear=False):
            self.assertIsNone(worker.parse_args(["--portrait", "p", "--audio", "a"]).repo or None)

    def test_each_bootstrap_failure_exits_1_naming_the_failing_step(self) -> None:
        for n, (fail_on, step) in enumerate((("clone", "clone"), ("--python", "venv"), ("torch==2.0.1", "pip"),
                                             ("mmcv==2.0.1", "mim"))):
            with self.subTest(step=step):
                rec = Recorder(fail_on=fail_on)
                with mock.patch.object(worker, "BOOTSTRAP_ROOT", self.tmp / f"root{n}"), \
                        fake_popen(rec), fake_urlopen(), \
                        mock.patch.object(worker, "WEIGHTS", fake_weights()), \
                        mock.patch.object(worker, "render_presenter") as render:
                    code, err = self.run_main()
                self.assertEqual(code, 1)
                self.assertIn(f"musetalk: bootstrap failed: {step}:", err)
                render.assert_not_called()

    def test_a_checksum_mismatch_exits_1_and_leaves_no_weight_or_part_file(self) -> None:
        root = self.tmp / "kk-sha"
        with mock.patch.object(worker, "BOOTSTRAP_ROOT", root), \
                fake_popen(Recorder()), fake_urlopen(b"tampered"), \
                mock.patch.object(worker, "WEIGHTS", fake_weights()), \
                mock.patch.object(worker, "render_presenter") as render:
            code, err = self.run_main()
        self.assertEqual(code, 1)
        self.assertIn("musetalk: bootstrap failed: weights:", err)
        self.assertIn("sha256", err)
        render.assert_not_called()
        models = root / "repo" / "models"
        self.assertEqual([p for p in models.rglob("*") if p.is_file()] if models.exists() else [], [])

    def test_a_weight_already_present_with_the_right_sha256_is_not_downloaded_again(self) -> None:
        weight = worker.WeightFile("x/w.bin", "https://example.invalid/w.bin", FAKE_SHA)
        dest = self.tmp / "w.bin"
        dest.write_bytes(FAKE_BYTES)
        with mock.patch.object(worker.urllib.request, "urlopen") as urlopen:
            worker.fetch_weight(weight, dest)
        urlopen.assert_not_called()

    def test_a_present_weight_with_the_wrong_sha256_is_replaced(self) -> None:
        weight = worker.WeightFile("x/w.bin", "https://example.invalid/w.bin", FAKE_SHA)
        dest = self.tmp / "w.bin"
        dest.write_bytes(b"stale")
        with fake_urlopen():
            worker.fetch_weight(weight, dest)
        self.assertEqual(dest.read_bytes(), FAKE_BYTES)



class MuseTalkBatchTest(unittest.TestCase):
    """0549 R4: repeatable paired --audio/--out renders sequentially in one bootstrap."""

    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="kk-musetalk-batch-"))
        self.addCleanup(lambda: __import__("shutil").rmtree(self.tmp, ignore_errors=True))
        self.portrait = self.tmp / "portrait.png"
        self.portrait.write_bytes(b"png")
        self.audios = []
        for index in range(3):
            audio = self.tmp / f"chunk-{index + 1}.wav"
            audio.write_bytes(b"wav")
            self.audios.append(audio)
        torch = types.ModuleType("torch")
        torch.cuda = types.SimpleNamespace(is_available=lambda: True)
        patcher = mock.patch.dict(sys.modules, {"torch": torch})
        patcher.start()
        self.addCleanup(patcher.stop)

    def prepared_repo(self, root: Path) -> Path:
        (root / "scripts").mkdir(parents=True)
        (root / "scripts" / "inference.py").write_text("")
        for w in worker.WEIGHTS:
            path = root / "models" / w.relative_path
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"x")
        return root

    def batch_args(self) -> list[str]:
        args = ["--portrait", str(self.portrait), "--repo", str(self.tmp / "prepared")]
        for index, audio in enumerate(self.audios):
            args += ["--audio", str(audio), "--out", str(self.tmp / "out" / f"presenter-{index + 1}.mp4")]
        return args

    def test_pairs_render_sequentially_once_bootstrapped_and_report_all_outputs(self) -> None:
        repo = self.prepared_repo(self.tmp / "prepared")
        rendered: list[tuple] = []
        stdout = io.StringIO()
        with mock.patch.object(worker, "bootstrap") as boot, \
                mock.patch.object(worker, "render_presenter",
                                  side_effect=lambda *a: (rendered.append(a), a[4].write_bytes(b"mp4"))), \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(io.StringIO()):
            code = worker.main(self.batch_args())
        self.assertEqual(code, 0)
        boot.assert_not_called()
        self.assertEqual([call[3] for call in rendered], [a.resolve() for a in self.audios])
        self.assertEqual([call[4].name for call in rendered],
                         ["presenter-1.mp4", "presenter-2.mp4", "presenter-3.mp4"])
        marker_line = [line for line in stdout.getvalue().splitlines()
                       if line.startswith(worker.RESULT_MARKER)][-1]
        result = json.loads(marker_line[len(worker.RESULT_MARKER):])
        self.assertEqual(result["videos"], 3)
        self.assertEqual([Path(p).name for p in result["outputs"]],
                         ["presenter-1.mp4", "presenter-2.mp4", "presenter-3.mp4"])

    def test_a_fresh_vm_bootstraps_once_for_every_segment(self) -> None:
        repo, python = self.tmp / "kk" / "repo", self.tmp / "kk" / "venv" / "bin" / "python"
        rendered: list[tuple] = []
        args = ["--portrait", str(self.portrait)]
        for index, audio in enumerate(self.audios):
            args += ["--audio", str(audio), "--out", str(self.tmp / "fresh" / f"p-{index + 1}.mp4")]
        with mock.patch.object(worker, "BOOTSTRAP_ROOT", self.tmp / "kk"), \
                mock.patch.object(worker, "bootstrap", return_value=(repo, python)) as boot, \
                mock.patch.object(worker, "render_presenter",
                                  side_effect=lambda *a: (rendered.append(a), a[4].write_bytes(b"mp4"))), \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            code = worker.main(args)
        self.assertEqual(code, 0)
        boot.assert_called_once_with(self.tmp / "kk")
        self.assertEqual(len(rendered), 3)

    def test_mismatched_or_missing_pairs_fail_before_bootstrap(self) -> None:
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = worker.main(["--portrait", str(self.portrait),
                                "--audio", str(self.audios[0]), "--audio", str(self.audios[1]),
                                "--out", str(self.tmp / "one.mp4")])
        self.assertEqual(code, 1)
        self.assertIn("need the same number of --out values", err.getvalue())

        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = worker.main(["--portrait", str(self.portrait),
                                "--audio", str(self.tmp / "gone.wav"), "--out", str(self.tmp / "x.mp4")])
        self.assertEqual(code, 1)
        self.assertIn("audio missing", err.getvalue())

    def test_a_missing_segment_output_fails_the_batch(self) -> None:
        self.prepared_repo(self.tmp / "prepared")
        calls = {"n": 0}

        def render(*a: object) -> None:
            calls["n"] += 1
            if calls["n"] == 2:
                return  # never writes the second output
            a[4].write_bytes(b"mp4")

        err = io.StringIO()
        with mock.patch.object(worker, "render_presenter", side_effect=render), \
                contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = worker.main(self.batch_args())
        self.assertEqual(code, 1)
        self.assertIn("no output written", err.getvalue())
        self.assertEqual(calls["n"], 2)


if __name__ == "__main__":
    unittest.main()
