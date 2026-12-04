#!/usr/bin/env python3
"""Verified Drive cache for the MiniMax H3 FL2VA weights (D91 R6, task 0458).

Two operations, deliberately separate from inference:

  populate --manifest <json> --dest <dir> --state <file>   # local weights -> Drive cache
  restore  --manifest <json> --dest <dir>                  # Drive cache  -> local weights

Why a provisioner instead of the mounted Drive the other workers use: a mount gives no upload
resume, no byte verification and no cache provenance. This module owns the pinned set, checks size
and SHA-256 before anything is promoted, resumes an interrupted upload from Drive's confirmed
offset, and never downloads a model from its upstream source (the Drive copy is the transport).

Design constraints (0458):
- The manifest is strict: unknown fields, unsafe relative paths and a malformed digest are refused.
- `populate` preflights free space for the missing bytes against the Drive quota.
- `restore` adopts an already-correct local file, otherwise streams into a sibling temp file and
  promotes atomically with `os.replace` — a corrupt or truncated download never lands.
- Receipts carry paths, sizes and digests only: no tokens, no upload-session URLs, no weight bytes.

Stdlib only (urllib/hashlib/os): the plugin's uv environment ships faster-whisper, and a Drive client
belongs to the job that runs it, not to this repo's dependency graph.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Protocol

from drive_client import DriveTransportError, drive_transport  # the runtime's approved credential path

SCHEMA_VERSION = 1
"""Keys a manifest row may carry. Anything else is a typo, not an extension point."""
ROW_KEYS = {"relativePath", "remote", "bytes", "sha256"}
MANIFEST_KEYS = {"schemaVersion", "group", "repo", "revision", "models"}
CHUNK_BYTES = 8 * 1024 * 1024
"""Drive's resumable upload requires a multiple of 256 KiB except for the final chunk, and recommends
the largest chunk that fits: each chunk is one HTTPS round trip, so 256 KiB meant ~140k requests for H3."""
UPLOAD_CHUNK_BYTES = 64 * 1024 * 1024
STATE_MODE = 0o600


class CacheError(RuntimeError):
    """A refusal the operator can act on: it always names the model path."""


@dataclass(frozen=True)
class ModelRow:
    relative_path: str
    remote: str
    bytes: int
    sha256: str


@dataclass(frozen=True)
class Manifest:
    group: str
    repo: str
    revision: str
    models: tuple[ModelRow, ...]

    @property
    def total_bytes(self) -> int:
        return sum(row.bytes for row in self.models)


class DriveTransport(Protocol):
    """The Drive surface this provisioner needs, so a test can supply a fake in one object."""

    def free_bytes(self) -> int:
        """Remaining Drive quota in bytes."""

    def find(self, name: str) -> dict | None:
        """The cache object named `name` (`None` when absent), with `size` and `appProperties`."""

    def open_upload(self, *, name: str, size: int, sha256: str) -> str:
        """Start a resumable upload and return its session id (private, never in a receipt)."""

    def upload_offset(self, session: str) -> int:
        """Drive's confirmed byte offset for `session`; an expired session raises `UploadExpired`."""

    def upload_chunk(self, session: str, chunk: bytes, offset: int, total: int) -> int:
        """Send one chunk from `offset` of a `total`-byte object; return the confirmed offset afterwards."""

    def download(self, name: str, sink) -> None:
        """Stream the cache object's bytes into `sink` (a binary file object)."""


class UploadExpired(CacheError):
    """The resumable session is gone (expired or already finalized)."""


def _progress(message: str) -> None:
    """Long hashes and uploads report on stderr; stdout carries only the receipt JSON."""
    print(f"comfyui-model-cache: {message}", file=sys.stderr, flush=True)


def _digest_file(path: Path) -> tuple[int, str]:
    sha = hashlib.sha256()
    size = 0
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(CHUNK_BYTES), b""):
            sha.update(chunk)
            size += len(chunk)
    return size, sha.hexdigest()


