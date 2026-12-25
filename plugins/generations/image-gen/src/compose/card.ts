/**
 * Task 0180 (F616) — card HTML builder and coverage asserter.
 *
 * `CardComposer` is the seam: tests inject a stub; `chromium.ts` is the default.
 * `cardHtml` builds a self-contained HTML document with @font-face data: URLs
 * and [data-field] attributes on every text element so the Chromium composer can
 * measure overflow. No external requests, no system fonts.
 */

import { imageDimensions } from '../bytes';

/** The compose block declared in a format preset's YAML. */
export interface ComposeBlock {
    engine: 'text-card';
    safeArea: number;
    headlineMinPx: number;
    bodyMinPx: number;
    illustrationHeight: number;
    palette: { background: string; text: string; accent: string };
    fonts: { headline: string; body: string };
}

/** The full input to one compose call. */
export interface CardInput {
    headline: string;
    points: string[];
    role: string;
    compose: ComposeBlock;
    width: number;
    height: number;
    /** Raw provider illustration, if available; absent on the pre-spend probe. */
    illustration?: { bytes: Uint8Array; mime: string };
    daily?: { focalBounds?: unknown; emblem?: string };
}

/** Injectable seam: compose one card PNG from the input. */
export interface CardComposer {
    compose(input: CardInput): Promise<Uint8Array>;
}

/**
 * R4 — check every character of headline and points against the font's cmap.
 * Whitespace and line breaks are exempt. Throws loud on the first uncovered
 * character, naming the field, the code point (U+HHHH form), and the glyph char.
 *
 * @param input  The card input whose text is checked.
 * @param fonts  Map from font filename → coverage predicate. Keys must include
 *               `compose.fonts.headline` and `compose.fonts.body`.
 */
export function assertCoverage(input: CardInput, fonts: Map<string, (cp: number) => boolean>): void {
    const headlineCover = fonts.get(input.compose.fonts.headline);
    const bodyCover = fonts.get(input.compose.fonts.body);

    if (headlineCover === undefined) {
        throw new Error(`compose: headline font '${input.compose.fonts.headline}' not loaded`);
    }
    if (bodyCover === undefined) {
        throw new Error(`compose: body font '${input.compose.fonts.body}' not loaded`);
    }

    const checkField = (text: string, fieldName: string, covers: (cp: number) => boolean): void => {
        for (const ch of text) {
            const cp = ch.codePointAt(0);
            if (cp === undefined) continue;
            // Exempt whitespace and newlines (U+0000–U+0020, U+00A0, U+2000–U+200F, etc.)
            if (cp <= 0x20 || cp === 0xa0 || (cp >= 0x2000 && cp <= 0x200f) || cp === 0x3000) {
                continue;
            }
            if (!covers(cp)) {
                const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
                const fontName = fieldName.startsWith('points')
                    ? input.compose.fonts.body
                    : input.compose.fonts.headline;
                throw new Error(`compose: ${fieldName} has ${hex} '${ch}' not covered by ${fontName}`);
            }
        }
    };

    checkField(input.headline, 'headline', headlineCover);
    for (const [i, point] of input.points.entries()) {
        checkField(point, `points[${i}]`, bodyCover);
    }
}

/** One named segment that contributed to the composed prompt, for source-naming. */
export interface TextFreeSource {
    source: string;
    text: string;
}

/**
 * Task 0181 (F616 R1) — a compose format's illustration prompt must stay
 * text-free: no Han character anywhere, and never the headline or any point as
 * a literal substring (trimmed, length >= 2, so Latin-script card copy is
 * caught too). Numerals and ordinary Latin words are fine: the negative prompt
 * tells the model what to draw, not what it may contain.
 *
 * `sources` are checked in call order so a violation is attributed to the
 * offending contributor (template, style preset, extra, a named var); when no
 * single segment explains the hit, the composed `prompt` itself is named.
 * Call this BEFORE any font IO, compose, or provider spend.
 */
