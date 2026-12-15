# Walkthrough — a fresh daily short, both budgets

One reproducible pass over the five stages for the two duration budgets: `editorial` (35–45s /
190–240 spoken characters) and `avatar-single` (15–18s / 85–100). Run every command from the
repository root. `$WORK` is a fresh directory; the 0551 replay used `.spur/run/0551-walkthrough`.
Paths in this reference's observed outputs are trimmed to `<WORK>`.

Live Colab GPU rendering, live browser publishing and YouTube uploads are not part of this
walkthrough — fixture transports cover those surfaces (see `channel-handoffs.md`).

## 0. Fixture day

These fictional stories are for local verification only. Keep the sample output unpublished.

Create `$WORK/day/21-plan/20261215_03_plan_plan.json`:

```json
[
    {
        "id": "n1",
        "title": "开源模型登上榜首",
        "body": "本周开源权重模型首次在公开评测各项指标上超过闭源产品，延迟降低三成，部署成本明显下降。主流推理服务一个月内两次降价，长文本调用成本降至去年一成。业内提醒，评测和真实业务仍有差距，还要考虑数据来源、安全审核和长期维护。",
        "sourceUri": "https://example.test/n1"
    },
    {
        "id": "n2",
        "title": "手机厂商跟进端侧模型",
        "body": "多家手机厂商宣布在新机上内置端侧推理模型，离线即可完成摘要和翻译，无需上传隐私数据。",
        "sourceUri": "https://example.test/n2"
    }
]
```

Create `$WORK/day/24-script/20261215_08_script-write_plan.json`:

```json
{
    "version": 1,
    "items": [
        {
            "id": "n1",
            "lead": "今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。",
            "insight": "这意味着小团队也能用更低的成本部署自己的模型。"
        },
        {
            "id": "n2",
            "lead": "与此同时，手机厂商开始把端侧模型直接装进新机。",
            "insight": "离线也能完成摘要和翻译。"
        }
    ]
}
```

The optional `$WORK/day/21-plan/20261215_05_script_identity.json` decides admission:

- absent — curated `items` IDs are used in order;
- `{"status":"frozen","title":"…","headline":"…","supportingSourceIds":["n1","n2"]}` — selection
  is restricted to those IDs (curated order preserved) and every ID must resolve to a curated item
  and a plan doc;
- any other status (for example `"withheld"`) — the run refuses the lead.

## 1. Stage 1 — plan the short

```bash
bun plugins/generations/video-gen/src/daily-short-cli.ts plan "$WORK/day" 20261215 editorial "$WORK/out-editorial"
bun plugins/generations/video-gen/src/daily-short-cli.ts plan "$WORK/day" 20261215 avatar-single "$WORK/out-avatar-single"
```

Observed in the 0551 replay:

```json
{"planPath":"<WORK>/out-editorial/short-plan.json","mode":"editorial","lead":"今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。","ids":["n1","n2"],"bounds":{"minSec":35,"maxSec":45,"minChars":190,"maxChars":240},"targetChars":224}
{"planPath":"<WORK>/out-avatar-single/short-plan.json","mode":"avatar-single","lead":"今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。","ids":["n1","n2"],"bounds":{"minSec":15,"maxSec":18,"minChars":85,"maxChars":100},"targetChars":92}
```

`hybrid-pip` and `avatar-stitched` return the same 35–45s / 190–240 bounds and target 224. The
written `short-plan.json` carries `lead`, `ids`, grounded `facts` (`id`, `title`, `body`, `lead`,
`insight`, `sourceUri`), `sourceUri`, `mode`, `bounds`, `targetChars` and
`speechRateCharsPerSec: 5.6`.

Refusals (both exit 1):

- withheld identity fixture (`status: "withheld"`):
  `video-gen short failed: video-gen short: episode identity <dayDir>/21-plan/20261215_05_script_identity.json is withheld (status "withheld"); the short cannot use a withheld identity`
- frozen identity whose `supportingSourceIds` names an unsupported ID `n9`:
  `video-gen short failed: video-gen short: missing support for admitted source ID(s): n9`

## 2. Stage 2 — budget and author `voice.yaml`

Targets: `round((40 − 0) × 5.6) = 224` for editorial (196 spoken characters in the accepted
example), `round(16.5 × 5.6) = 92` for avatar-single (87 spoken characters in the accepted
example). Counting is non-whitespace, non-punctuation Unicode code points across the joined
`segments[].text`.

