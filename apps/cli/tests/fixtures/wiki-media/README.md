# Local media acceptance fixtures

`bilingual.md` and its independent line annotations cover exact UTF-8 text. `ocr-bilingual.png`
and JPEG visibly read “Knowledge Kit OCR 测试”; scanned PDF embeds that image. Native PDF contains
“Native PDF source evidence” on page 1; mixed PDF adds the bilingual scan on page 2. The PDF fixtures
use a minimal standard PDF object/xref writer with Helvetica and the existing JPEG; blank PDF has
an empty content stream, corrupt PDF retains only its signature and invalid body.

Audio fixtures are local speech/silence, never fetched during tests. `zh-sample.wav` was synthesized
with the installed macOS Eddy zh_CN voice at 150 words/min and converted with ffmpeg to 16 kHz mono
PCM. Its independently written transcript/keywords and duration bands live in the adjacent expected
JSON. Tests use the explicitly provisioned faster-whisper tiny cache offline; missing prerequisites
fail visibly. Recognition does not certify human verification.

Repeat with `bun test apps/cli/tests/wiki-normalize-document.e2e.test.ts
apps/cli/tests/wiki-normalize-audio.e2e.test.ts`. Ordinary tests write only temporary artifacts;
`KK_UPDATE_WIKI_EVIDENCE=1` explicitly refreshes the tracked normalization replay artifacts.
