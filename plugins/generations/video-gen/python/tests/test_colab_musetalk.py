#!/usr/bin/env python3
"""Worker fixture for the MuseTalk bootstrap worker (0493 AC1-AC3, AC4 round 3).

No GPU, no network and no VM: `subprocess.run`, `subprocess.Popen`, `urllib.request.urlopen`,
`shutil.which` and `torch` are replaced by a recording fake of a fresh Colab VM, so the bootstrap order,
the prepared-checkout shortcut and the failure contract are exercised end to end through `main`. One
test runs upstream's entry point as a real child, because what it prints must survive the worker. The
real timings - bootstrap and inference against the 600 s budget - stay deployment measurements.
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import types
import unittest
from collections.abc import Callable, Iterator
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import colab_musetalk as worker  # noqa: E402

CUDA_TORCH = types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: True))

# Two synthetic pins: the behaviour tests run the real download/verify/replace path against them, while
# the measured table is locked separately below.
HUB_PAYLOAD = b"hub payload"
DRIVE_PAYLOAD = b"drive payload"
PAYLOADS = (HUB_PAYLOAD, DRIVE_PAYLOAD)
PINNED = (
    worker.WeightFile(
        "models/musetalkV15/unet.pth",
        "https://huggingface.co/TMElyralab/MuseTalk/resolve/0123456789abcdef0123456789abcdef01234567/musetalkV15/unet.pth",
        hashlib.sha256(HUB_PAYLOAD).hexdigest(),
    ),
    worker.WeightFile(
        "models/face-parse-bisent/79999_iter.pth",
        "https://drive.google.com/uc?id=154JgKpzCPW82qINcVieuPH3fZ2e0P812",
        hashlib.sha256(DRIVE_PAYLOAD).hexdigest(),
    ),
)


class Call(types.SimpleNamespace):
    """One child the worker issued (`subprocess.run`, or the streamed `Popen`), with its working directory."""

    cmd: list[str]
    cwd: Path | None


class FakeChild:
    """The streamed inference child once it has exited 0: nothing left to read."""

    def __init__(self) -> None:
        self.stdout: Iterator[str] = iter(())

    def wait(self) -> int:
        return 0

    def __enter__(self) -> FakeChild:
        return self

    def __exit__(self, *exc: object) -> None:
        return None


class FreshVm:
    """What a fresh Colab VM does when the worker drives it: every command and download, in order."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.events: list[str] = []
        self.calls: list[Call] = []
        self.downloads: list[str] = []
        self.bodies: dict[str, bytes] = {PINNED[0].url: HUB_PAYLOAD, PINNED[1].url: DRIVE_PAYLOAD}
        self.failing: Callable[[list[str]], bool] = lambda _argv: False

    def first(self, token: str) -> int:
        return next(index for index, event in enumerate(self.events) if token in event)

    def commands(self, token: str) -> list[Call]:
        return [call for call in self.calls if token in " ".join(call.cmd)]

    def body(self, url: str) -> bytes:
        return self.bodies.get(url, b"payload for " + url.encode())

    def run(
        self, cmd: list[object], check: bool = True, cwd: Path | None = None
    ) -> subprocess.CompletedProcess[list[str]]:
        argv = [str(part) for part in cmd]
        self.events.append(" ".join(argv))
        self.calls.append(Call(cmd=argv, cwd=cwd))
        if self.failing(argv):
            raise subprocess.CalledProcessError(1, argv)
        self.materialise(argv)
        return subprocess.CompletedProcess(argv, 0)

    def popen(self, cmd: list[object], cwd: Path | None = None, **_options: object) -> FakeChild:
        """Upstream's inference is streamed, so it is the one child that is not `run`; here it exits 0."""
        argv = [str(part) for part in cmd]
        self.events.append(" ".join(argv))
        self.calls.append(Call(cmd=argv, cwd=cwd))
        self.materialise(argv)
        return FakeChild()

    def materialise(self, argv: list[str]) -> None:
        """Stand in for git, gdown and upstream's inference, creating only what the worker reads next."""
        if argv[:2] == ["git", "clone"]:
            Path(argv[3]).mkdir(parents=True, exist_ok=True)
        elif argv[:2] == ["git", "-C"]:
            scripts = Path(argv[2], "scripts")
            scripts.mkdir(parents=True, exist_ok=True)
            (scripts / "inference.py").write_text("# fake checkout\n", encoding="utf-8")
        elif argv[1:3] == ["-m", "gdown"]:
            Path(argv[argv.index("-O") + 1]).write_bytes(self.body(argv[3]))
        elif argv[1:3] == ["-m", "scripts.inference"]:
            config = Path(argv[argv.index("--inference_config") + 1])
            name = json.loads(config.read_text(encoding="utf-8"))["presenter"]["result_name"]
            output = Path(argv[argv.index("--result_dir") + 1], "v15", name)
            output.parent.mkdir(parents=True)
            output.write_bytes(b"mp4")

    def urlopen(self, url: str, timeout: int | None = None) -> io.BytesIO:
        self.events.append(f"GET {url}")
        self.downloads.append(url)
        return io.BytesIO(self.body(url))