`$WORK/out-editorial/voice.yaml` (196 spoken chars, 4 segments, gaps 150/150/150/0 ms):

```yaml
title: 今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。
language: zh
default_profile: robin-news
source_review:
  lead: 今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。
  ids: [n1, n2]
segments:
  - text: 今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。延迟降低三成，部署成本也明显下降，小团队也能负担得起自己的模型。
    gap_ms: 150
    speed: 1.15
  - text: 与此同时，手机厂商开始把端侧模型直接装进新机，离线就能完成摘要和翻译，隐私数据也不必再上传到云端。
    gap_ms: 150
    speed: 1.15
  - text: 另一个变化是价格，主流推理服务的报价在一个月内两次下调，开发者调用长文本的成本降到去年的一成左右。
    gap_ms: 150
    speed: 1.15
  - text: 不过业内也提醒，评测成绩和真实业务仍有差距，数据来源、安全审核和长期维护，才是能不能留下来的关键。
    gap_ms: 0
    speed: 1.15
```

`$WORK/out-avatar-single/voice.yaml` (87 spoken chars, 3 segments, gaps 150/150/0 ms):

```yaml
title: 今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。
language: zh
default_profile: robin-news
source_review:
  lead: 今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。
  ids: [n1, n2]
segments:
  - text: 今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。
    gap_ms: 150
    speed: 1.25
  - text: 延迟降低三成，部署成本明显下降，小团队也能负担得起自己的模型。
    gap_ms: 150
    speed: 1.25
  - text: 手机厂商也开始把端侧模型装进新机，离线就能完成摘要和翻译。
    gap_ms: 0
    speed: 1.25
```

Rewrite stops, observed in the 0551 replay:

- The first avatar-single script had 90 spoken characters (inside 85–100) at `speed: 1.15`; its WAV
  measured `19.07s` and `synth` exited 1:
  `video-gen short failed: video-gen short: synthesized WAV is 19.07s; mode "avatar-single" needs 15–18s — rewrite the script (do not trim the audio)`.
  Rewriting the copy to 87 characters with `speed: 1.25` landed `17.71s`. Speech is never trimmed
  and `30-audio/` episode audio is never sliced.

## 3. Stage 3 — synthesize and gate the voiceover

Prepare the media and runtime files from Stage 4 **before running either command**. Place an approved cover.png in the editorial directory and host.png in the avatar directory. Set `VOXCPM_PROFILES_PATH` to the local robin-news reference registry. Each retry withdraws the previous brief before replacing the WAV.

```bash
bun plugins/generations/video-gen/src/daily-short-cli.ts synth "$WORK/out-editorial"
bun plugins/generations/video-gen/src/daily-short-cli.ts synth "$WORK/out-avatar-single"
```

Observed:

```json
{"briefPath":"<WORK>/out-editorial/brief.yaml","wavPath":"<WORK>/out-editorial/voice.wav","sidecarPath":"<WORK>/out-editorial/voice.wav.cuts.json","durationSec":40.992,"chars":196}
{"briefPath":"<WORK>/out-avatar-single/brief.yaml","wavPath":"<WORK>/out-avatar-single/voice.wav","sidecarPath":"<WORK>/out-avatar-single/voice.wav.cuts.json","durationSec":17.71,"chars":87}
```

`docs.json` is the single `Doc` handed to `kk executor run voxcpm-tts --in <outDir>/docs.json --out
<outDir>/voice.json`:

```json
[
    {
        "id": "daily-short-20261215-editorial",
        "title": "今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。",
        "body": "<the YAML text of voice.yaml>",
        "sourceUri": "https://example.test/n1",
        "metadata": {
            "generator": "video-gen:daily-short",
            "mode": "editorial",
            "sourceIds": ["n1", "n2"],
            "lead": "今天最受关注的消息，是开源大模型第一次在公开评测中全面超过闭源产品。",
            "bounds": { "minSec": 35, "maxSec": 45, "minChars": 190, "maxChars": 240 }
        }
    }
]
```

Measured gates, checked in the replay:

- `ffprobe -v error -show_entries format=duration,format_name,size:stream=codec_name,sample_rate,channels -of json <outDir>/voice.wav`
  - editorial: `pcm_s16le`, 48000 Hz mono, `wav`, `40.992313` s, 3,935,306 bytes;
  - avatar-single: `pcm_s16le`, 48000 Hz mono, `wav`, `17.709938` s, 1,700,198 bytes.