def load_manifest(path: Path) -> Manifest:
    """Read and validate the pinned set; every refusal names the field and the file."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise CacheError(f"manifest {path} is missing") from error
    except json.JSONDecodeError as error:
        raise CacheError(f"manifest {path} is not valid JSON: {error}") from error
    if not isinstance(raw, dict):
        raise CacheError(f"manifest {path} must be a JSON object")
    unknown = set(raw) - MANIFEST_KEYS
    if unknown:
        raise CacheError(f"manifest {path} carries unknown field(s): {', '.join(sorted(unknown))}")
    if raw.get("schemaVersion") != SCHEMA_VERSION:
        raise CacheError(f"manifest {path} schemaVersion must be {SCHEMA_VERSION}")
    for key in ("group", "repo", "revision"):
        value = raw.get(key)
        if not isinstance(value, str) or value.strip() == "":
            raise CacheError(f"manifest {path} needs a non-empty {key}")
    rows_raw = raw.get("models")
    if not isinstance(rows_raw, list) or not rows_raw:
        raise CacheError(f"manifest {path} needs a non-empty models list")
    rows: list[ModelRow] = []
    seen: set[str] = set()
    for index, entry in enumerate(rows_raw):
        if not isinstance(entry, dict):
            raise CacheError(f"manifest {path} models[{index}] must be an object")
        extra = set(entry) - ROW_KEYS
        if extra:
            raise CacheError(
                f"manifest {path} models[{index}] carries unknown field(s): {', '.join(sorted(extra))}"
            )
        relative = entry.get("relativePath")
        remote = entry.get("remote")
        size = entry.get("bytes")
        digest = entry.get("sha256")
        if not isinstance(relative, str) or relative.strip() == "":
            raise CacheError(f"manifest {path} models[{index}] needs a non-empty relativePath")
        _assert_safe_relative(relative, path)
        if relative in seen:
            raise CacheError(f"manifest {path} repeats the model path {relative}")
        seen.add(relative)
        if not isinstance(remote, str) or remote.strip() == "":
            raise CacheError(f"manifest {path} models[{index}] needs a non-empty remote path")
        _assert_safe_relative(remote, path)
        if not isinstance(size, int) or isinstance(size, bool) or size <= 0:
            raise CacheError(f"manifest {path} models[{index}] bytes must be a positive integer")
        if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
            raise CacheError(f"manifest {path} models[{index}] sha256 must be 64 lowercase hex characters")
        rows.append(ModelRow(relative_path=relative, remote=remote, bytes=size, sha256=digest))
    return Manifest(group=raw["group"], repo=raw["repo"], revision=raw["revision"], models=tuple(rows))


def _assert_safe_relative(value: str, manifest: Path) -> None:
    """A manifest path is a portable relative path: no absolute, no `..`, no separators of the other OS."""
    if value.startswith(("/", "\\")) or "\\" in value or ":" in value:
        raise CacheError(f"manifest {manifest}: {value!r} must be a relative POSIX path")
    parts = [part for part in value.split("/") if part not in ("", ".")]
    if not parts or any(part == ".." for part in parts):
        raise CacheError(f"manifest {manifest}: {value!r} must not traverse outside the cache")


def resolve_local(dest: Path, relative: str) -> Path:
    """The destination path inside `dest`, re-checked so a manifest can never escape it."""
    target = (dest / relative).resolve()
    root = dest.resolve()
    if root != target and root not in target.parents:
        raise CacheError(f"model path {relative!r} escapes the cache directory {dest}")
    return target


def read_state(path: Path) -> dict:
    """The private resumable-session bookkeeping for this VM; absent means nothing in flight."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {"uploads": {}}
    return raw if isinstance(raw, dict) else {"uploads": {}}


