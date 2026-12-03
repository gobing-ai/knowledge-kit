#!/usr/bin/env python3
"""Minimal Google Drive v3 transport for the ComfyUI model cache (D91 R6, task 0458).

Scope: `drive.file` only — the app can see the objects it created and nothing else. Credentials come
from the runtime's approved secret file (`KK_DRIVE_TOKEN_FILE`, default `~/.config/kk/drive-token.json`):
a Google `authorized_user` credential (client id/secret + refresh token + access token + expiry) minted
once by `python drive_client.py login` (`bun run h3:drive:login`). The access token lasts ~1 h, so
`DriveCredential` refreshes it before expiry and rewrites the file; a legacy file holding only an
access token still works until that token expires. No value from it is ever printed, logged or
written into a receipt.

The whole Drive surface the provisioner needs is five calls here; `comfyui_model_cache.py` depends on
its `DriveTransport` protocol, not on this module, so a fixture can substitute a fake in one object.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from urllib import error, parse, request

API = "https://www.googleapis.com/drive/v3"
UPLOAD_API = "https://www.googleapis.com/upload/drive/v3"
TOKEN_URI = "https://oauth2.googleapis.com/token"
DEFAULT_SCOPE = "https://www.googleapis.com/auth/drive.file"
TOKEN_ENV = "KK_DRIVE_TOKEN_FILE"
LOGIN_HINT = "run `bun run h3:drive:login` (plugins/generations/video-gen/setup.md §3)"
REFRESH_MARGIN_S = 300  # refresh this early so a request never carries a token that expires in flight


class DriveTransportError(RuntimeError):
    """A Drive call failed; the message names the operation, never the credential."""


def token_path() -> Path:
    configured = os.environ.get(TOKEN_ENV)
    return Path(configured) if configured else Path.home() / ".config" / "kk" / "drive-token.json"


def _write_secret(path: Path, payload: dict) -> None:
    """Atomic 0600 write: a crash mid-write must not destroy the refresh grant."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as handle:
        json.dump(payload, handle)
    os.replace(tmp, path)


class DriveCredential:
    """The approved secret file, refreshed in place when its access token nears expiry."""

    def __init__(self, path: Path | None = None) -> None:
        self._path = path or token_path()
        self._raw: dict | None = None

    def _load(self) -> dict:
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
        except FileNotFoundError as failure:
            raise DriveTransportError(f"no Drive credential at {self._path} — {LOGIN_HINT}") from failure
        except json.JSONDecodeError as failure:
            raise DriveTransportError(f"Drive credential at {self._path} is not valid JSON — {LOGIN_HINT}") from failure
        if not isinstance(raw, dict):
            raise DriveTransportError(f"Drive credential at {self._path} is not a JSON object — {LOGIN_HINT}")
        return raw

    def _refreshable(self, raw: dict) -> bool:
        return all(isinstance(raw.get(k), str) and raw[k] for k in ("client_id", "client_secret", "refresh_token"))

    def token(self) -> str:
        raw = self._raw if self._raw is not None else self._load()
        expiry = raw.get("expiry")
        expired = not isinstance(expiry, (int, float)) or expiry - REFRESH_MARGIN_S <= time.time()
        if expired and self._refreshable(raw):
            raw = self._refresh(raw)
        self._raw = raw
        token = raw.get("access_token")
        if not isinstance(token, str) or token == "":
            raise DriveTransportError(f"Drive credential at {self._path} carries no access_token — {LOGIN_HINT}")
        return token

    def _refresh(self, raw: dict) -> dict:
        body = parse.urlencode(
            {
                "client_id": raw["client_id"],
                "client_secret": raw["client_secret"],
                "refresh_token": raw["refresh_token"],
                "grant_type": "refresh_token",
            }
        ).encode()
        req = request.Request(TOKEN_URI, data=body, method="POST")
        try:
            with request.urlopen(req, timeout=30) as response:  # noqa: S310 — fixed googleapis origin
                granted = json.loads(response.read())
        except error.HTTPError as failure:
            # Google's body carries only an error code (e.g. invalid_grant), never the credential.
            code = json.loads(failure.read() or b"{}").get("error", "unknown")
            raise DriveTransportError(f"Drive token refresh refused ({failure.code} {code}) — {LOGIN_HINT}") from failure
        except error.URLError as failure:
            raise DriveTransportError(f"Drive token refresh unreachable: {failure.reason}") from failure
        refreshed = {**raw, "access_token": granted["access_token"], "expiry": time.time() + granted["expires_in"]}
        _write_secret(self._path, refreshed)
        return refreshed


