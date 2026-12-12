/**
 * Task 0538 (R3, R4; AC2, AC3) — bounded lead og:image reference acquisition.
 *
 * Failure cases enumerated first before implementation:
 *  - disabled via KK_COVER_DISABLE_OG_REF=1 (zero network I/O)
 *  - missing / non-https / skipped aggregator hosts (zero network I/O)
 *  - page curl failure (including redirect-to-http refusal) & empty body
 *  - missing og:image or non-https-only og:image
 *  - image curl failure, wrong content-type, >5 MB oversize (exit 63 and streamed), bad/mismatched magic bytes
 *  - every miss leaves no ref or tmp file and logs exactly one `cover ref: miss (<reason>)` line
 *  - hit writes `<date>_07_cover_source-ref.{jpg,png}` named from magic bytes, logs `cover ref: hit <url>`
 *  - override and cached hits skip network I/O and log their respective lines
 *  - filesystem failure AFTER a validated download (coverDir not creatable, tmp file unreadable,
 *    rename refused) -> typed miss (`write-failed`), never a throw: the stage's caller invokes
 *    acquisition outside its render try/catch, so a throw here would cost the day its cover
 *    instead of degrading to the pinned text-only render
 */
import { describe, expect, it, spyOn } from 'bun:test';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    acquireLeadReference,
    COVER_REF_INSTRUCTION,
    type CurlResult,
    type CurlRunner,
    extractOgImageUrl,
} from '../scripts/cover-reference.ts';

const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const ARTICLE_URL = 'https://arstechnica.com/ai/2026/12/lead-story/';
const OG_IMAGE_URL = 'https://cdn.arstechnica.net/wp-content/uploads/2026/12/hero.jpg';
const HTML_WITH_OG = `<html><head><meta property="og:image" content="${OG_IMAGE_URL}"></head></html>`;

function withTempDir<T>(fn: (dir: string) => T): T {
    const dir = mkdtempSync(join(tmpdir(), 'kk-cover-ref-'));
    try {
        return fn(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function captureErrors<T>(fn: () => T): { result: T; lines: string[] } {
    const lines: string[] = [];
    const spy = spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(' '));
    });
    try {
        return { result: fn(), lines };
    } finally {
        spy.mockRestore();
    }
}

function outputPathArg(args: string[]): string {
    const idx = args.indexOf('-o');
    return idx >= 0 ? (args[idx + 1] ?? '') : '';
}

function twoStepCurl(
    pageResult: CurlResult,
    imageHandler?: (outPath: string, args: string[]) => CurlResult,
): { calls: string[][]; runner: CurlRunner } {
    const calls: string[][] = [];
    const runner: CurlRunner = (args) => {
        calls.push(args);
        if (calls.length === 1) return pageResult;
        if (!imageHandler) throw new Error('unexpected second curl call');
        return imageHandler(outputPathArg(args), args);
    };
    return { calls, runner };
}

describe('extractOgImageUrl (0538 R3)', () => {
    it('extracts https og:image, og:image:secure_url, and twitter:image in either attribute order', () => {
        expect(
            extractOgImageUrl(
                '<meta property="og:image" content="https://cdn.example.com/a.jpg">',
                'https://example.com/post',
            ),
        ).toBe('https://cdn.example.com/a.jpg');
        expect(
            extractOgImageUrl(
                '<meta content="https://cdn.example.com/b.png" property="og:image:secure_url">',
                'https://example.com/post',
            ),
        ).toBe('https://cdn.example.com/b.png');
        expect(
            extractOgImageUrl(
                '<meta name="twitter:image" content="/assets/hero.jpg?w=1200&amp;q=80">',
                'https://example.com/post',
            ),
        ).toBe('https://example.com/assets/hero.jpg?w=1200&q=80');
    });

    it('rejects non-https and invalid URLs, advancing to a later https candidate when present', () => {
        expect(
            extractOgImageUrl(
                '<meta property="og:image" content="http://insecure.example.com/a.jpg">',
                'https://example.com/post',
            ),
        ).toBeNull();
        expect(
            extractOgImageUrl('<meta property="og:image" content="javascript:alert(1)">', 'https://example.com/post'),
        ).toBeNull();
        expect(
            extractOgImageUrl(
                [
                    '<meta property="og:image" content="http://insecure.example.com/a.jpg">',
                    '<meta property="og:image:secure_url" content="https://secure.example.com/a.jpg">',
                ].join('\n'),
                'https://example.com/post',
            ),
        ).toBe('https://secure.example.com/a.jpg');
    });

    it('returns null when no og/twitter image meta tag is present', () => {
        expect(extractOgImageUrl('<html><head><title>Plain</title></head></html>', ARTICLE_URL)).toBeNull();
    });
});