def write_state(path: Path, state: dict) -> None:
    """Persist session ids for resume, owner-only: they are upload capability, not evidence."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, indent=2, sort_keys=True), encoding="utf-8")
    os.chmod(path, STATE_MODE)


def _cache_name(row: ModelRow) -> str:
    """The Drive object name: the pinned relative path, so a cache listing is self-describing."""
    return row.relative_path


def _matches(path: Path, row: ModelRow) -> bool:
    if not path.is_file() or path.stat().st_size != row.bytes:
        return False
    _, digest = _digest_file(path)
    return digest == row.sha256


def populate(manifest: Manifest, dest: Path, transport: DriveTransport, state_path: Path) -> dict:
    """Upload every missing weight; verify size + digest locally and the object's metadata remotely."""
    dest.mkdir(parents=True, exist_ok=True)
    state = read_state(state_path)
    # "Missing" means the CACHE lacks a verified object — not that this VM lacks a local file. A VM
    # that already holds the weights is exactly the one that populates the cache.
    missing = [row for row in manifest.models if not _remote_matches(transport.find(_cache_name(row)), row)]
    missing_bytes = sum(row.bytes for row in missing)
    if missing_bytes > 0 and transport.free_bytes() < missing_bytes:
        raise CacheError(
            f"the Drive cache cannot hold {manifest.group}: {missing_bytes} bytes needed, "
            f"{transport.free_bytes()} free — free space or populate a subset"
        )
    uploaded: list[dict] = []
    reused = [
        {"path": row.relative_path, "bytes": row.bytes, "sha256": row.sha256}
        for row in manifest.models
        if row not in missing
    ]
    for row in missing:
        local = resolve_local(dest, row.relative_path)
        if not local.is_file():
            raise CacheError(
                f"model {row.relative_path} is missing locally — download it first "
                f"(cache population never fetches from the upstream source)"
            )
        _progress(f"hashing {row.relative_path} ({row.bytes / 2**30:.1f} GiB)")
        size, digest = _digest_file(local)
        if size != row.bytes or digest != row.sha256:
            raise CacheError(
                f"model {row.relative_path} does not match the pinned manifest "
                f"({size} bytes / {digest[:12]}… vs {row.bytes} / {row.sha256[:12]}…) — "
                f"re-download it from {manifest.repo}@{manifest.revision[:12]}"
            )
        name = _cache_name(row)
        _upload_row(row, local, transport, state, state_path)
        confirmed = transport.find(name)
        if not _remote_matches(confirmed, row):
            raise CacheError(
                f"the Drive object for {row.relative_path} does not report the pinned size and digest "
                f"after upload — re-run populate to resume it"
            )
        uploaded.append({"path": row.relative_path, "bytes": row.bytes, "sha256": row.sha256})
    return {
        "schemaVersion": SCHEMA_VERSION,
        "operation": "populate",
        "group": manifest.group,
        "repo": manifest.repo,
        "revision": manifest.revision,
        "uploaded": uploaded,
        "alreadyCached": reused,
        "bytesUploaded": sum(entry["bytes"] for entry in uploaded),
    }


def _remote_matches(obj: dict | None, row: ModelRow) -> bool:
    """A cache object is usable only when Drive reports the pinned size and digest."""
    # Drive v3 serializes int64 `size` as a JSON string, so compare as text, not as int vs str.
    return obj is not None and str(obj.get("size")) == str(row.bytes) and _app_digest(obj) == row.sha256


def _app_digest(obj: dict) -> str | None:
    props = obj.get("appProperties")
    return props.get("sha256") if isinstance(props, dict) else None


def _upload_row(row: ModelRow, local: Path, transport: DriveTransport, state: dict, state_path: Path) -> None:
    """Upload one weight, resuming from the confirmed offset when this VM already started it."""
    name = _cache_name(row)
    session = state["uploads"].get(name)
    offset = 0
    if session is not None:
        try:
            offset = transport.upload_offset(session)
        except UploadExpired:
            # An expired session may have finalized before it died: adopt a completed object, else restart.
            completed = transport.find(name)
            if _remote_matches(completed, row):
                state["uploads"].pop(name, None)
                write_state(state_path, state)
                return
            session = None
            offset = 0
    if session is None:
        session = transport.open_upload(name=name, size=row.bytes, sha256=row.sha256)
        state["uploads"][name] = session
        write_state(state_path, state)
    # The session id never changes mid-upload, so state is written only when it opens or closes.
    with local.open("rb") as handle:
        handle.seek(offset)
        for chunk in iter(lambda: handle.read(UPLOAD_CHUNK_BYTES), b""):
            offset = transport.upload_chunk(session, chunk, offset, row.bytes)
            _progress(f"uploading {row.relative_path}: {offset / 2**20:.0f}/{row.bytes / 2**20:.0f} MiB")
            handle.seek(offset)  # a short 308 confirmation resends from Drive's offset, not ours
    state["uploads"].pop(name, None)
    write_state(state_path, state)


