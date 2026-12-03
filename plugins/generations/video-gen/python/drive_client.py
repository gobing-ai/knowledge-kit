#!/usr/bin/env python3
"""Minimal Google Drive v3 transport for the ComfyUI model cache (D91 R6, task 0458).

Scope: `drive.file` only — the app can see the objects it created and nothing else. Credentials come
from the runtime's approved secret file (`KK_DRIVE_TOKEN_FILE`, default
`~/.config/kk/drive-token.json`), which holds an OAuth access token (and optionally a refresh token);
no value from it is ever printed, logged or written into a receipt.

The whole Drive surface the provisioner needs is five calls here; `comfyui_model_cache.py` depends on
its `DriveTransport` protocol, not on this module, so a fixture can substitute a fake in one object.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from urllib import error, request

API = "https://www.googleapis.com/drive/v3"
UPLOAD_API = "https://www.googleapis.com/upload/drive/v3"
DEFAULT_SCOPE = "https://www.googleapis.com/auth/drive.file"
TOKEN_ENV = "KK_DRIVE_TOKEN_FILE"


class DriveTransportError(RuntimeError):
    """A Drive call failed; the message names the operation, never the credential."""


def token_path() -> Path:
    configured = os.environ.get(TOKEN_ENV)
    return Path(configured) if configured else Path.home() / ".config" / "kk" / "drive-token.json"


def load_access_token(path: Path | None = None) -> str:
    """Read the access token from the approved secret file; a missing file is an actionable refusal."""
    target = path or token_path()
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise DriveTransportError(
            f"no Drive credential at {target} — provision one with the drive.file scope and set {TOKEN_ENV}"
        ) from error
    except json.JSONDecodeError as error:
        raise DriveTransportError(f"Drive credential at {target} is not valid JSON") from error
    token = raw.get("access_token") if isinstance(raw, dict) else None
    if not isinstance(token, str) or token == "":
        raise DriveTransportError(f"Drive credential at {target} carries no access_token")
    return token


class HttpDriveTransport:
    """`DriveTransport` over the Drive v3 REST API, stdlib only."""

    def __init__(self, token: str, folder_id: str = "") -> None:
        self._token = token
        self._folder_id = folder_id

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token}"}

    def _call(self, method: str, url: str, body: bytes | None = None, headers: dict[str, str] | None = None) -> bytes:
        merged = self._headers()
        if headers:
            merged.update(headers)
        req = request.Request(url, data=body, method=method, headers=merged)
        try:
            with request.urlopen(req, timeout=120) as response:  # noqa: S310 — fixed googleapis origin
                return response.read()
        except error.HTTPError as failure:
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
    return HttpDriveTransport(load_access_token(), os.environ.get("KK_DRIVE_CACHE_FOLDER_ID", ""))
