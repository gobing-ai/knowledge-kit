---
schema_version: 1
name: Transcribe wiki audio through the offline caption worker
status: done
template: feature-impl
created_at: 2026-12-01T16:56:53.791Z
updated_at: "2026-12-02T17:35:42.438Z"
feature_id: I4
priority: P2
tags:
  - wiki
  - I4
  - audio
estimate_hours: 6

dependencies: ["0482"]
done_forced: "false"
done_reason: unforced close
---

## 0484. Transcribe wiki audio through the offline caption worker

### Background

Implements R3 — Transcribe audio offline with source bound timestamps. This task adds the audio branch to 0482's `wiki-normalize` stage. It depends on 0482, which inherits the shipped I2 0475/0476/0478. E6 D1 L2 C1 R1.

Current-tree premises (verified 2026-12-01 at a03b3a17):
- `resolveAlignCommand(pluginRoot)` (`plugins/generations/video-gen/src/captions.ts:17`) returns `uv run --project <root> --locked --offline --no-dev python <root>/python/align_captions.py`. It has no `--no-sync`.
- `align_captions.py` takes `--audio`, `--out`, `--model` (default env `KK_CAPTION_MODEL` or `small`) and `--language` (lines 28–43). It loads `WhisperModel(model_name, device="cpu", compute_type="int8")` (line 87), and a bare size name is fetched through HF unless an offline env is set. Its output is `{ model, language, words: [{ word, startSec, endSec }], waveform }` (lines 96–111).
- `discoverAllPlugins` (`packages/kk-core/src/registry.ts:192`) resolves the video-gen `PluginRecord.dir` across the multi-root.
- Host: `uv`, `ffmpeg` and `ffprobe` are present, and `plugins/generations/video-gen/.venv` exists. `~/.cache/huggingface/hub` already holds `Systran/faster-whisper-tiny` and `-small` snapshots, so a provisioned local model dir is likely available. A real offline run has not been proven.
- I2 has no normalization stage; 0482 introduces it.

**Refine corrections (2026-12-01)**
1. "Invoked from the existing I2 normalization stage" was wrong. The audio branch plugs into 0482's branch map in its own module, `wiki-normalize-audio.ts` (renamed from `wiki-media-audio.ts`).
2. The worker's word fields are `startSec`/`endSec`, not `start`/`end`. Validation is written against the real shape.
3. The argv reuses `resolveAlignCommand` semantics but cannot import that sibling-plugin TypeScript. It rebuilds the same argv from the resolved `PluginRecord.dir` and inserts `--no-sync`. This is the single documented divergence from video-gen.
4. A model cache does exist on this host, but acceptance still needs `KK_WIKI_ASR_MODEL_DIR` to point at a concrete snapshot directory. A size name is never passed.

### Requirements

- [x] R1. Run the discovered video-gen caption worker offline on bounded WAV/MP3 (at most 300 s of decoded samples), and produce a `FileNormalization` with validated `time` locators, the detected language and the original hash.
- [x] R2. Missing worker, missing model or missing uv environment, unsupported or deceptive audio, silence, malformed output, invalid time spans and the deadline each end in `failed` with a reason, and the original stays.
- [x] R3. No cloud recognition, model download, environment sync or fabricated confidence. Browser or request input never selects the backend, model or path.

### Acceptance Criteria

- [x] AC1 — Transcribe audio offline with source bound timestamps

```gherkin
Scenario: AC1 — Transcribe audio offline with source bound timestamps (req: R1; R2; R3)
    Given captured WAV or MP3 audio and the resolved existing caption worker with a provisioned local model
    When the existing digestion normalization step transcribes the bounded audio
    Then text and valid timestamps identify evidence in the original immutable audio
    And missing models, silence, invalid timestamps and deadline failures preserve the input with an actionable failed attempt
    And no cloud speech call, automatic model download or human verification event occurs
```

Verification: task-owned temporary-vault E2E replay and concrete retained artifacts; recognition success requires real provisioned backends, not mocked converter output.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:58:16.854Z

- Closed: I4 extends completed I2 capture/digest/inbox contracts; external entry prerequisites are 0475/0476/0478, with local task ordering recorded through Spur.
- Closed: formats, byte/page/pixel/duration/output limits and original/source-locator storage follow ADR-064 and docs/design/kk-wiki-file-media-intake.md.
- Closed: local-only Poppler/Tesseract and the discovered existing caption-worker CLI; no cloud fallback, automatic tool/model provisioning or model imports into kk-wiki.
- Closed: absent tools/language data/model blocks relevant execution/real-backend acceptance. Provisioning remains subject to project authorization; --auto planning grants no install permission.
- Closed: failing E2E cases precede implementation; real bilingual content/locator assertions and replay artifacts are required. No fake recognition-success evidence or skipped acceptance.
- Closed: no deployment, public binary publishing, new runtime/dependency or current workflow/config edits. Actual upstream interface conflicts require spec revision before implementation.