class HttpDriveTransport:
    """`DriveTransport` over the Drive v3 REST API, stdlib only."""

    def __init__(self, credential: DriveCredential, folder_id: str = "") -> None:
        self._credential = credential
        self._folder_id = folder_id

    def _headers(self) -> dict[str, str]:
        # Asked per request, so a multi-hour upload picks up each refreshed token between chunks.
        return {"Authorization": f"Bearer {self._credential.token()}"}

    def _call(self, method: str, url: str, body: bytes | None = None, headers: dict[str, str] | None = None) -> bytes:
        merged = self._headers()
        if headers:
            merged.update(headers)
        req = request.Request(url, data=body, method=method, headers=merged)
        try:
            with request.urlopen(req, timeout=120) as response:  # noqa: S310 — fixed googleapis origin
                return response.read()
        except error.HTTPError as failure:
            if failure.code == 401:  # an expired legacy token or a revoked grant: the fix is the same
                raise DriveTransportError(f"Drive {method} {url.split('?')[0]} rejected the credential (401) — {LOGIN_HINT}") from failure
            detail = failure.read().decode("utf-8", "replace")[:300]
            raise DriveTransportError(f"Drive {method} {url.split('?')[0]} failed ({failure.code}): {detail}") from failure
        except error.URLError as failure:
            raise DriveTransportError(f"Drive {method} unreachable: {failure.reason}") from failure

    def free_bytes(self) -> int:
        about = json.loads(self._call("GET", f"{API}/about?fields=storageQuota"))
        quota = about.get("storageQuota", {})
        limit = int(quota.get("limit", "0"))
        usage = int(quota.get("usage", "0"))
        return max(limit - usage, 0)

    def find(self, name: str) -> dict | None:
        query = f"name='{name.replace(chr(39), chr(92) + chr(39))}' and trashed=false"
        if self._folder_id:
            query += f" and '{self._folder_id}' in parents"
        url = f"{API}/files?q={request.quote(query)}&fields=files(id,name,size,appProperties)&pageSize=1"
        payload = json.loads(self._call("GET", url))
        files = payload.get("files") or []
        return files[0] if files else None

    def open_upload(self, *, name: str, size: int, sha256: str) -> str:
        metadata = {"name": name, "appProperties": {"sha256": sha256}}
        if self._folder_id:
            metadata["parents"] = [self._folder_id]
        body = json.dumps(metadata).encode("utf-8")
        req = request.Request(
            f"{UPLOAD_API}/files?uploadType=resumable&fields=id",
            data=body,
            method="POST",
            headers={
                **self._headers(),
                "Content-Type": "application/json; charset=UTF-8",
                "X-Upload-Content-Length": str(size),
                # The session id is the Location header; it is capability, so it never leaves this object.
            },
        )
        try:
            with request.urlopen(req, timeout=120) as response:  # noqa: S310 — fixed googleapis origin
                session = response.headers.get("Location", "")
        except error.HTTPError as failure:
            detail = failure.read().decode("utf-8", "replace")[:300]
            raise DriveTransportError(f"Drive resumable upload could not start ({failure.code}): {detail}") from failure
        if session == "":
            raise DriveTransportError("Drive resumable upload returned no session")
        return session

    def upload_offset(self, session: str) -> int:
        req = request.Request(
            session,
            method="PUT",
            headers={**self._headers(), "Content-Range": "bytes */*", "Content-Length": "0"},
        )
        try:
            with request.urlopen(req, timeout=120):  # noqa: S310 — session URL from Google
                return 0
        except error.HTTPError as failure:
            if failure.code == 308:
                rng = failure.headers.get("Range", "")
                return int(rng.split("-")[-1]) + 1 if rng else 0
            if failure.code in (404, 410):
                from comfyui_model_cache import UploadExpired

                raise UploadExpired("the resumable upload session expired") from failure
            raise DriveTransportError(f"Drive upload status failed ({failure.code})") from failure
        except error.URLError as failure:
            raise DriveTransportError(f"Drive unreachable: {failure.reason}") from failure

    def upload_chunk(self, session: str, chunk: bytes, offset: int, total: int) -> int:
        end = offset + len(chunk) - 1
        req = request.Request(
            session,
            data=chunk,
            method="PUT",
            headers={
                **self._headers(),
                # Drive finalizes the object only once a chunk's range reaches the declared total.
                "Content-Range": f"bytes {offset}-{end}/{total}",
                "Content-Length": str(len(chunk)),
            },
        )
        try:
            with request.urlopen(req, timeout=600):  # noqa: S310 — session URL from Google
                return offset + len(chunk)
        except error.HTTPError as failure:
            if failure.code == 308:
                rng = failure.headers.get("Range", "")
                return int(rng.split("-")[-1]) + 1 if rng else offset
            if failure.code in (404, 410):
                from comfyui_model_cache import UploadExpired

                raise UploadExpired("the resumable upload session expired") from failure
            raise DriveTransportError(f"Drive upload chunk failed ({failure.code})") from failure
        except error.URLError as failure:
            raise DriveTransportError(f"Drive unreachable: {failure.reason}") from failure

    def download(self, name: str, sink) -> None:
        file_id = name
        query = f"name='{name.replace(chr(39), chr(92) + chr(39))}' and trashed=false"
        found = json.loads(self._call("GET", f"{API}/files?q={request.quote(query)}&fields=files(id)&pageSize=1"))
        files = found.get("files") or []
        if not files:
            raise DriveTransportError(f"Drive cache object {name} is missing")
        file_id = files[0]["id"]
        req = request.Request(f"{API}/files/{file_id}?alt=media", method="GET", headers=self._headers())
        try:
            with request.urlopen(req, timeout=600) as response:  # noqa: S310 — fixed googleapis origin
                for block in iter(lambda: response.read(8 * 1024 * 1024), b""):
                    sink.write(block)
        except error.HTTPError as failure:
            raise DriveTransportError(f"Drive download of {name} failed ({failure.code})") from failure
        except error.URLError as failure:
            raise DriveTransportError(f"Drive unreachable: {failure.reason}") from failure