describe('acquireLeadReference — failure cases (0538 AC3)', () => {
    it('returns miss (disabled) when KK_COVER_DISABLE_OG_REF=1 without network I/O', () => {
        withTempDir((dir) => {
            const override = join(dir, 'override.jpg');
            writeFileSync(override, JPEG_HEADER);
            let called = false;
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    overrides: [override],
                    env: { KK_COVER_DISABLE_OG_REF: '1' },
                    curl: () => {
                        called = true;
                        return { status: 0, stdout: '', stderr: '' };
                    },
                }),
            );
            expect(called).toBe(false);
            expect(result).toEqual({ path: null, reason: 'disabled' });
            expect(lines).toEqual(['cover ref: miss (disabled)']);
        });
    });

    it('returns distinct misses for no-source, non-https, and skip-host without spawning curl', () => {
        const cases: Array<[string, string | undefined, string]> = [
            ['empty source', '', 'no-source'],
            ['missing source', undefined, 'no-source'],
            ['http source', 'http://example.com/story', 'non-https'],
            ['invalid url', 'not-a-url', 'non-https'],
            ['google news', 'https://news.google.com/rss/articles/abc', 'skip-host'],
            ['youtube subdomain', 'https://www.youtube.com/watch?v=abc', 'skip-host'],
            ['youtu.be', 'https://youtu.be/abc', 'skip-host'],
            ['hacker news', 'https://news.ycombinator.com/item?id=123', 'skip-host'],
        ];
        for (const [label, sourceUri, expectedReason] of cases) {
            withTempDir((dir) => {
                let called = false;
                const { result, lines } = captureErrors(() =>
                    acquireLeadReference({
                        coverDir: dir,
                        runDate: '20261211',
                        sourceUri,
                        env: {},
                        curl: () => {
                            called = true;
                            return { status: 0, stdout: '', stderr: '' };
                        },
                    }),
                );
                expect(called, label).toBe(false);
                expect(result, label).toEqual({ path: null, reason: expectedReason });
                expect(lines, label).toEqual([`cover ref: miss (${expectedReason})`]);
                expect(readdirSync(dir), label).toEqual([]);
            });
        }
    });

    it('returns page-fetch on curl failure (including redirect-to-http) or empty page and passes strict https flags', () => {
        withTempDir((dir) => {
            const { calls, runner } = twoStepCurl({
                status: 1,
                stdout: '',
                stderr: 'curl: (1) Protocol "http" not supported',
            });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            expect(result).toEqual({ path: null, reason: 'page-fetch' });
            expect(lines).toEqual(['cover ref: miss (page-fetch)']);
            expect(calls).toHaveLength(1);
            expect(calls[0]).toEqual([
                '-fsSL',
                '--proto',
                '=https',
                '--proto-redir',
                '=https',
                '--max-redirs',
                '3',
                '--max-time',
                '5',
                '--max-filesize',
                '1048576',
                ARTICLE_URL,
            ]);
            expect(readdirSync(dir)).toEqual([]);
        });

        withTempDir((dir) => {
            const { runner } = twoStepCurl({ status: 0, stdout: '   ', stderr: '' });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            expect(result).toEqual({ path: null, reason: 'page-fetch' });
            expect(lines).toEqual(['cover ref: miss (page-fetch)']);
        });
    });

    it('returns no-og-image when HTML has no og:image or only a non-https og:image', () => {
        const pages = [
            ['no og tag', '<html><head><title>No image</title></head></html>'],
            [
                'http og url',
                '<html><head><meta property="og:image" content="http://cdn.example.com/a.jpg"></head></html>',
            ],
        ] as const;
        for (const [label, html] of pages) {
            withTempDir((dir) => {
                const { calls, runner } = twoStepCurl({ status: 0, stdout: html, stderr: '' });
                const { result, lines } = captureErrors(() =>
                    acquireLeadReference({
                        coverDir: dir,
                        runDate: '20261211',
                        sourceUri: ARTICLE_URL,
                        env: {},
                        curl: runner,
                    }),
                );
                expect(calls, label).toHaveLength(1);
                expect(result, label).toEqual({ path: null, reason: 'no-og-image' });
                expect(lines, label).toEqual(['cover ref: miss (no-og-image)']);
                expect(readdirSync(dir), label).toEqual([]);
            });
        }
    });

    it('returns image-fetch on image curl error (e.g. redirect-to-http) and cleans up any temp file', () => {
        withTempDir((dir) => {
            const { calls, runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                writeFileSync(outPath, 'partial');
                return { status: 1, stdout: '', stderr: 'curl: (1) Protocol "http" not supported' };
            });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            expect(result).toEqual({ path: null, reason: 'image-fetch' });
            expect(lines).toEqual(['cover ref: miss (image-fetch)']);
            expect(calls).toHaveLength(2);
            expect(calls[1]?.slice(0, 11)).toEqual([
                '-fsSL',
                '--proto',
                '=https',
                '--proto-redir',
                '=https',
                '--max-redirs',
                '3',
                '--max-time',
                '5',
                '--max-filesize',
                '5242880',
            ]);
            expect(readdirSync(dir)).toEqual([]);
        });
    });

    it('returns content-type when the response is not image/jpeg or image/png and removes tmp', () => {
        withTempDir((dir) => {
            const { runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                writeFileSync(outPath, JPEG_HEADER);
                return { status: 0, stdout: 'image/webp', stderr: '' };
            });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            expect(result).toEqual({ path: null, reason: 'content-type' });
            expect(lines).toEqual(['cover ref: miss (content-type)']);
            expect(readdirSync(dir)).toEqual([]);
        });
    });

    it('returns too-large on curl exit 63 and on streamed body > 5 MB and removes tmp', () => {
        withTempDir((dir) => {
            const { runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                writeFileSync(outPath, 'partial');
                return { status: 63, stdout: '', stderr: 'Maximum file size exceeded' };
            });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            expect(result).toEqual({ path: null, reason: 'too-large' });
            expect(lines).toEqual(['cover ref: miss (too-large)']);
            expect(readdirSync(dir)).toEqual([]);
        });

        withTempDir((dir) => {
            const { runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                const big = Buffer.alloc(5 * 1024 * 1024 + 1);
                JPEG_HEADER.copy(big);
                writeFileSync(outPath, big);
                return { status: 0, stdout: 'image/jpeg', stderr: '' };
            });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            expect(result).toEqual({ path: null, reason: 'too-large' });
            expect(lines).toEqual(['cover ref: miss (too-large)']);
            expect(readdirSync(dir)).toEqual([]);
        });
    });

    it('returns bad-magic when HTML or mismatched image bytes are served as image/jpeg or image/png', () => {
        const cases: Array<[string, Buffer, string]> = [
            ['html as jpeg', Buffer.from('<!doctype html><html>blocked</html>'), 'image/jpeg'],
            ['png bytes as jpeg', PNG_HEADER, 'image/jpeg'],
            ['jpeg bytes as png', JPEG_HEADER, 'image/png'],
            ['empty file', Buffer.alloc(0), 'image/jpeg'],
        ];
        for (const [label, body, contentType] of cases) {
            withTempDir((dir) => {
                const { runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                    writeFileSync(outPath, body);
                    return { status: 0, stdout: contentType, stderr: '' };
                });
                const { result, lines } = captureErrors(() =>
                    acquireLeadReference({
                        coverDir: dir,
                        runDate: '20261211',
                        sourceUri: ARTICLE_URL,
                        env: {},
                        curl: runner,
                    }),
                );
                expect(result, label).toEqual({ path: null, reason: 'bad-magic' });
                expect(lines, label).toEqual(['cover ref: miss (bad-magic)']);
                expect(readdirSync(dir), label).toEqual([]);
            });
        }
    });
});