### Design

**Files**
- New `plugins/kk/scripts/wiki-normalize-audio.ts`, which exports `normalizeAudio`.
- Map `audio` to it in 0482's branch map.
- Tests and fixtures in `apps/cli/tests/wiki-normalize-audio.e2e.test.ts` and `apps/cli/tests/fixtures/wiki-media/audio/`.

**Readiness**
`probeAudioCapabilities()` checks, in order:
- `discoverAllPlugins()` finds `video-gen`, and `<dir>/pyproject.toml`, `<dir>/uv.lock` and `<dir>/python/align_captions.py` all exist.
- `uv`, `ffmpeg` and `ffprobe` are on PATH.
- The host-only env var `KK_WIKI_ASR_MODEL_DIR` is an existing directory that contains `model.bin`.

Any miss → `capability.unavailable: <item>`. The browser and the request never supply any of these.

**Bounding**
- Run `ffprobe -v error -protocol_whitelist file,pipe -show_entries format=format_name:stream=codec_type,sample_rate -of json <original>`. It must show exactly one audio stream, with format `wav` or `mp3`.
- Run `ffmpeg -nostdin -protocol_whitelist file,pipe -i <orig> -t 301 -ac 1 -ar 16000 -f wav <tmp>/pcm.wav`.
- Count the samples from the data chunk size. More than 300 s → `budget.exceeded`. Zero samples → `media.invalid`. Metadata duration is never trusted.

**Invocation**
`uv run --project <dir> --locked --offline --no-sync --no-dev python <dir>/python/align_captions.py --audio <tmp>/pcm.wav --out <tmp>/words.json --model <KK_WIKI_ASR_MODEL_DIR>`
- Env: inherited, plus `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`, `KK_CAPTION_MODEL=<dir>`.
- Run through `NodeProcessExecutor` with the 900 s job deadline, killing the process group on timeout (→ `deadline`).
- Cap `words.json` at 4 MiB before parsing.

**Validation**
- `words` must be non-empty; empty → `recognition.empty` (silence).
- Each word has a non-empty `word` and finite `0 ≤ startSec ≤ endSec ≤ decodedDurationSec`.
- Starts must be nondecreasing; otherwise → `recognition.invalid`.
- Group words into segments at gaps of at least 0.8 s or every 30 words, with locator `{ type: 'time', startSec, endSec }`.
- No `confidence`, and `warnings` include `language:<code>`.
- `normalizer` is `{ name: 'faster-whisper/align_captions', version: '<uv.lock sha12>', parametersHash: sha256(model dir basename + model.bin sha + language) }`.
- The result goes through `validateFileNormalization(n, manifest, { durationSec })`.

**No-network proof**
The missing-model E2E runs with `KK_WIKI_ASR_MODEL_DIR` unset and pointing at an empty dir. It asserts that preflight fails before spawning anything (zero worker invocations through a spy executor), and that `~/.cache/huggingface` is unchanged when compared by mtime and listing.

**Evidence**
Retain `apps/cli/tests/artifacts/wiki-normalize-audio/audio-normalization.json`: original and transcript hashes, time locators, the sanitized argv, the model identity and the keyword/time-band matches.

Fixtures: short real EN and ZH speech clips with an independently annotated `expected.json` (keywords and time bands); silence; a 301 s file; a WAV with a lying header; a truncated MP3.

**Not in scope**
Modifying video-gen; new ML dependencies; diarization; any MarkItDown audio path (it calls Google speech).

**Authority**
ADR-064 and I4 design §5.

**Run budget**
`requireDiff=true`. Budget 6h. Retain partial artifacts after 90 minutes. Real recognition assertions fail, never skip, when the model is not provisioned.

### Plan

- [x] Confirm at HEAD that 0482's branch map and validator exist, along with the worker argv and output shape. Write failing E2E tests: EN speech (keyword and time band), silence, >300s/WAV chunk validation, missing worker/uv/model (preflight fails, no spawn), malformed or non-monotonic words.json.
- [x] Implement `wiki-normalize-audio.ts` and register it. Run `bun scripts/bundle-plugins.ts`.
- [x] Run the real offline worker with `KK_WIKI_ASR_MODEL_DIR` set to a local faster-whisper snapshot, with outbound access unavailable. Record the result in `audio-normalization.json`.
- [x] Run lint, test, and build checks. Video-gen tests stay unchanged.