def result_of(stdout: str) -> dict[str, object]:
    """The worker's single machine-readable result line, decoded."""
    return json.loads(stdout.split(worker.RESULT_MARKER, 1)[1])


class MusetalkBootstrapTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.bootstrap = self.root / "kk-musetalk"
        self.stderr = io.StringIO()
        env = mock.patch.dict(os.environ, {"KK_MUSETALK_REPO": "", "KK_COLAB_CACHE_DIR": ""})
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(self.tmp.cleanup)

    # --- behaviour runs on synthetic pins; the measured table is locked in its own test ---

    def run_main(
        self, argv: list[str], vm: FreshVm, ffmpeg: str | None = "/usr/bin/ffmpeg", real_inference: bool = False
    ) -> tuple[int, str]:
        """`ffmpeg=None` models a VM image without it, so the venv step's guard has to install it.

        `real_inference=True` leaves `subprocess` alone, so upstream's entry point runs as a real child.
        """
        stdout, stderr = io.StringIO(), io.StringIO()
        uv = types.ModuleType("uv")
        uv.find_uv_bin = lambda: str(self.root / "kernel" / "uv")
        with (
            mock.patch.dict(sys.modules, {"torch": CUDA_TORCH, "uv": uv}),
            mock.patch.object(worker, "BOOTSTRAP_ROOT", self.bootstrap),
            mock.patch.object(worker, "WEIGHTS", PINNED),
            mock.patch("subprocess.run", new=subprocess.run if real_inference else vm.run),
            mock.patch("subprocess.Popen", new=subprocess.Popen if real_inference else vm.popen),
            mock.patch("urllib.request.urlopen", side_effect=vm.urlopen),
            mock.patch("shutil.which", return_value=ffmpeg),
            contextlib.redirect_stdout(stdout),
            contextlib.redirect_stderr(stderr),
        ):
            code = worker.main(argv)
        self.stderr.write(stderr.getvalue())
        return code, stdout.getvalue()

    def inputs(self) -> tuple[str, str, str]:
        portrait, audio = self.root / "host.png", self.root / "hook.wav"
        portrait.write_bytes(b"png")
        audio.write_bytes(b"wav")
        return str(portrait), str(audio), str(self.root / "kk-video" / "presenter.mp4")

    def prepare_weights_only(self, repo: Path) -> None:
        for weight, payload in zip(PINNED, PAYLOADS):
            path = repo / weight.relative_path
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(payload)

    def prepare(self, repo: Path) -> None:
        (repo / "scripts").mkdir(parents=True, exist_ok=True)
        (repo / "scripts" / "inference.py").write_text("# prepared\n", encoding="utf-8")
        self.prepare_weights_only(repo)

    def part_files(self) -> list[Path]:
        return sorted(self.root.rglob("*.part"))

    # --- AC1: a fresh VM ---

    def test_a_fresh_vm_bootstraps_clone_venv_pip_mim_weights_then_inferences_with_the_venv_python(self) -> None:
        portrait, audio, out = self.inputs()
        argv = ["--portrait", portrait, "--audio", audio, "--out", out]
        kernel_uv = str(self.root / "kernel" / "uv")
        for ffmpeg in ("/usr/bin/ffmpeg", None):
            with self.subTest(ffmpeg_on_image=ffmpeg):
                self.bootstrap = self.root / ("image-with-ffmpeg" if ffmpeg else "image-without-ffmpeg")
                repo, python = self.bootstrap / "repo", self.bootstrap / "venv" / "bin" / "python"
                vm = FreshVm(self.root)
                code, stdout = self.run_main(argv, vm, ffmpeg=ffmpeg)
                self.assertEqual(code, 0)
                self.assertEqual(result_of(stdout)["outputs"], [out])
                self.assertIn("musetalk: inference: done in ", self.stderr.getvalue())

                order = [
                    vm.first(token)
                    for token in (
                        f"git clone {worker.MUSETALK_REPO_URL}",
                        f"git -C {repo} checkout --detach {worker.MUSETALK_COMMIT}",
                        "pip install uv",
                        f"venv --python 3.10 {self.bootstrap / 'venv'}",
                        f"-r {repo / 'requirements.txt'}",
                        "mmcv==2.0.1",
                        f"GET {PINNED[0].url}",
                        "scripts.inference",
                    )
                ]
                self.assertEqual(order, sorted(order), f"steps out of order: {vm.events}")

                # venv: upstream's inference shells out to ffmpeg; an image without it gets it before anything else.
                apt = [" ".join(call.cmd) for call in vm.calls if call.cmd[0] == "apt-get"]
                if ffmpeg is None:
                    self.assertEqual(apt, ["apt-get update", "apt-get install -y ffmpeg"])
                    self.assertLess(vm.first("apt-get install -y ffmpeg"), vm.first("pip install uv"))
                else:
                    self.assertEqual(apt, [], "the guard is a no-op on an image that ships ffmpeg")

                # pip: upstream's requirements plus the worker's pins, torch from the cu118 wheel pages.
                (pip,) = vm.commands("requirements.txt")
                self.assertEqual(pip.cmd[:5], [kernel_uv, "pip", "install", "--python", str(python)])
                self.assertIn("gdown", pip.cmd, "the Drive file needs gdown inside the venv")
                for project in ("torch", "torchvision", "torchaudio"):
                    self.assertIn(f"--find-links {worker.PYTORCH_WHEEL_INDEX}/{project}/", " ".join(pip.cmd))
                # mim: mmcv from the openmmlab wheel index, never compiled; uv reads the chumpy build fix from the root.
                (mim,) = vm.commands("mmcv==2.0.1")
                tail = mim.cmd[mim.cmd.index("--only-binary") + 1 :]
                self.assertEqual(tail, ["mmcv", "--find-links", worker.MMCV_WHEEL_INDEX])
                self.assertEqual(mim.cwd, self.bootstrap)
                uv_toml = (self.bootstrap / "uv.toml").read_text(encoding="utf-8")
                self.assertEqual(uv_toml, '[extra-build-dependencies]\nchumpy = ["pip"]\n')

                # weights: each pin lands at its path under the checkout, verified; Drive uses the venv's gdown.
                (gdown,) = [call for call in vm.calls if "gdown" in call.cmd[1:3]]
                self.assertEqual((gdown.cmd[0], gdown.cmd[-1]), (str(python), f"{repo / PINNED[1].relative_path}.part"))
                self.assertEqual(vm.downloads, [PINNED[0].url], "only the hub file goes through urllib")
                for weight, payload in zip(PINNED, PAYLOADS):
                    self.assertEqual((repo / weight.relative_path).read_bytes(), payload)
                self.assertEqual(self.part_files(), [])

                # inference: upstream's entry point, run by the venv's python from the checkout.
                (inference,) = vm.commands("scripts.inference")
                self.assertEqual((inference.cmd[0], inference.cwd), (str(python), repo))
                self.assertIn("--use_float16", inference.cmd)
                self.assertFalse(vm.commands("download_weights.sh"), "upstream's shell script is never run")

    # --- AC2: a prepared checkout ---

    def test_a_prepared_checkout_inferences_without_cloning_building_or_downloading(self) -> None:
        portrait, audio, out = self.inputs()
        base = ["--portrait", portrait, "--audio", audio, "--out", out]
        venv_python = self.bootstrap / "venv" / "bin" / "python"
        cases = {
            "--repo": (
                base + ["--repo", str(self.root / "prepared")],
                {},
                self.root / "prepared",
                Path(sys.executable),
            ),
            "KK_MUSETALK_REPO": (
                base,
                {"KK_MUSETALK_REPO": str(self.root / "prepared")},
                self.root / "prepared",
                Path(sys.executable),
            ),
            "earlier bootstrap on this VM": (base, {}, self.bootstrap / "repo", venv_python),
        }
        for given_by, (argv, env, repo, python) in cases.items():
            with self.subTest(given_by=given_by):
                vm = FreshVm(self.root)
                self.prepare(repo)
                venv_python.parent.mkdir(parents=True, exist_ok=True)
                venv_python.write_bytes(b"python")
                with mock.patch.dict(os.environ, env):
                    code, stdout = self.run_main(argv, vm, ffmpeg=None)
                self.assertEqual(code, 0)
                self.assertEqual(result_of(stdout)["outputs"], [out])
                self.assertEqual([call.cmd[1:3] for call in vm.calls], [["-m", "scripts.inference"]], vm.events)
                self.assertEqual((vm.calls[0].cmd[0], vm.calls[0].cwd), (str(python), repo))
                self.assertEqual(vm.downloads, [])

    def test_prepared_means_every_weight_present_with_its_pinned_sha256(self) -> None:
        prepared = self.root / "prepared"
        self.prepare(prepared)
        second = prepared / PINNED[1].relative_path
        with mock.patch.object(worker, "WEIGHTS", PINNED):
            self.assertTrue(worker.is_prepared(prepared))
            second.unlink()
            self.assertFalse(worker.is_prepared(prepared), "one missing weight is not prepared")
            second.write_bytes(b"truncated")
            self.assertFalse(worker.is_prepared(prepared), "a corrupted weight is not prepared")
            second.write_bytes(DRIVE_PAYLOAD)
            (prepared / "scripts" / "inference.py").unlink()
            self.assertFalse(worker.is_prepared(prepared), "weights without upstream's entry point")
            self.assertFalse(worker.is_prepared(self.root / "other"), "no checkout at all")
            self.prepare(self.root / "other")
            self.assertTrue(worker.is_prepared(self.root / "other"))

    def test_a_weight_with_the_pinned_sha256_on_disk_is_not_downloaded_again(self) -> None:
        dest = self.root / PINNED[0].relative_path
        vm = FreshVm(self.root)
        with mock.patch("urllib.request.urlopen", side_effect=vm.urlopen):
            worker.fetch_weight(PINNED[0], dest, self.root / "python")
            worker.fetch_weight(PINNED[0], dest, self.root / "python")  # same VM, rerun: nothing moves
            self.assertEqual(vm.downloads, [PINNED[0].url])
            dest.write_bytes(b"corrupted on disk")
            worker.fetch_weight(PINNED[0], dest, self.root / "python")  # a mismatch is re-fetched, not trusted
        self.assertEqual(vm.downloads, [PINNED[0].url] * 2)
        self.assertEqual(dest.read_bytes(), HUB_PAYLOAD)
        self.assertFalse(dest.with_name(dest.name + ".part").exists())

    # --- AC3: failures ---

    def test_a_failed_bootstrap_step_exits_one_naming_the_step(self) -> None:
        portrait, audio, out = self.inputs()
        failures = {
            "clone": (lambda argv: argv[:2] == ["git", "clone"], "/usr/bin/ffmpeg"),
            "venv": (lambda argv: argv[:2] == ["apt-get", "install"], None),
            "pip": (lambda argv: "requirements.txt" in " ".join(argv), "/usr/bin/ffmpeg"),
            "mim": (lambda argv: "mmcv==2.0.1" in argv, "/usr/bin/ffmpeg"),
        }
        for step, (failing, ffmpeg) in failures.items():
            with self.subTest(step=step):
                vm = FreshVm(self.root)
                vm.failing = failing
                code, stdout = self.run_main(
                    ["--portrait", portrait, "--audio", audio, "--out", out], vm, ffmpeg=ffmpeg
                )
                self.assertEqual(code, 1)
                self.assertIn(f"musetalk: bootstrap failed: {step}: ", self.stderr.getvalue())
                self.assertNotIn(worker.RESULT_MARKER, stdout)
                self.assertEqual(vm.downloads, [], "a broken environment never downloads weights")
                self.assertEqual(vm.commands("scripts.inference"), [], "no inference without the environment")

    def test_a_sha256_mismatch_exits_one_and_leaves_no_partial_file(self) -> None:
        portrait, audio, out = self.inputs()
        vm = FreshVm(self.root)
        vm.bodies[PINNED[0].url] = b"tampered payload"
        code, stdout = self.run_main(["--portrait", portrait, "--audio", audio, "--out", out], vm, ffmpeg=None)
        self.assertEqual(code, 1)
        self.assertIn(
            f"musetalk: bootstrap failed: weights: {PINNED[0].relative_path}: sha256 mismatch",
            self.stderr.getvalue(),
        )
        self.assertNotIn(worker.RESULT_MARKER, stdout)
        self.assertEqual(self.part_files(), [])
        self.assertFalse((self.bootstrap / "repo" / PINNED[0].relative_path).exists())
        self.assertEqual(vm.commands("scripts.inference"), [], "no inference on unverified weights")

    # --- AC4 round 3: upstream's own output reaches the worker log, so a failure is never blind ---

    def test_a_failed_inference_exits_one_after_forwarding_its_output_and_a_bounded_tail(self) -> None:
        portrait, audio, out = self.inputs()
        repo = self.root / "prepared"
        self.prepare(repo)
        # A stand-in for upstream's entry point, run as a real child: one line per stream, then 100 frames, exit 3.
        (repo / "scripts" / "inference.py").write_text(
            "import sys\n"
            "print('fake inference stdout: loading unet')\n"
            "print('fake inference stderr: no face found', file=sys.stderr)\n"
            "for frame in range(100):\n"
            "    print(f'fake inference frame {frame}')\n"
            "sys.exit(3)\n",
            encoding="utf-8",
        )
        argv = ["--portrait", portrait, "--audio", audio, "--out", out, "--repo", str(repo)]
        code, stdout = self.run_main(argv, FreshVm(self.root), real_inference=True)
        self.assertEqual(code, 1)
        self.assertNotIn(worker.RESULT_MARKER, stdout)
        self.assertFalse(Path(out).exists(), "no presenter from a failed inference")

        stderr = self.stderr.getvalue()
        failure = stderr.index("musetalk: inference failed: exit 3\n")
        # Forwarded as it arrived, both streams in program order: these two lines are older than the tail keeps.
        first = stderr.index("fake inference stdout: loading unet\n")
        second = stderr.index("fake inference stderr: no face found\n")
        self.assertLess(first, second)
        self.assertLess(second, failure)
        # Then the failure block: the bounded tail, ending at the child's last line.
        tail = stderr[failure:].splitlines()[1:]
        self.assertEqual(tail, [f"fake inference frame {frame}" for frame in range(20, 100)])

    def test_the_inference_child_does_not_inherit_the_notebook_kernels_matplotlib_backend(self) -> None:
        portrait, audio, out = self.inputs()
        repo = self.root / "prepared"
        self.prepare(repo)
        # Session 2 (2026-12-05): the Colab kernel exports its own inline backend for Python 3.13; the venv child
        # inherited it and matplotlib refused it at import, before any frame.
        (repo / "scripts" / "inference.py").write_text(
            "import os, sys\n"
            "print(f'fake inference backend: {os.environ.get(\"MPLBACKEND\")}', file=sys.stderr)\n"
            "sys.exit(3)\n",
            encoding="utf-8",
        )
        argv = ["--portrait", portrait, "--audio", audio, "--out", out, "--repo", str(repo)]
        kernel_env = {"MPLBACKEND": "module://matplotlib_inline.backend_inline"}
        with mock.patch.dict(os.environ, kernel_env):
            code, _ = self.run_main(argv, FreshVm(self.root), real_inference=True)
        self.assertEqual(code, 1)
        self.assertIn("fake inference backend: Agg\n", self.stderr.getvalue())

    # --- R1: the measured pins ---

    def test_weights_pin_every_file_to_a_measured_sha256_at_an_immutable_revision(self) -> None:
        measured = {
            "models/musetalkV15/unet.pth": "7ebf6c98c181e20838e4c0054e96e944ac60d5d692cc01db42839fe11b787007",
            "models/musetalkV15/musetalk.json": "5b6923aee04d71692e0e9846c471e0a4ea07a4f686d39545e472bd4ba17e1b47",
            "models/sd-vae/config.json": "92d3dfb746fca211a2c9e019e285f8597412211728dce3c5bcf4eda0f2d62e7e",
            "models/sd-vae/diffusion_pytorch_model.bin": "1b4889b6b1d4ce7ae320a02dedaeff1780ad77d415ea0d744b476155c6377ddc",
            "models/whisper/config.json": "ffdccec4f3211f4c63310f2b7098f309fe70f3952cedc5e4d11e43f5b2379b98",
            "models/whisper/pytorch_model.bin": "9607f98a2b22d9e229ae43c52ecea79dcede9e0c5cfae67e8da6eda86d8aac1d",
            "models/whisper/preprocessor_config.json": "9b5cd03a36fbb8a627c64d98a5b5b126ead95a77720723944487311f0110b666",
            "models/dwpose/dw-ll_ucoco_384.pth": "0d9408b13cd863c4e95a149dd31232f88f2a12aa6cf8964ed74d7d97748c7a07",
            "models/face-parse-bisent/79999_iter.pth": "468e13ca13a9b43cc0881a9f99083a430e9c0a38abd935431d1c28ee94b26567",
            "models/face-parse-bisent/resnet18-5c106cde.pth": "5c106cde386e87d4033832f2996f5493238eda96ccf559d1d62760c4de0613f8",
            "musetalk/utils/face_detection/detection/sfd/s3fd.pth": "619a31681264d3f7f7fc7a16a42cbbe8b23f31a256f75a366e5a1bcd59b33543",
        }
        revisions = {
            "TMElyralab/MuseTalk": "c9ac4cdcedcae22c186fbbf67261961e246c4760",
            "stabilityai/sd-vae-ft-mse": "31f26fdeee1355a5c34592e401dd41e45d25a493",
            "openai/whisper-tiny": "169d4a4341b33bc18d8881c4b69c2e104e1cc0af",
            "yzd-v/DWPose": "1a7144101628d69ee7a3768d1ee3a094070dc388",
        }
        self.assertEqual({weight.relative_path: weight.sha256 for weight in worker.WEIGHTS}, measured)
        for weight in worker.WEIGHTS:
            with self.subTest(path=weight.relative_path):
                if "huggingface.co" in weight.url:
                    match = re.fullmatch(r"https://huggingface\.co/([^/]+/[^/]+)/resolve/([0-9a-f]{40})/(.+)", weight.url)
                    self.assertIsNotNone(match, "hub files resolve at a commit, never at a moving branch")
                    self.assertEqual(match[2], revisions[match[1]])
                    self.assertTrue(match[3].endswith(Path(weight.relative_path).name))
        non_hub = {weight.relative_path: weight.url for weight in worker.WEIGHTS if "huggingface.co" not in weight.url}
        self.assertEqual(
            non_hub,
            {
                "models/face-parse-bisent/79999_iter.pth": "https://drive.google.com/uc?id=154JgKpzCPW82qINcVieuPH3fZ2e0P812",
                "models/face-parse-bisent/resnet18-5c106cde.pth": "https://download.pytorch.org/models/resnet18-5c106cde.pth",
                "musetalk/utils/face_detection/detection/sfd/s3fd.pth": "https://www.adrianbulat.com/downloads/python-fan/s3fd-619a316812.pth",
            },
        )
        self.assertEqual(worker.MUSETALK_COMMIT, "c7513c27150a86d8c11222a5058940269fd06196")
        self.assertEqual(worker.BOOTSTRAP_ROOT, Path("/content/kk-musetalk"))
        self.assertEqual(
            worker.PIP_PINS,
            ("torch==2.0.1+cu118", "torchvision==0.15.2+cu118", "torchaudio==2.0.2+cu118", "gdown"),
        )
        self.assertEqual(worker.PYTORCH_WHEEL_INDEX, "https://download.pytorch.org/whl/cu118")
        self.assertEqual(worker.MIM_PINS, ("mmengine", "mmcv==2.0.1", "mmdet==3.1.0", "mmpose==1.1.0"))
        self.assertEqual(worker.MMCV_WHEEL_INDEX, "https://download.openmmlab.com/mmcv/dist/cu118/torch2.0.0/index.html")


if __name__ == "__main__":
    unittest.main()