def restore(manifest: Manifest, dest: Path, transport: DriveTransport) -> dict:
    """Install every weight from the Drive cache, verifying bytes before an atomic promotion."""
    dest.mkdir(parents=True, exist_ok=True)
    adopted: list[dict] = []
    restored: list[dict] = []
    for row in manifest.models:
        local = resolve_local(dest, row.relative_path)
        if _matches(local, row):
            adopted.append({"path": row.relative_path, "source": "local"})
            continue
        name = _cache_name(row)
        remote = transport.find(name)
        if not _remote_matches(remote, row):
            raise CacheError(
                f"the Drive cache has no verified object for {row.relative_path} — run populate first "
                f"(expected {row.bytes} bytes / {row.sha256[:12]}…)"
            )
        local.parent.mkdir(parents=True, exist_ok=True)
        temporary = local.with_name(f".{local.name}.part")
        try:
            with temporary.open("wb") as sink:
                transport.download(name, sink)
            size, digest = _digest_file(temporary)
            if size != row.bytes or digest != row.sha256:
                raise CacheError(
                    f"restored {row.relative_path} does not match the pinned manifest "
                    f"({size} bytes / {digest[:12]}… vs {row.bytes} / {row.sha256[:12]}…) — "
                    f"the cache object is corrupt; re-run populate"
                )
            os.replace(temporary, local)
        finally:
            if temporary.exists():
                temporary.unlink()
        restored.append({"path": row.relative_path, "source": "drive", "bytes": row.bytes, "sha256": row.sha256})
    return {
        "schemaVersion": SCHEMA_VERSION,
        "operation": "restore",
        "group": manifest.group,
        "repo": manifest.repo,
        "revision": manifest.revision,
        "restored": restored,
        "adopted": adopted,
        "verified": True,
    }


def _write_receipt(path: Path | None, payload: dict) -> None:
    if path is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=4, sort_keys=True) + "\n", encoding="utf-8")


def main(argv: Iterable[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="comfyui_model_cache", description=__doc__)
    parser.add_argument("operation", choices=["populate", "restore", "manifest"])
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--dest", default="")
    parser.add_argument("--state", default="")
    parser.add_argument("--receipt", default="")
    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        manifest = load_manifest(Path(args.manifest))
        if args.operation == "manifest":
            print(json.dumps({
                "group": manifest.group,
                "repo": manifest.repo,
                "revision": manifest.revision,
                "models": len(manifest.models),
                "bytes": manifest.total_bytes,
            }))
            return 0
        if not args.dest:
            raise CacheError(f"{args.operation} needs --dest <cache dir>")
        transport = drive_transport()
        dest = Path(args.dest)
        receipt = (
            populate(manifest, dest, transport, Path(args.state or dest / ".cache-uploads.json"))
            if args.operation == "populate"
            else restore(manifest, dest, transport)
        )
        _write_receipt(Path(args.receipt) if args.receipt else None, receipt)
        print(json.dumps(receipt))
        return 0
    except CacheError as error:
        print(f"comfyui-model-cache: {error}", file=sys.stderr)
        return 1
    except DriveTransportError as error:
        # Usually an expired ~1 h token: upload sessions are kept in --state, so a re-run resumes.
        print(f"comfyui-model-cache: {error} — mint a fresh Drive token and re-run to resume", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