def drive_transport() -> HttpDriveTransport:
    """The runtime's transport: credential from the approved secret file, cache folder from env."""
    return HttpDriveTransport(DriveCredential(), os.environ.get("KK_DRIVE_CACHE_FOLDER_ID", ""))


def login(client_secret_json: Path, out: Path) -> None:
    """One-time loopback PKCE consent (Desktop OAuth client): writes a refreshable `authorized_user` file."""
    import base64
    import hashlib
    import http.server
    import secrets
    import webbrowser

    cfg = json.loads(client_secret_json.expanduser().read_text(encoding="utf-8"))["installed"]
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(24)
    result: dict[str, str] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 — http.server API
            params = parse.parse_qs(parse.urlparse(self.path).query)
            result.update({k: v[0] for k, v in params.items() if k in ("code", "state", "error")})
            ok = "code" in result
            body = b"<h2>Authorization received. You can close this tab.</h2>" if ok else b"<h2>Authorization failed.</h2>"
            self.send_response(200 if ok else 400)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_args) -> None:
            return

    # 127.0.0.1 on an ephemeral port sidesteps gcloud's localhost:8085 IPv4/IPv6 mismatch.
    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    redirect_uri = f"http://127.0.0.1:{server.server_address[1]}"
    url = cfg.get("auth_uri", "https://accounts.google.com/o/oauth2/auth") + "?" + parse.urlencode(
        {
            "client_id": cfg["client_id"],
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": DEFAULT_SCOPE,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": state,
            "access_type": "offline",  # ask for a refresh token
            "prompt": "consent",  # Google omits the refresh token on re-consent without this
        }
    )
    print(f"Open this URL in your browser if it did not open:\n\n{url}\n", file=sys.stderr, flush=True)
    webbrowser.open(url)
    while "code" not in result and "error" not in result:
        server.handle_request()
    server.server_close()
    if "error" in result or result.get("state") != state:
        raise DriveTransportError(f"OAuth consent failed: {result.get('error', 'state mismatch')}")

    token_uri = cfg.get("token_uri", TOKEN_URI)
    body = parse.urlencode(
        {
            "code": result["code"],
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        }
    ).encode()
    try:
        with request.urlopen(request.Request(token_uri, data=body, method="POST"), timeout=30) as response:  # noqa: S310
            granted = json.loads(response.read())
    except error.HTTPError as failure:
        code = json.loads(failure.read() or b"{}").get("error", "unknown")
        raise DriveTransportError(f"OAuth code exchange refused ({failure.code} {code})") from failure
    if "refresh_token" not in granted:
        raise DriveTransportError("Google returned no refresh_token — revoke the app at myaccount.google.com/permissions and retry")
    _write_secret(
        out,
        {
            "type": "authorized_user",
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "refresh_token": granted["refresh_token"],
            "access_token": granted["access_token"],
            "expiry": time.time() + granted["expires_in"],
        },
    )
    print(f"drive-client: wrote refreshable credential to {out} (mode 600)", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Drive credential for the H3 model cache")
    sub = parser.add_subparsers(dest="command", required=True)
    login_cmd = sub.add_parser("login", help="one-time browser consent; writes a self-refreshing token file")
    login_cmd.add_argument("--client-secret", required=True, type=Path, help="Desktop OAuth client_secret_*.json")
    login_cmd.add_argument("--out", type=Path, default=None, help=f"default: ${TOKEN_ENV} or ~/.config/kk/drive-token.json")
    sub.add_parser("check", help="refresh if needed and confirm Drive accepts the credential")
    args = parser.parse_args(argv)
    try:
        if args.command == "login":
            login(args.client_secret, args.out or token_path())
        else:
            free = HttpDriveTransport(DriveCredential()).free_bytes()
            print(f"drive-client: credential OK ({free / 2**30:.1f} GiB free)", file=sys.stderr)
    except DriveTransportError as failure:
        print(f"drive-client: {failure}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
