#!/usr/bin/env python3
"""Drive credential refresh (D91): the token file is a Google `authorized_user` credential that
`drive_client` keeps fresh itself, so a 40 GB populate or a daily run never needs an hourly re-mint.

Ways it can fail, each pinned below:
1. an expired access token is sent anyway (the 401 the operator hit) -> refresh before use;
2. a still-valid token is refreshed on every call -> no token-endpoint traffic while valid;
3. a long upload outlives the token it started with -> each request re-checks expiry;
4. the refreshed file loses the refresh_token, widens its mode, or is half-written -> atomic 0600 rewrite;
5. a revoked grant surfaces as a traceback or leaks the secret -> one actionable DriveTransportError;
6. a legacy access-token-only file stops working -> still accepted as-is;
7. a missing file gives no way forward -> the error names the login command.

Run: `uv run --project . --offline --no-dev python -m unittest discover -s python/tests -p 'test_*.py'`
"""

from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock
from urllib import error

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import drive_client  # noqa: E402
from drive_client import DriveCredential, DriveTransportError, HttpDriveTransport  # noqa: E402

SECRET = "client-secret-value"
REFRESH = "refresh-token-value"


class _Response(io.BytesIO):
    def __init__(self, payload: dict) -> None:
        super().__init__(json.dumps(payload).encode())
        self.headers: dict[str, str] = {}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class FakeGoogle:
    """Token endpoint + Drive `about`, recording which bearer each Drive call carried."""

    def __init__(self, *, revoked: bool = False) -> None:
        self.revoked = revoked
        self.refreshes = 0
        self.bearers: list[str] = []

    def __call__(self, req, timeout=None):  # noqa: ARG002 — urlopen signature
        if req.full_url == drive_client.TOKEN_URI:
            if self.revoked:
                raise error.HTTPError(req.full_url, 400, "Bad Request", {}, io.BytesIO(b'{"error":"invalid_grant"}'))
            self.refreshes += 1
            return _Response({"access_token": f"fresh-{self.refreshes}", "expires_in": 3599})
        self.bearers.append(req.get_header("Authorization"))
        return _Response({"storageQuota": {"limit": "100", "usage": "40"}})


class DriveCredentialTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "drive-token.json"

    def tearDown(self) -> None:
        self.dir.cleanup()

    def _write(self, **fields) -> None:
        self.path.write_text(json.dumps(fields), encoding="utf-8")
        os.chmod(self.path, 0o600)

    def _authorized_user(self, *, expiry: float) -> None:
        self._write(
            type="authorized_user",
            client_id="cid",
            client_secret=SECRET,
            refresh_token=REFRESH,
            access_token="stale",
            expiry=expiry,
        )

    def _transport(self, google: FakeGoogle) -> HttpDriveTransport:
        transport = HttpDriveTransport(DriveCredential(self.path))
        self.addCleanup(mock.patch.stopall)
        mock.patch.object(drive_client.request, "urlopen", google).start()
        return transport

    def test_expired_access_token_is_refreshed_before_the_drive_call(self) -> None:
        self._authorized_user(expiry=time.time() - 10)
        google = FakeGoogle()
        self._transport(google).free_bytes()
        self.assertEqual(google.refreshes, 1)
        self.assertEqual(google.bearers, ["Bearer fresh-1"])

    def test_valid_token_is_not_refreshed(self) -> None:
        self._authorized_user(expiry=time.time() + 3000)
        google = FakeGoogle()
        transport = self._transport(google)
        transport.free_bytes()
        transport.free_bytes()
        self.assertEqual(google.refreshes, 0)
        self.assertEqual(google.bearers, ["Bearer stale", "Bearer stale"])

    def test_a_long_run_refreshes_when_the_token_it_started_with_expires(self) -> None:
        self._authorized_user(expiry=time.time() + 3000)
        google = FakeGoogle()
        transport = self._transport(google)
        transport.free_bytes()
        with mock.patch.object(drive_client.time, "time", return_value=time.time() + 3600):
            transport.free_bytes()
        self.assertEqual(google.bearers, ["Bearer stale", "Bearer fresh-1"])

    def test_refresh_rewrites_the_file_atomically_keeping_the_grant_and_mode(self) -> None:
        self._authorized_user(expiry=time.time() - 10)
        self._transport(FakeGoogle()).free_bytes()
        saved = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(saved["access_token"], "fresh-1")
        self.assertEqual(saved["refresh_token"], REFRESH)
        self.assertEqual(saved["client_secret"], SECRET)
        self.assertGreater(saved["expiry"], time.time() + 3000)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(sorted(p.name for p in self.path.parent.iterdir()), ["drive-token.json"])

    def test_revoked_grant_is_one_actionable_error_without_secrets(self) -> None:
        self._authorized_user(expiry=time.time() - 10)
        with self.assertRaises(DriveTransportError) as caught:
            self._transport(FakeGoogle(revoked=True)).free_bytes()
        message = str(caught.exception)
        self.assertIn("h3:drive:login", message)
        for secret in (SECRET, REFRESH, "stale"):
            self.assertNotIn(secret, message)

    def test_legacy_access_token_only_file_is_still_accepted(self) -> None:
        self._write(access_token="legacy")
        google = FakeGoogle()
        self._transport(google).free_bytes()
        self.assertEqual((google.refreshes, google.bearers), (0, ["Bearer legacy"]))

    def test_missing_file_names_the_login_command(self) -> None:
        with self.assertRaises(DriveTransportError) as caught:
            DriveCredential(self.path).token()
        self.assertIn("h3:drive:login", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