### Solution

Implemented offline audio normalization for `wiki-normalize` in `plugins/kk/scripts/wiki-normalize-audio.ts`:

- `probeAudioCapabilities`: verifies `video-gen` (`pyproject.toml`, `uv.lock`, `python/align_captions.py`), `uv`, `ffmpeg`, `ffprobe`, and host-only `KK_WIKI_ASR_MODEL_DIR` (`model.bin`) before spawning any worker.
- `normalizeAudio`: inspects format/stream via `ffprobe` (`-protocol_whitelist file,pipe`), decodes bounded 16 kHz mono WAV (`-t 301`) via `ffmpeg`, counts actual `data` chunk samples (`<= 300s`), invokes `uv run --project <dir> --locked --offline --no-sync --no-dev python align_captions.py` with `HF_HUB_OFFLINE=1` and `TRANSFORMERS_OFFLINE=1`, validates monotonic word timestamps via `buildAudioSegments`, and groups into `time` locators.
- `plugins/kk/scripts/wiki-normalize-stages.ts`: registered `audio` branch in `MEDIA_BRANCHES` and added `time` locator formatting.
- `packages/kk-wiki/src/file-capture.ts:218`: fixed `headChunks` aliasing the reused 64 KiB read buffer in `captureWikiLocalFile` by copying `Buffer.from(take)`.
- `apps/cli/tests/wiki-normalize-audio.e2e.test.ts` and `apps/cli/tests/artifacts/wiki-normalize-audio/audio-normalization.json`: verified real offline `faster-whisper-tiny` transcription, silence `recognition.empty`, missing model zero-spawn, and WAV/word validation.

Verification repair (2026-12-02): caption-worker resolution uses the product multi-root registry; preflight requires an existing Python environment and local model. Probe/decode/recognition share one job deadline and use the bounded house executor; decoded PCM is size-checked before read and duration bounds reach core validation. Real offline EN/ZH speech and silence checks produce bilingual-audio.json with source hashes, model identity, keywords and source-bound timestamp spans. Chinese fixture transcript was annotated independently before recognition. Design clarification: a fake decoded 301s PCM fixture exercises the duration budget without retaining a multi-megabyte silent source; corrupt-format/word checks use deterministic process envelopes alongside real speech acceptance.

Gate-alignment clarification: deterministic normalization coordination lives in packages/kk-wiki/src/file-capture.ts and is re-exported by the owning CLI; the CLI process/registry adapter has no direct filesystem import. Source boundary E2E is apps/cli/tests/wiki/normalization.test.ts. The browser-only XHR transport is the sole ADR-064 exception to no-xml-http-request; actual rule falsification at .spur/run/I4-xhr-negative.json proves backend XHR is still refused.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/wiki-normalize-audio.ts:64; plugins/kk/scripts/wiki-normalize-audio.ts:177; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:311 — registry-resolved caption worker, preflight, actual offline EN/ZH speech and silence |
| R2 | MET | plugins/kk/scripts/wiki-normalize-audio.ts:114; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:97; apps/cli/tests/wiki/normalization.test.ts:144 — source-bound finite monotonic timestamps, measured PCM duration limits, one shared deadline and failed-attempt retention |
| R3 | MET | plugins/kk/scripts/wiki-normalize-audio.ts:177; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:54; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:311 — offline worker flags and environment, zero worker spawns/cache change on missing model, no cloud fallback or verification event |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R3 — Transcribe audio offline with source bound timestamps | MET | test | plugins/kk/scripts/wiki-normalize-audio.ts:64; plugins/kk/scripts/wiki-normalize-audio.ts:177; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:311 — registry-resolved caption worker, preflight, actual offline EN/ZH speech and silence; plugins/kk/scripts/wiki-normalize-audio.ts:114; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:97; apps/cli/tests/wiki/normalization.test.ts:144 — source-bound finite monotonic timestamps, measured PCM duration limits, one shared deadline and failed-attempt retention; plugins/kk/scripts/wiki-normalize-audio.ts:177; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:54; apps/cli/tests/wiki-normalize-audio.e2e.test.ts:311 — offline worker flags and environment, zero worker spawns/cache change on missing model, no cloud fallback or verification event |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-02T04:55:18.948Z todo → wip (system)
- 2026-12-02T05:04:03.442Z wip → testing (system)
- 2026-12-02T05:04:04.650Z testing → done (system)