- `voice.json` metadata: `generator: "kk\u003avoxcpm-tts"`, readable `audioPath`,
  `qc.passed: true`, `qc.overallScore: 100`, `qc.criticalIssues: []`, 4 (editorial) / 3
  (avatar-single) `qc.segmentAudits` and `metadata.segments` entries.
- `<outDir>/voice.wav.cuts.json` (segment ends from cumulative `metadata.segments[].duration` plus
  authored gaps, keyed by WAV SHA-256): editorial
  `{"version":1,"wavSha256":"d11453dc…0c37","durationSec":40.992,"cuts":[14.202,23.674,32.589]}`;
  avatar-single `{"version":1,"wavSha256":"9a5c20a6…bd30","durationSec":17.71,"cuts":[5.526,11.948]}`.
- Any nonzero executor, missing/failed `qc.passed`, missing WAV or out-of-window duration stops for
  a `voice.yaml` rewrite; no `brief.yaml` is written on failure.

## 4. Stage 4 — brief media and runtime examples

Editorial (local stills), used in the replay:

`$WORK/out-editorial/media.json`

```json
{ "images": ["cover.png"], "style": "daily-ai" }
```

```yaml
# $WORK/out-editorial/runtime.yaml
provider: local-ken-burns
```

Single avatar (15–18s), used in the replay:

`$WORK/out-avatar-single/media.json`

```json
{ "portrait": "host.png", "style": "daily-ai" }
```

```yaml
# $WORK/out-avatar-single/runtime.yaml
provider: musetalk
colab:
  gpu: T4
```

Hybrid PiP (35–45s; interface exercised by the 0549 fixtures, no GPU render run here):

`$WORK/out-hybrid-pip/media.json`

```json
{
    "images": ["cover.png"],
    "portrait": "host.png",
    "presenterWindows": [
        { "startSec": 0, "endSec": 12 },
        { "startSec": 30, "endSec": 42 }
    ],
    "style": "daily-ai"
}
```

```yaml
# $WORK/out-hybrid-pip/runtime.yaml
provider: musetalk
colab:
  gpu: T4
```

Stitched avatar (35–45s, full-screen MuseTalk over 18s):

`$WORK/out-avatar-stitched/media.json`

```json
{ "portrait": "host.png", "style": "daily-ai" }
```

```yaml
# $WORK/out-avatar-stitched/runtime.yaml
provider: musetalk
colab:
  gpu: T4
  timeoutMs: 2400000
```

The rendering rules behind these files: stills under `local-ken-burns` (or `wan21-i2v` motion with
`colab.gpu`), bounded `presenterWindows` for PiP (one MuseTalk job per window), a presenter
`portrait` for both avatar modes, and full-screen MuseTalk >18s up to 45s split at the sidecar cuts
into ≤15s segments on one budgeted session. Each segment is checked against
`estimateSec = 220 + 12.5 × audioSec`, and the segment estimates must sum within 90% of the session
timeout; the refusal names the budget, and the batched refusal names the needed
`colab.timeoutMs` (2400000 for three 15s chunks). Editorial `wan21-i2v` failures propagate unless
`allowEditorialFallback: true` is set, and a Ken-Burns fallback is disclosed on the Content
(`metadata.fallbackUsed`, `metadata.warnings`); avatar and hybrid-pip have no fallback.

## 5. Stage 5 — compose, render and verify

```bash
bun apps/cli/src/index.ts stage run video-prepare \
  "$WORK/out-editorial/brief.yaml" "$WORK/video-run" run-editorial-1 "$WORK/out-editorial/runtime.yaml"
bun apps/cli/src/index.ts executor run video-gen \
  --in "$WORK/video-run/run-editorial-1/request.json" --out "$WORK/video-run/run-editorial-1/content.json"
bun apps/cli/src/index.ts stage run video-verify "$WORK/video-run" run-editorial-1
```

Observed (the `kk` prefix is the same command with `kk` on PATH; this replay used the checkout CLI):

- The brief resolver's stdout summary, reported by `video-prepare`, was
  `{"format":"editorial","style":"daily-ai","visualMode":"editorial","provider":"local-ken-burns","durationTargetSec":60,"outputDir":"<root>","sources":{"runtime":"runtime_file","presentation":{"captionStyle":"style","brandLabel":"style","cta":"style","aiLabel":"builtin"}}}`.
  The actual `<root>/request.json` is a one-element array of Docs. Its element has
  `id: "video-gen-request"`, an empty `body` and the resolved request under `metadata`.
  Read `[0].metadata` for `visualMode: "editorial"`, `provider: "local-ken-burns"`,
  `presentation.cta: "完整节目播客 · 请搜索「咸话咸说」"`.
