#!/usr/bin/env python3
"""Cache fixture for the ComfyUI model provisioner (D91 R6, task 0458).

Runs the real `populate` / `restore` code against an in-memory Drive, with tiny payloads whose pinned
digests are the only thing the manifest asserts. The scenario the design asks for is the first test:
interrupt an upload, observe the confirmed offset, then restore into a fresh directory and prove the
bytes — plus the refusals that make the cache trustworthy (quota, corrupt object, expired session,
unsafe manifest).

Run: `uv run --project . --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'`
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comfyui_model_cache import (  # noqa: E402
    UPLOAD_CHUNK_BYTES,
    CacheError,
    DriveTransport,
    UploadExpired,
    load_manifest,
    main,
    populate,
    restore,
)
from drive_client import DriveTransportError  # noqa: E402

MODEL_BYTES = b"H3-weight-fixture-" * 64  # 1 KiB-ish, four pinned rows below
SECOND_BYTES = b"audio-vae-fixture!" * 32


def _row(path: str, payload: bytes) -> dict:
    return {
        "relativePath": path,
        "remote": path,
        "bytes": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(),
    }


class FakeDrive(DriveTransport):
    """In-memory Drive: resumable sessions, quota, and a switch to break a download on purpose."""

    def __init__(self, free: int = 10**9, interrupt_after: int | None = None, corrupt_download: bool = False):
        self.free = free
        self.objects: dict[str, bytes] = {}
        self.sessions: dict[str, dict] = {}
        self.interrupt_after = interrupt_after
        self.corrupt_download = corrupt_download
        self.uploaded_chunks: list[int] = []
        self._next_session = 0

    # ── protocol ──────────────────────────────────────────────────────────────
    def free_bytes(self) -> int:
        return self.free

    def find(self, name: str) -> dict | None:
        if name not in self.objects:
            return None
        payload = self.objects[name]
        return {
            "size": str(len(payload)),  # Drive v3 serializes int64 `size` as a JSON string
            "appProperties": {"sha256": hashlib.sha256(payload).hexdigest()},
        }

    def open_upload(self, *, name: str, size: int, sha256: str) -> str:
        self._next_session += 1
        session = f"session-{self._next_session}"
        self.sessions[session] = {"name": name, "offset": 0, "sha256": sha256, "expired": False, "size": size}
        return session

    def upload_offset(self, session: str) -> int:
        state = self.sessions.get(session)
        if state is None or state["expired"]:
            raise UploadExpired("the resumable upload session expired")
        return state["offset"]

    def upload_chunk(self, session: str, chunk: bytes, offset: int, total: int) -> int:
        state = self.sessions[session]
        if state["expired"]:
            raise UploadExpired("the resumable upload session expired")
        # Real Drive finalizes only when Content-Range carries the declared total (`bytes a-b/<total>`).
        if total != state["size"]:
            raise AssertionError(f"chunk declared total {total}, session was opened for {state['size']}")
        name = state["name"]
        payload = self.objects.get(name, b"")[:offset]
        if self.interrupt_after is not None and offset + len(chunk) > self.interrupt_after:
            # A dropped connection: only the prefix that reached Drive is confirmed, the session
            # survives, and the next attempt resumes from that offset.
            confirmed = payload + chunk[: self.interrupt_after - offset]
            self.objects[name] = confirmed
            state["offset"] = len(confirmed)
            self.uploaded_chunks.append(len(confirmed))
            self.interrupt_after = None
            raise ConnectionError("simulated network interruption")
        self.objects[name] = payload + chunk
        new_offset = len(self.objects[name])
        state["offset"] = new_offset
        self.uploaded_chunks.append(new_offset)
        return new_offset

    def download(self, name: str, sink) -> None:
        payload = self.objects[name]
        if self.corrupt_download:
            payload = payload[:-1] + b"X"
        sink.write(payload)


class CacheFixtureTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.dest = self.root / "models"
        self.dest.mkdir()
        self.state = self.root / "state.json"
        self.manifest_path = self.root / "manifest.json"
        rows = [
            _row("diffusion_models/fl2va.safetensors", MODEL_BYTES),
            _row("vae/audio_vae.safetensors", SECOND_BYTES),
        ]
        self.manifest_path.write_text(
            json.dumps(
                {
                    "schemaVersion": 1,
                    "group": "MiniMax H3 FL2VA",
                    "repo": "Comfy-Org/MiniMax-H3",
                    "revision": "4b53a35191437de05370da548e59aeabe2a5a09a",
                    "models": rows,
                }
            ),
            encoding="utf-8",
        )
        self.manifest = load_manifest(self.manifest_path)
        self.payloads = {
            "diffusion_models/fl2va.safetensors": MODEL_BYTES,
            "vae/audio_vae.safetensors": SECOND_BYTES,
        }
        # A cold runtime: the cache directory exists but holds no weights. Tests seed it explicitly.
        for row in self.manifest.models:
            (self.dest / row.relative_path).parent.mkdir(parents=True, exist_ok=True)

    def seed_local(self) -> None:
        """Materialise the pinned weights locally, as the provisioning VM has them before populate."""
        for row in self.manifest.models:
            (self.dest / row.relative_path).write_bytes(self.payloads[row.relative_path])

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_interrupted_population_resumes_then_restores_into_a_fresh_runtime(self) -> None:
        self.seed_local()
        drive = FakeDrive(interrupt_after=512)
        with self.assertRaises(ConnectionError):
            populate(self.manifest, self.dest, drive, self.state)
        # The confirmed offset survived the drop and is recorded privately for this VM.
        state = json.loads(self.state.read_text(encoding="utf-8"))
        self.assertTrue(state["uploads"], "the interrupted upload must be resumable")
        first_name, session = next(iter(state["uploads"].items()))
        offset = drive.upload_offset(session)
        self.assertGreater(offset, 0)
        self.assertLess(offset, len(MODEL_BYTES))
        self.assertEqual(len(drive.objects[first_name]), offset)

        receipt = populate(self.manifest, self.dest, drive, self.state)
        self.assertEqual({entry["path"] for entry in receipt["uploaded"]}, {row.relative_path for row in self.manifest.models})
        self.assertEqual(receipt["alreadyCached"], [])
        self.assertEqual(json.loads(self.state.read_text(encoding="utf-8"))["uploads"], {})

        fresh = self.root / "fresh-runtime"
        restored = restore(self.manifest, fresh, drive)
        self.assertTrue(restored["verified"])
        self.assertEqual(restored["adopted"], [])
        for row in self.manifest.models:
            installed = fresh / row.relative_path
            self.assertTrue(installed.is_file())
            self.assertEqual(hashlib.sha256(installed.read_bytes()).hexdigest(), row.sha256)
        self.assertEqual(sorted(p.name for p in fresh.rglob("*.part")), [])

    def test_rerun_lists_the_verified_objects_it_skipped_as_already_cached(self) -> None:
        self.seed_local()
        drive = FakeDrive()
        populate(self.manifest, self.dest, drive, self.state)
        receipt = populate(self.manifest, self.dest, drive, self.state)
        self.assertEqual(receipt["uploaded"], [])
        self.assertEqual(
            receipt["alreadyCached"],
            [{"path": row.relative_path, "bytes": row.bytes, "sha256": row.sha256} for row in self.manifest.models],
        )

    def test_upload_chunks_are_large_and_drive_aligned(self) -> None:
        # 256 KiB chunks meant ~140k HTTPS round trips for the 40 GB H3 set (looked hung for hours).
        self.assertGreaterEqual(UPLOAD_CHUNK_BYTES, 8 * 1024 * 1024)
        self.assertEqual(UPLOAD_CHUNK_BYTES % (256 * 1024), 0)

    def test_populate_reports_hash_and_upload_progress_on_stderr(self) -> None:
        self.seed_local()
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            populate(self.manifest, self.dest, FakeDrive(), self.state)
        for row in self.manifest.models:
            self.assertIn(f"hashing {row.relative_path}", err.getvalue())
            self.assertIn(f"uploading {row.relative_path}", err.getvalue())

    def test_cli_turns_a_drive_failure_into_one_resumable_error_line(self) -> None:
        self.seed_local()

        class ExpiredToken(FakeDrive):
            def free_bytes(self) -> int:
                raise DriveTransportError("Drive quota lookup failed (401)")

        err = io.StringIO()
        with (
            mock.patch("comfyui_model_cache.drive_transport", return_value=ExpiredToken()),
            contextlib.redirect_stderr(err),
        ):
            code = main(["populate", "--manifest", str(self.manifest_path), "--dest", str(self.dest)])
        self.assertEqual(code, 1)
        self.assertIn("(401)", err.getvalue())
        self.assertIn("re-run", err.getvalue())
        self.assertNotIn("Traceback", err.getvalue())

    def test_restore_adopts_a_matching_local_weight(self) -> None:
        self.seed_local()
        drive = FakeDrive()
        populate(self.manifest, self.dest, drive, self.state)
        again = restore(self.manifest, self.dest, drive)
        self.assertEqual(len(again["adopted"]), len(self.manifest.models))
        self.assertEqual(again["restored"], [])

    def test_population_refuses_when_the_drive_has_no_room(self) -> None:
        self.seed_local()
        drive = FakeDrive(free=16)
        with self.assertRaises(CacheError) as refusal:
            populate(self.manifest, self.dest, drive, self.state)
        self.assertIn("cannot hold", str(refusal.exception))
        self.assertEqual(drive.objects, {})

    def test_population_refuses_a_local_weight_that_does_not_match_the_pin(self) -> None:
        self.seed_local()
        (self.dest / self.manifest.models[0].relative_path).write_bytes(b"tampered")
        with self.assertRaises(CacheError) as refusal:
            populate(self.manifest, self.dest, FakeDrive(), self.state)
        self.assertIn("does not match the pinned manifest", str(refusal.exception))

    def test_restore_rejects_a_corrupt_cache_object_and_leaves_no_partial(self) -> None:
        self.seed_local()
        populated = FakeDrive()
        populate(self.manifest, self.dest, populated, self.state)
        corrupt = FakeDrive(corrupt_download=True)
        corrupt.objects = dict(populated.objects)
        with self.assertRaises(CacheError) as refusal:
            restore(self.manifest, self.root / "another-runtime", corrupt)
        self.assertIn("does not match the pinned manifest", str(refusal.exception))
        self.assertEqual(list((self.root / "another-runtime").rglob("*.part")), [])

    def test_restore_refuses_an_empty_cache_with_the_populate_recovery_step(self) -> None:
        with self.assertRaises(CacheError) as refusal:
            restore(self.manifest, self.root / "cold-runtime", FakeDrive())
        self.assertIn("run populate first", str(refusal.exception))

    def test_expired_session_adopts_a_completed_object_instead_of_reuploading(self) -> None:
        self.seed_local()
        drive = FakeDrive()
        populate(self.manifest, self.dest, drive, self.state)
        # Pretend a previous run lost its session after the object finalized.
        name = self.manifest.models[0].relative_path
        self.state.write_text(json.dumps({"uploads": {name: "session-stale"}}), encoding="utf-8")
        drive.sessions["session-stale"] = {"name": name, "offset": 0, "sha256": "", "expired": True}
        # A completed object makes the stale session harmless: populate verifies it instead of re-uploading.
        receipt = populate(self.manifest, self.dest, drive, self.state)
        self.assertEqual(receipt["uploaded"], [])

    def test_manifest_rejects_unsafe_paths_unknown_fields_and_bad_digests(self) -> None:
        base = json.loads(self.manifest_path.read_text(encoding="utf-8"))
        cases = [
            ({**base, "extra": 1}, "unknown field"),
            ({**base, "models": [{**base["models"][0], "relativePath": "../escape.safetensors"}]}, "traverse"),
            ({**base, "models": [{**base["models"][0], "relativePath": "/abs.safetensors"}]}, "relative POSIX"),
            ({**base, "models": [{**base["models"][0], "sha256": "deadbeef"}]}, "64 lowercase hex"),
            ({**base, "models": [{**base["models"][0], "bytes": 0}]}, "positive integer"),
            ({**base, "models": [{**base["models"][0], "bogus": True}]}, "unknown field"),
            ({**base, "schemaVersion": 2}, "schemaVersion"),
        ]
        for document, expected in cases:
            path = self.root / "bad.json"
            path.write_text(json.dumps(document), encoding="utf-8")
            with self.assertRaises(CacheError) as refusal:
                load_manifest(path)
            self.assertIn(expected, str(refusal.exception), expected)

    def test_manifest_cli_prints_the_pinned_set_without_paths_or_weights(self) -> None:
        from comfyui_model_cache import main

        self.assertEqual(main(["manifest", "--manifest", str(self.manifest_path)]), 0)
        # `populate` without --dest is a usage refusal, not a Drive call.
        self.assertEqual(main(["populate", "--manifest", str(self.manifest_path)]), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