describe('acquireLeadReference — hit, override, cached, and default curl runner (0538 AC2)', () => {
    it('returns override without network I/O when an operator referenceImages file exists', () => {
        withTempDir((dir) => {
            const localRef = join(dir, 'custom.jpg');
            writeFileSync(localRef, JPEG_HEADER);
            let called = false;
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: join(dir, '23-cover'),
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    overrides: [join(dir, 'missing.jpg'), localRef],
                    env: {},
                    curl: () => {
                        called = true;
                        return { status: 0, stdout: '', stderr: '' };
                    },
                }),
            );
            expect(called).toBe(false);
            expect(result).toEqual({ path: localRef, reason: 'override' });
            expect(lines).toEqual([`cover ref: override ${localRef}`]);
        });
    });

    it('reuses cached <date>_07_cover_source-ref.{jpg,png} without network I/O', () => {
        withTempDir((dir) => {
            const cached = join(dir, '20261211_07_cover_source-ref.png');
            writeFileSync(cached, PNG_HEADER);
            let called = false;
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: () => {
                        called = true;
                        return { status: 0, stdout: '', stderr: '' };
                    },
                }),
            );
            expect(called).toBe(false);
            expect(result).toEqual({ path: cached, reason: 'cached' });
            expect(lines).toEqual([`cover ref: cached ${cached}`]);
        });
    });

    it('writes <date>_07_cover_source-ref.jpg on JPEG hit and names extension from magic bytes, not URL', () => {
        withTempDir((dir) => {
            const coverDir = join(dir, '23-cover');
            const { runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                writeFileSync(outPath, JPEG_HEADER);
                return { status: 0, stdout: 'image/jpeg; charset=binary', stderr: '' };
            });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            const expectedPath = join(coverDir, '20261211_07_cover_source-ref.jpg');
            expect(result).toEqual({ path: expectedPath, url: OG_IMAGE_URL, reason: 'hit' });
            expect(lines).toEqual([`cover ref: hit ${OG_IMAGE_URL}`]);
            expect(existsSync(expectedPath)).toBe(true);
            expect(readFileSync(expectedPath)).toEqual(JPEG_HEADER);
            expect(readdirSync(coverDir)).toEqual(['20261211_07_cover_source-ref.jpg']);
        });

        // URL ends in .jpg, but server serves valid image/png with PNG magic bytes → saved as .png.
        withTempDir((dir) => {
            const { runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                writeFileSync(outPath, PNG_HEADER);
                return { status: 0, stdout: 'IMAGE/PNG', stderr: '' };
            });
            const { result, lines } = captureErrors(() =>
                acquireLeadReference({
                    coverDir: dir,
                    runDate: '20261211',
                    sourceUri: ARTICLE_URL,
                    env: {},
                    curl: runner,
                }),
            );
            const expectedPath = join(dir, '20261211_07_cover_source-ref.png');
            expect(result).toEqual({ path: expectedPath, url: OG_IMAGE_URL, reason: 'hit' });
            expect(lines).toEqual([`cover ref: hit ${OG_IMAGE_URL}`]);
            expect(existsSync(expectedPath)).toBe(true);
        });
    });

    it('uses the default curl subprocess runner when no curl override is injected', () => {
        withTempDir((dir) => {
            const bin = join(dir, 'bin');
            const coverDir = join(dir, '23-cover');
            mkdirSync(bin, { recursive: true });
            const fakeCurl = join(bin, 'curl');
            writeFileSync(
                fakeCurl,
                [
                    '#!/usr/bin/env bun',
                    "const fs = require('node:fs');",
                    'const args = process.argv.slice(2);',
                    "const outIdx = args.indexOf('-o');",
                    'if (outIdx === -1) {',
                    `    process.stdout.write(${JSON.stringify(HTML_WITH_OG)});`,
                    '} else {',
                    '    fs.writeFileSync(args[outIdx + 1], Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));',
                    "    process.stdout.write('image/jpeg');",
                    '}',
                    '',
                ].join('\n'),
            );
            chmodSync(fakeCurl, 0o755);
            const origPath = process.env.PATH;
            process.env.PATH = `${bin}:${origPath ?? ''}`;
            try {
                const { result, lines } = captureErrors(() =>
                    acquireLeadReference({ coverDir, runDate: '20261211', sourceUri: ARTICLE_URL, env: {} }),
                );
                expect(result.reason).toBe('hit');
                expect(result.path).toBe(join(coverDir, '20261211_07_cover_source-ref.jpg'));
                expect(lines).toEqual([`cover ref: hit ${OG_IMAGE_URL}`]);
            } finally {
                process.env.PATH = origPath;
            }
        });
    });

    it('exports COVER_REF_INSTRUCTION covering subject/composition/mood, original editorial re-render, lower third, and no text/logos/watermarks/faces', () => {
        expect(COVER_REF_INSTRUCTION).toContain('reference');
        expect(COVER_REF_INSTRUCTION).toContain('composition');
        expect(COVER_REF_INSTRUCTION).toContain('editorial');
        expect(COVER_REF_INSTRUCTION).toContain('watermarks');
        expect(COVER_REF_INSTRUCTION).toContain('lower third');
        expect(COVER_REF_INSTRUCTION).toContain('no text');
        expect(COVER_REF_INSTRUCTION).toContain('logos');
        expect(COVER_REF_INSTRUCTION).toContain('faces');
    });

    // ── filesystem failure after a validated download: typed miss, never a throw ──
    // The caller runs acquisition outside its render try/catch, so any throw here costs the
    // day its cover instead of degrading to the pinned text-only render.
    describe('write failure after a validated download', () => {
        const downloadRunner = (): CurlRunner =>
            twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                writeFileSync(outPath, JPEG_HEADER);
                return { status: 0, stdout: 'image/jpeg', stderr: '' };
            }).runner;

        it('coverDir cannot be created (a file occupies the path) -> miss(write-failed), no throw', () => {
            withTempDir((dir) => {
                const coverDir = join(dir, '23-cover');
                writeFileSync(coverDir, 'not a directory');
                const { result, lines } = captureErrors(() =>
                    acquireLeadReference({
                        coverDir,
                        runDate: '20261211',
                        sourceUri: ARTICLE_URL,
                        env: {},
                        curl: downloadRunner(),
                    }),
                );
                expect(result).toEqual({ path: null, reason: 'write-failed' });
                expect(lines).toEqual(['cover ref: miss (write-failed)']);
                expect(readFileSync(coverDir, 'utf8')).toBe('not a directory');
            });
        });

        it('rename refused (destination is a non-empty directory) -> miss(write-failed), tmp file removed', () => {
            withTempDir((dir) => {
                const coverDir = join(dir, '23-cover');
                // A directory at the .jpg destination makes renameSync(file -> dir) fail with EISDIR/ENOTEMPTY.
                mkdirSync(join(coverDir, '20261211_07_cover_source-ref.jpg'), { recursive: true });
                writeFileSync(join(coverDir, '20261211_07_cover_source-ref.jpg', 'keep'), 'x');
                const { result, lines } = captureErrors(() =>
                    acquireLeadReference({
                        coverDir,
                        runDate: '20261211',
                        sourceUri: ARTICLE_URL,
                        env: {},
                        curl: downloadRunner(),
                    }),
                );
                expect(result).toEqual({ path: null, reason: 'write-failed' });
                expect(lines).toEqual(['cover ref: miss (write-failed)']);
                expect(readdirSync(coverDir)).toEqual(['20261211_07_cover_source-ref.jpg']);
                expect(readdirSync(join(coverDir, '20261211_07_cover_source-ref.jpg'))).toEqual(['keep']);
            });
        });

        it('tmp file vanishes between download and validation -> miss(image-fetch), no throw', () => {
            withTempDir((dir) => {
                const coverDir = join(dir, '23-cover');
                // The isFile guard (not statSync) owns this case, so it resolves as image-fetch, not
                // write-failed — either way a typed miss, never a throw.
                const { runner } = twoStepCurl({ status: 0, stdout: HTML_WITH_OG, stderr: '' }, (outPath) => {
                    writeFileSync(outPath, JPEG_HEADER);
                    rmSync(outPath);
                    return { status: 0, stdout: 'image/jpeg', stderr: '' };
                });
                const { result, lines } = captureErrors(() =>
                    acquireLeadReference({
                        coverDir,
                        runDate: '20261211',
                        sourceUri: ARTICLE_URL,
                        env: {},
                        curl: runner,
                    }),
                );
                expect(result).toEqual({ path: null, reason: 'image-fetch' });
                expect(lines).toEqual(['cover ref: miss (image-fetch)']);
                expect(readdirSync(coverDir)).toEqual([]);
            });
        });
    });
});