- `video-gen` exited 0 after a local Remotion render (~1m12s), writing `<root>/content.json`,
  `<root>/video.mp4`, `<root>/words.json` and `<root>/hook.wav`/`<root>/public/`. Content metadata:
  `generator: "kk\u003avideo-gen"`, `videoPath` pointing at `<root>/video.mp4`, `coverPath` at the
  editorial still, `width: 1080`, `height: 1920`, `fps: 30`, `durationSec: 40.992313`,
  `visualMode: "editorial"`, `renderProvider: "local-ken-burns"`, `captionsPath` at
  `<root>/words.json`.
- `video-verify` printed `video-verify: PASS <root>/video.mp4 (41.00s) → <root>/verification.json` and
  wrote:

```json
{
    "schemaVersion": "video-verification/v1",
    "runId": "run-editorial-1",
    "requestPath": "<root>/request.json",
    "contentPath": "<root>/content.json",
    "videoPath": "<root>/video.mp4",
    "video": {
        "codec": "h264",
        "width": 1080,
        "height": 1920,
        "fps": 30,
        "audioCodec": "aac",
        "durationSec": 41.003
    },
    "contentDurationSec": 40.992313,
    "toleranceSec": 0.25,
    "status": "PASS"
}
```

The three separate checks on the replay:

1. `verification.json` — `status: PASS`, H.264 1080×1920 @30 fps + AAC, `durationSec` 41.003 vs
   `contentDurationSec` 40.992313 (0.011s drift, inside 0.25s).
2. `words.json` — `model: "small"`, `language: "zh"`, 183 timed words; checking every word with
   `zhconv.convert(word, 'zh-cn')` in the locked `video-gen` uv env reported 0 non-Simplified words
   (`language zh words 183 non_zh-cn []`).
3. Visible CTA — extracting the final frame (`ffmpeg -sseof -0.2 -i <root>/video.mp4 -frames:v 1
   outro-frame.png`) shows `完整节目播客 · 请搜索「咸话咸说」` centred on the dark card.

The short-budget run stopped at request resolution in the replay (no GPU render was authorized):
`video-prepare "$WORK/out-avatar-single/brief.yaml" "$WORK/video-run" run-avatar-single-1
"$WORK/out-avatar-single/runtime.yaml"` reported `format: "avatar"` in the summary. The saved
request's `[0].metadata` contained
`visualMode: "avatar"`, `provider: "musetalk"`, `colab: {"gpu":"T4"}`,
`presentation.cta: "完整节目播客 · 请搜索「咸话咸说」"`, `aiLabel: "always"`, and the portrait +
17.71s WAV paths.

**Managed job submission** (`plugins/kk/workflows/kk-video-generate.yaml:65–97`) runs the same
prepare → render → verify path, except the render node submits the generator through `kind:
job.await` (`kk job submit video-gen --in … --out … --works-dir …`, `wait: daemon`,
`resource: colab-gpu`, `deadlineMs: 7200000`, status/cancel via `kk job status|cancel`) and then
asserts the returned `content_path` equals this run's `content.json` before verifying and freezing
the bundle. Launch it when you want the managed, resumable path rather than manual debugging:

```bash
spur workflow run plugins/kk/workflows/kk-video-generate.yaml --vars \
  '{"brief_file":"<abs brief.yaml>","run_dir":"<abs run_dir>","works_root":"<abs .works>"}'
```

`works_root` must be absolute; settle a daemon-waited render with `spur self serve` or
`spur workflow continue <run-id> --wait`.

## 6. End state — verified, reviewable payloads

The replay produced these handoff inputs from `<root>/content.json` (details and channel commands in
`channel-handoffs.md`):

- `video@xhs-pub.content.json` — `上传视频` draft: `metadata.video` set, `metadata.operation:
  "上传视频"`, `metadata.publishStatus: "draft"`, title adapted to 20 UTF-16 units
  (`今天最受关注的消息，是开源大模型第一次在`), cover dropped.
- `video@shipinhao-pub.content.json` — `shortVideo` draft: `metadata.videoPath` plus requested
  `metadata.coverPath` (a 1080×1920 9:16 cover normalizes to 1080×1440 in a temporary PNG),
  `metadata.publishStatus: "draft"`.
- `video@youtube-pub.content.json` — the video-gen Content unchanged (no `options` block); run
  `--preflight` before any upload; the default upload is `private`.
