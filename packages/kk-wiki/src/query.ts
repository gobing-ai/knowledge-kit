import type { VaultIndex, VaultPageEntry } from './graph';

/**
 * `query` mechanics (task 0359, multilingual upgrade task 0479 / ADR-063): rank pages against a
 * prompt with a deterministic bilingual score (Latin words + CJK character bigrams).
 *
 * Title 3, tag 2, body 1 per matched term; ties break on path ascending. No provider call, no
 * embedding index.
 */

/** One ranked page. */
export interface QueryHit {
    path: string;
    title: string;
    excerpt: string;
    score: number;
    /** Source locators declared on this page, when present. */
    sources?: string[];
}

/** Extract deterministic lowercase terms for Latin words and CJK sequences (bigrams + unigram fallback). */
export function tokenizeQuery(prompt: string): string[] {
    const normalized = prompt.normalize('NFKC').toLowerCase();
    const out = new Set<string>();
    for (const word of normalized.match(/[a-z0-9]{2,}/g) ?? []) {
        out.add(word);
    }
    for (const seq of normalized.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu) ?? []) {
        if (seq.length === 1) {
            out.add(seq);
        } else {
            for (let i = 0; i < seq.length - 1; i += 1) {
                out.add(seq.slice(i, i + 2));
            }
        }
    }
    return [...out].sort();
}

function scoreOf(page: VaultPageEntry, terms_: string[]): number {
    const title = page.frontmatter.title.normalize('NFKC').toLowerCase();
    const tags = page.frontmatter.tags.join(' ').normalize('NFKC').toLowerCase();
    const body = page.body.normalize('NFKC').toLowerCase();
    let score = 0;
    for (const term of terms_) {
        if (title.includes(term)) score += 3;
        if (tags.includes(term)) score += 2;
        if (body.includes(term)) score += 1;
    }
    return score;
}

function excerptOf(page: VaultPageEntry, terms_: string[]): string {
    for (const line of page.body.split('\n')) {
        const text = line.trim();
        if (text === '' || text.startsWith('#')) continue;
        const lower = text.normalize('NFKC').toLowerCase();
        if (terms_.some((term) => lower.includes(term))) return text.slice(0, 200);
    }
    return page.body.trim().split('\n')[0]?.slice(0, 200) ?? '';
}

/** Rank pages against a prompt. An empty match set is an empty list, never an error. */
export function rankPages(index: VaultIndex, prompt: string, options: { limit?: number } = {}): QueryHit[] {
    const terms_ = tokenizeQuery(prompt);
    const hits: QueryHit[] = [];
    for (const page of index.pages) {
        const score = scoreOf(page, terms_);
        if (score === 0) continue;
        hits.push({
            path: page.path,
            title: page.frontmatter.title,
            excerpt: excerptOf(page, terms_),
            score,
            ...(page.frontmatter.sources.length > 0
                ? { sources: page.frontmatter.sources.map((ref) => ref.snapshotId ?? ref.uri) }
                : {}),
        });
    }
    return hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, options.limit ?? 10);
}
