import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { failWith, metadataOf, readJson } from './kk-workflow-stages.ts';

type Data = Record<string, unknown>;
type Role = 'lead' | 'opener' | 'detail' | 'close';
interface Scene {
    key: string;
    role: Role;
    framing: string;
    subject: string;
    sourceIds: string[];
    sourceUri: string;
    evidenceDigest: string;
    change: string;
    uncertainty: string;
    object: string;
    action: string;
    relation: string;
    signature: string;
    blocked: boolean;
    reason: string;
    match?: string;
    reference?: Data;
}
interface Plan {
    version: 1;
    date: string;
    headline: string;
    history: string[];
    scenes: Scene[];
}
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const file = (dir: string, date: string) => join(dir, '23-cover', `${date}_07_scenes.json`);

function save(dir: string, plan: Plan) {
    const path = file(dir, plan.date);
    mkdirSync(join(dir, '23-cover'), { recursive: true });
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(plan, null, 2));
    renameSync(temp, path);
}

function sources(dir: string, date: string) {
    const docs = readJson(join(dir, '21-plan', `${date}_03_plan_plan.json`));
    const master = readJson(join(dir, '24-script', `${date}_08_script-write_plan.json`));
    const article = metadataOf(readJson(join(dir, '22-article', `${date}_06_article_content.json`)));
    const excluded = new Set(Array.isArray(article.excludedIds) ? article.excludedIds : []);
    for (const row of Array.isArray(master?.excluded) ? master.excluded : []) excluded.add(row?.id);
    const items = new Map<string, Data>();
    for (const item of Array.isArray(master?.items) ? master.items : [])
        if (text(item?.id)) items.set(text(item.id), item);
    const admitted = new Map<string, Data>();
    const rows = Array.isArray(docs) ? docs : metadataOf(docs).docs;
    for (const doc of Array.isArray(rows) ? rows : []) {
        const id = text(doc?.id);
        if (items.has(id) && !excluded.has(id))
            admitted.set(id, { id, title: text(doc.title), body: text(doc.body), sourceUri: text(doc.sourceUri) });
    }
    return { admitted, items, cover: master?.cover as Data | undefined };
}