export function assertTextFreePrompt(
    prompt: string,
    copy: { headline: string; points: string[] },
    sources: TextFreeSource[],
): void {
    const hit = (text: string): string | null => {
        const headline = copy.headline.trim();
        if (headline.length >= 2 && text.includes(headline)) return `the headline '${headline}'`;
        for (const point of copy.points) {
            const trimmed = point.trim();
            if (trimmed.length >= 2 && text.includes(trimmed)) return `point '${trimmed}'`;
        }
        const han = /\p{Script=Han}/u.exec(text);
        if (han !== null) {
            const cp = (han[0]?.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
            return `Han character '${han[0]}' (U+${cp})`;
        }
        return null;
    };
    const fail = (source: string, what: string): never => {
        throw new Error(
            `compose: the illustration prompt must stay text-free — ${source} contributes ${what} (card copy is typeset, never prompted)`,
        );
    };
    for (const { source, text } of sources) {
        const what = hit(text);
        if (what !== null) fail(source, what);
    }
    const what = hit(prompt);
    if (what !== null) fail('the composed prompt', what);
}

// A daily portrait is object-fit:cover in a 1080x880 band. Shift the
// vertical crop to clear the emblem and lower edge without stretching it.
export function dailyCardFrame(width: number, height: number, bounds?: unknown) {
    const box = (bounds === undefined ? { x: 0.08, y: 0.25, width: 0.84, height: 0.5 } : bounds) as {
        x: number;
        y: number;
        width: number;
        height: number;
    };
    if (
        !box ||
        ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
        box.x < 0 ||
        box.y < 0 ||
        box.width <= 0 ||
        box.height <= 0 ||
        box.x + box.width > 1 ||
        box.y + box.height > 1
    )
        throw new Error('daily card focal bounds must be a normalized rectangle');
    const scale = Math.max(1080 / width, 880 / height);
    const w = width * scale;
    const h = height * scale;
    const x = (1080 - w) / 2 + box.x * w;
    const top = box.y * h;
    const min = Math.max(0, top + box.height * h - 864);
    const max = Math.min(h - 880, top - 112);
    if (min > max || x < 0 || x + box.width * w > 1080)
        throw new Error('daily card focal region blocked by crop or emblem. Reframe the subject in the middle half.');
    const cut = Math.min(max, Math.max(min, (h - 880) / 2));
    return {
        x,
        y: top - cut,
        width: box.width * w,
        height: box.height * h,
        position: h > 880 ? (100 * cut) / (h - 880) : 50,
    };
}

/**
 * Build the self-contained HTML card document.
 *
 * Layout: illustration band (top, `object-fit: cover`) + text panel (below).
 * All text is in fixed px inside the safe-area inset. @font-face references fonts
 * by the URLs in `fontUrls` (data: URLs, local file:// URLs, or route URLs).
 *
 * Fit rule for headline: starts at `headlineMinPx * 1.5`, steps down 4px until
 * it fits the safe-area width, never below `headlineMinPx`. Bullets use `bodyMinPx`.
 *
 * @param input     Card input.
 * @param fontUrls  Map from font filename → URL string (any scheme accepted by the browser).
 */
export function cardHtml(input: CardInput, fontUrls: Map<string, string>): string {
    const { compose: cfg, width, height, illustration } = input;
    const { safeArea, headlineMinPx, bodyMinPx, illustrationHeight, palette } = cfg;

    const headlineFont = fontUrls.get(cfg.fonts.headline) ?? '';
    const bodyFont = fontUrls.get(cfg.fonts.body) ?? '';

    // Headline starts at 1.5x the minimum and steps down by 4px.
    const headlineStartPx = headlineMinPx * 1.5;

    const textPanelHeight = height - illustrationHeight;
    const safeWidth = width - safeArea * 2;

    const illustrationSrc = illustration
        ? `data:${illustration.mime};base64,${Buffer.from(illustration.bytes).toString('base64')}`
        : '';

    const raw = illustration && input.daily ? imageDimensions(illustration.bytes) : undefined;
    if (raw === null) throw new Error('daily card needs a measurable illustration');
    const frame = input.daily
        ? dailyCardFrame(raw?.width ?? 1080, raw?.height ?? 1440, input.daily.focalBounds)
        : undefined;
    const dailyCss = frame
        ? `
.illustration-band img { object-position: 50% ${frame.position}%; }
.headline { word-break: keep-all; white-space: nowrap !important; border-bottom-color: #38BDF8; }
.show-emblem { position:absolute; right:24px; top:16px; width:80px; height:80px; padding:8px; background: #0A1424; border-radius:18px; }
`
        : '';
    const pointsHtml = input.points
        .map(
            (pt, i) =>
                `<div class="point" data-field="points[${i}]" style="font-size:${bodyMinPx}px;">${escHtml(pt)}</div>`,
        )
        .join('\n');

    return `<!DOCTYPE html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<style>
@font-face {
  font-family: 'NotoSansSC-Bold';
  src: url('${headlineFont}') format('opentype');
  font-weight: bold;
  font-style: normal;
}
@font-face {
  font-family: 'NotoSansSC-Regular';
  src: url('${bodyFont}') format('opentype');
  font-weight: normal;
  font-style: normal;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: ${width}px;
  height: ${height}px;
  overflow: hidden;
  background: ${palette.background};
}
.card {
  width: ${width}px;
  height: ${height}px;
  display: flex;
  flex-direction: column;
  background: ${palette.background};
}
.illustration-band {
  width: ${width}px;
  height: ${illustrationHeight}px;
  flex-shrink: 0;
  overflow: hidden;
  background: ${palette.background};
}
.illustration-band img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.text-panel {
  width: ${width}px;
  height: ${textPanelHeight}px;
  flex-shrink: 0;
  padding: ${safeArea}px;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  overflow: hidden;
  background: ${palette.background};
  border-top: 8px solid ${palette.accent};
}
.headline {
  font-family: 'NotoSansSC-Bold', sans-serif;
  font-weight: bold;
  color: ${palette.text};
  line-height: 1.3;
  margin-bottom: ${Math.round(safeArea / 2)}px;
  padding-bottom: 12px;
  border-bottom: 4px solid ${palette.accent};
  word-break: break-all;
  white-space: normal;
  /* font-size is set inline with JS fit-step */
  font-size: ${headlineStartPx}px;
}
.points-container {
  display: flex;
  flex-direction: column;
  gap: ${Math.round(bodyMinPx * 0.55)}px;
}
.point {
  font-family: 'NotoSansSC-Regular', sans-serif;
  font-weight: normal;
  color: ${palette.text};
  line-height: 1.45;
  word-break: break-all;
  white-space: normal;
  padding-left: 28px;
  position: relative;
}
.point::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0.45em;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: ${palette.accent};
}
.safe-area-sentinel {
  position: absolute;
  top: ${illustrationHeight + safeArea}px;
  left: ${safeArea}px;
  width: ${safeWidth}px;
  height: ${textPanelHeight - safeArea * 2}px;
  pointer-events: none;
}
${dailyCss}</style>
</head>
<body>
<div class="card">
  <div class="illustration-band">
    ${illustrationSrc ? `<img src="${illustrationSrc}" alt="">` : `<div style="width:100%;height:100%;background:${palette.background};"></div>`}
  </div>
  ${input.daily?.emblem ? `<img class="show-emblem" src="data:image/svg+xml;base64,${input.daily.emblem}" alt="">` : ''}<div class="text-panel" id="text-panel">
    <div class="headline" data-field="headline" id="headline">${escHtml(input.headline)}</div>
    <div class="points-container">
      ${pointsHtml}
    </div>
  </div>
</div>
<div class="safe-area-sentinel" id="safe-area-sentinel"></div>
<script>
(function () {
  // Step headline font down from start until it fits, never below floor.
  var headline = document.getElementById('headline');
  var panel = document.getElementById('text-panel');
  var headlineMinPx = ${headlineMinPx};
  var headlineStartPx = ${headlineStartPx};
  var safeWidth = ${safeWidth};
  var size = headlineStartPx;
  // Measure UNWRAPPED: the headline is white-space:normal + word-break:break-all, so a headline
  // wider than the safe area wraps instead of overflowing — scrollWidth then equals the container
  // width and the width check below never fired, leaving the fit loop at its start size. A 10-char
  // cover headline (96px x 10 = 960px > 936px safe width) wrapped to two lines, pushed the points
  // block past the safe bottom, and the composer refused every retry because the remediation only
  // shortens points (2026-10-19 run: points[1], points[2] overflowed, xhs-render failed, the whole
  // episode stayed unpublished). nowrap makes scrollWidth the real single-line width, so the loop
  // shrinks the font until the headline fits on one line.
  headline.style.whiteSpace = 'nowrap';
  // The vertical budget is SHARED with the points block: measuring only the headline let a 4-bullet
  // card overflow by ~30px, and the only remediation rewritable in stderr is a points rewrite — so
  // the trailing bullet was dropped on every 4-point card (2026-10-19: cards 02/03 shipped 3 of 4
  // planned points). The panel's own scrollHeight covers headline + margins + gaps + every point.
  while (size > headlineMinPx) {
    headline.style.fontSize = size + 'px';
    if (headline.scrollWidth <= safeWidth && panel.scrollHeight <= panel.clientHeight) break;
    size -= 4;
  }
  headline.style.fontSize = Math.max(size, headlineMinPx) + 'px';
  // Restore wrapping: at the floor size a genuinely too-long headline still wraps (and the composer
  // then refuses loudly) instead of overflowing the card horizontally.
  headline.style.whiteSpace = 'normal';
  // Points fit: a 4-bullet card whose Latin-heavy lines wrap past the fixed text panel used to
  // refuse at compose time even though its copy is frozen after the script plan (2026-12-24 card 04
  // stopped the series at points[3]). Step every point down together, with the bullet gap, until the
  // panel fits; stop at the readable floor so genuinely excessive copy is still refused loudly.
  var points = document.querySelectorAll('.point');
  var pointsContainer = document.querySelector('.points-container');
  var pointSize = ${bodyMinPx};
  var bodyFloorPx = ${Math.max(24, Math.round(bodyMinPx * 0.72))};
  while (panel.scrollHeight > panel.clientHeight && pointSize > bodyFloorPx) {
    pointSize = Math.max(bodyFloorPx, pointSize - 2);
    for (var p = 0; p < points.length; p++) points[p].style.fontSize = pointSize + 'px';
    if (pointsContainer) pointsContainer.style.gap = Math.round(pointSize * 0.55) + 'px';
  }
})();
</script>
</body>
</html>`;
}

function escHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