// Seven previous calendar dates, newest first. A live run wins a same-date
// archive tie. An unrelated older directory cannot silently extend the window.
function history(dir: string, date: string) {
    const prior: Plan[] = [];
    const today = Date.parse(date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3T00:00:00Z'));
    if (!Number.isFinite(today)) return prior;
    for (let n = 1; n <= 7; n++) {
        const day = new Date(today - n * 86400000).toISOString().slice(0, 10).replaceAll('-', '');
        for (const base of ['..', '../_archive']) {
            const plan = readJson(file(join(dir, base, day), day));
            if (plan?.version === 1 && plan.date === day && Array.isArray(plan.scenes)) {
                prior.push(plan as unknown as Plan);
                break;
            }
        }
    }
    return prior;
}

// A small deterministic vocabulary. Changes to lighting alone cannot
// make the same visible interaction new. No inference about the news itself.
function normalize(value: string) {
    return value
        .toLowerCase()
        .replace(/film strip/g, 'filmstrip')
        .replace(/loudspeaker/g, 'speaker')
        .replace(/\b(?:goes into|enters?|entering|moves? into)\b/g, 'enter')
        .replace(/\b(?:splits?|splitting|divides?|dividing)\b/g, 'split')
        .replace(/\b(?:connects?|connecting|joins?|joining)\b/g, 'join')
        .replace(/\b(?:wires?|cables?)\b/g, 'cable')
        .replace(/\b(a|an|the|same|computer|of|to|with|is|on|and|glowing|amber|cyan|dark|bright|small|large)\b/g, ' ')
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
        .join(' ');
}

export function planScenes(
    dir: string,
    date: string,
    headline: string,
    subject: string,
    support: string[],
    cards: Data[],
) {
    const { admitted, items, cover } = sources(dir, date);
    const prior = history(dir, date);
    const scenes: Scene[] = [];
    const previous = readJson(file(dir, date));
    const add = (key: string, role: Role, scene: string, ids: string[], raw: unknown) => {
        const visual = raw as Data | undefined;
        const docs = ids.map((id) => admitted.get(id));
        const evidenceDigest = digest(docs);
        const change = text(visual?.change) || text(docs[0]?.title) || text(docs[0]?.body).slice(0, 160);
        const facts = docs.map((doc) => [doc?.title, doc?.body].join('\n'));
        // Legacy plans carry a single subject. Retain it as the relation when
        // the writer supplied no explicit action, without inventing a fact.
        const parts = scene.match(/^(.+?)\s+(enters?|splits?|divides?|joins?|aligns?|connects?|\w+ing)\s+(.+)$/i);
        const object = text(visual?.object) || parts?.[1] || scene;
        const action = text(visual?.action) || parts?.[2] || 'unspecified';
        const relation = text(visual?.relation) || parts?.[3] || scene;
        const signature = [object, action, relation].map(normalize).join('|');
        const same = (row: Scene) =>
            row && (row.signature === signature || normalize(text(row.subject)) === normalize(scene));
        const sibling = scenes.find(same);
        const recent = prior.find((plan) => plan.scenes.some(same));
        const old = recent?.scenes.find(same);
        let reason = prior.length ? 'distinct' : 'cold-start';
        let blocked = false;
        if (!ids.length || docs.some((doc) => !doc)) {
            reason = 'source-removed';
            blocked = true;
        } else if (!change || !facts.some((fact) => fact.includes(change))) {
            reason = 'unsupported-change';
            blocked = true;
        } else if (sibling) {
            if (
                role === 'detail' &&
                (!sibling.sourceIds.some((id) => ids.includes(id)) ||
                    scenes.some((row) => row.role === 'detail' && same(row)))
            ) {
                reason = 'repeat-series';
                blocked = true;
            } else {
                reason = 'role-reprise';
                blocked = sibling.blocked;
            }
        } else if (old) {
            const followUp =
                visual?.followUpOf === recent?.date && change !== old.change && text(visual?.change) !== '';
            reason = followUp ? 'follow-up' : 'repeat-recent';
            blocked = !followUp;
        }
        const entry: Scene = {
            key,
            role,
            framing: {
                lead: 'upper-centre scene',
                opener: 'hero silhouette',
                detail: 'action and result',
                close: 'tight outcome detail',
            }[role],
            sourceIds: ids,
            sourceUri: text(docs[0]?.sourceUri),
            subject: scene,
            evidenceDigest,
            change,
            object,
            action,
            relation,
            signature,
            uncertainty: /称|传闻|尚未|待验证|可能|reported|rumou?r|alleged/i.test(facts.join(' '))
                ? 'unconfirmed'
                : 'attributed',
            reason,
            blocked,
            ...(sibling ? { match: `${date}/${sibling.key}` } : old ? { match: `${recent?.date}/${old.key}` } : {}),
        };
        if (role === 'lead' && Array.isArray(previous?.scenes)) {
            const before = previous.scenes[0];
            if (!blocked && before?.evidenceDigest === evidenceDigest && before.subject === scene && before.reference)
                entry.reference = before.reference;
        }
        scenes.push(entry);
    };
    if (subject) add('cover', 'lead', subject, support, cover?.visual);
    const firstId = text(cards.find((c) => c.itemId)?.itemId);
    for (const [index, card] of cards.entries()) {
        const role = card.role === 'cover' ? 'opener' : card.role === 'closing' ? 'close' : 'detail';
        const id = text(card.itemId) || firstId;
        const isLead = role !== 'detail' && subject !== '';
        const input = isLead ? cover : (items.get(id)?.card as Data | undefined);
        add(
            `card-${String(index + 1).padStart(2, '0')}`,
            role,
            text(card.subject),
            isLead ? support : [id],
            input?.visual,
        );
    }
    save(dir, { version: 1, date, headline, history: prior.map((plan) => plan.date), scenes });
}

export function requireScene(
    dir: string,
    date: string,
    key: string,
    subject: string,
    required: boolean,
    itemId?: string,
) {
    const path = file(dir, date);
    if (!required && !existsSync(path)) return undefined;
    const plan = readJson(path) as unknown as Plan | null;
    const scene = Array.isArray(plan?.scenes) ? plan.scenes.find((row) => row?.key === key) : undefined;
    if (
        !plan ||
        plan.date !== date ||
        plan.version !== 1 ||
        !scene ||
        !Array.isArray(scene.sourceIds) ||
        !scene.sourceIds.length
    )
        failWith(1, `scene missing: ${key}`);
    const { admitted } = sources(dir, date);
    const docs = scene.sourceIds.map((id) => admitted.get(id));
    if (docs.some((doc) => !doc)) failWith(1, `source-removed: ${key}`);
    if (scene.blocked) failWith(1, `${scene.reason}: ${key}`);
    if (scene.subject !== subject || digest(docs) !== scene.evidenceDigest || (itemId && scene.sourceIds[0] !== itemId))
        failWith(1, `scene evidence changed: ${key}`);
    return {
        scene,
        headline: plan.headline,
        reference: (reference: Data) => {
            scene.reference = { ...reference, sourceId: scene.sourceIds[0] };
            save(dir, plan);
        },
    };
}
