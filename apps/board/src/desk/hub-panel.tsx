import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { type FormEvent, useId, useMemo, useState } from 'react';
import type { BoardClient } from '../shared/api';
import { ExternalJobsPanel } from '../shared/external-jobs-panel';
import type { DeskTemplateRow } from './client';
import { ContentPanel, type ContentPanelProps } from './content-panel';
import { isSafePublicUrl } from './publish-drawer-view';
import {
    captureRoute,
    DESK_JOB_WORKFLOWS,
    DESK_OUTPUT_TYPES,
    type DeskOutputType,
    type DeskViewItem,
    type NeedsAttentionCard,
    type NeedsAttentionSummary,
    OUTPUT_TYPE_ICONS,
    OUTPUT_TYPE_LABELS,
    parseRefs,
    stageOf,
} from './view';

/**
 * Hub & Pipeline — Needs Attention, Quick Capture, the Reference Inbox and the Multi-Format
 * Pipeline on one screen (0556 R2/R3; capture and inbox from 0514 R1-R3).
 *
 * Pure presentation over `view.ts` projections using DaisyUI v5 components (`card-border`, `status`,
 * `badge-soft`, `list`) while preserving every layout alignment and selector contract asserted by
 * `installed-board.test.ts`. The capture form resets ONLY when the shell reports success, so a
 * refused mutation never eats the operator's text.
 */

/** One collect-inbox candidate the operator can promote or attach. */
export interface InboxItem {
    id: string;
    title: string;
    source: string;
    /** The collected URL when the source has one; the promoted idea keeps it as its body. */
    canonicalUrl: string | null;
}

/** The built-in template hint, shown when the template catalog is unreadable or lists none. */
const TEMPLATE_HINTS: Record<DeskOutputType, string> = {
    article: 'H2 outline, key facts, references',
    image: 'visual brief, subject, composition',
    storyboard: 'logline, shots table, production notes',
    song: 'structure, lyrics, sound',
    podcast: 'cold open, segments, questions',
    video: 'concept, script, beats',
};

type AttentionTone = 'error' | 'warning' | 'primary' | 'success';

/** The computed Needs Attention cards in strip order; the GPU render panel and the Frozen Bundles card follow. */
const ATTENTION_CARDS: readonly {
    key: 'failedRuns' | 'pausedGates';
    label: string;
    tone: AttentionTone;
}[] = [
    { key: 'failedRuns', label: 'Failed Runs', tone: 'error' },
    { key: 'pausedGates', label: 'Paused Operator Gates', tone: 'warning' },
];

/** What the Hub needs from the shell: the Pipeline's props plus the Hub-only blocks. */
export interface HubPanelProps extends ContentPanelProps {
    /** Every active item (the inbox's promote/attach state reads the whole desk). */
    items: readonly DeskViewItem[];
    /** `null` until the item details have been read once: the strip then shows `…`, never a zero it has not counted. */
    attention: NeedsAttentionSummary | null;
    /** `null` while the inbox is still loading; `available: false` when the Collect store is absent. */
    inbox: { available: boolean; diagnostic?: string; items: InboxItem[] } | null;
    /** The capture templates `GET /api/desk/templates` lists, or `null` when it could not be read. */
    templates: readonly DeskTemplateRow[] | null;
    /** The Board client the shared external-jobs panel reads (a Board route, not a desk route, G866 R6). */
    boardClient: BoardClient;
    /** `true` when the idea was captured — the form only then clears itself. */
    onCreate: (input: { title: string; body: string; outputType: DeskOutputType }) => Promise<boolean>;
    onPromote: (item: InboxItem, outputType: DeskOutputType) => Promise<void>;
    onAttachRef: (ideaId: string, item: InboxItem) => Promise<void>;
}

/** The Hub & Pipeline tab. */
export function HubPanel(props: HubPanelProps) {
    const [outputType, setOutputType] = useState<DeskOutputType>('article');
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    // Expanded while the workbench is empty (nothing else to look at), collapsed once the operator
    // has their own ideas — the news pool must not dominate them (0514 R3). The DEFAULT follows the
    // settled data (items load asynchronously); an operator click then wins for the rest of the visit.
    const [inboxOverride, setInboxOverride] = useState<boolean | null>(null);
    const [inboxSearch, setInboxSearch] = useState('');
    const [inboxSource, setInboxSource] = useState('');
    const [attachTarget, setAttachTarget] = useState('');
    const inboxId = useId();

    // Idea-stage items are what a reference can attach to.
    const ideas = useMemo(() => props.items.filter((item) => stageOf(item) === 'idea'), [props.items]);
    const inboxOpen = inboxOverride ?? ideas.length === 0;

    const attachedRefs = useMemo(() => {
        const map = new Map<string, string[]>();
        for (const idea of ideas) {
            map.set(
                idea.id,
                parseRefs(idea.refsJson).flatMap((ref) => (ref.itemId === undefined ? [] : [ref.itemId])),
            );
        }
        return map;
    }, [ideas]);

    const sources = useMemo(
        () => [...new Set((props.inbox?.items ?? []).map((item) => item.source))].sort(),
        [props.inbox],
    );
    const inboxRows = useMemo(() => {
        const needle = inboxSearch.trim().toLowerCase();
        return (props.inbox?.items ?? []).filter(
            (item) =>
                (inboxSource === '' || item.source === inboxSource) &&
                (needle === '' ||
                    item.title.toLowerCase().includes(needle) ||
                    (item.canonicalUrl ?? '').toLowerCase().includes(needle)),
        );
    }, [props.inbox, inboxSearch, inboxSource]);

    const target = attachTarget !== '' ? attachTarget : (ideas[0]?.id ?? '');

    // A URL in the title box harvests through the server instead of creating an idea (0514 R1).
    const isUrl = captureRoute(title.trim()) === 'url';
    const templateNames = (props.templates ?? []).filter((row) => row.outputType === outputType).map((row) => row.name);
    const inboxCount = props.inbox?.items.length ?? 0;

    async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        if (title.trim() === '' && body.trim() === '') return;
        const ok = await props.onCreate({ title, body, outputType });
        if (!ok) return;
        setTitle('');
        setBody('');
    }

    return (
        <section aria-label="Hub & Pipeline" className="kk-desk-hub">
            <section aria-label="Needs attention" className="kk-desk-hero kk-desk-attention">
                {ATTENTION_CARDS.map(({ key, label, tone }) => (
                    <AttentionCard key={key} label={label} tone={tone} card={props.attention?.[key] ?? null} />
                ))}
                {/* The one shell-level mount of the GPU render panel (0556 R2); the A/V studio keeps its
                    own because it renders a different workflow set. */}
                <Card
                    variant="bordered"
                    className="card-border bg-base-100 shadow-sm kk-desk-attention-card is-primary"
                >
                    <CardBody>
                        <div className="kk-desk-attention-head">
                            <span className="status kk-desk-status-primary" aria-hidden="true" />
                            <span className="kk-desk-kpi-label">GPU renders in flight</span>
                        </div>
                        <div className="kk-desk-attention-jobs">
                            <ExternalJobsPanel client={props.boardClient} workflows={DESK_JOB_WORKFLOWS} />
                        </div>
                    </CardBody>
                </Card>
                <AttentionCard
                    label="Frozen Bundles Ready"
                    tone="success"
                    card={props.attention?.frozenReady ?? null}
                />
            </section>

            {/* Card chrome sits directly on the form so `.kk-desk-capture` stays flush with ModuleHeader. */}
            <form
                className="card card-border bg-base-100 shadow-sm kk-desk-capture"
                onSubmit={(event) => void submit(event)}
            >
                <div className="kk-desk-capture-head">
                    <h3 className="kk-desk-card-title">Quick Capture</h3>
                    <fieldset className="kk-desk-fieldset kk-desk-segment">
                        <legend className="sr-only">Output format</legend>
                        {DESK_OUTPUT_TYPES.map((type) => (
                            <Button
                                key={type}
                                // Inside the capture form: a format click must not submit.
                                type="button"
                                variant={outputType === type ? 'primary' : 'ghost'}
                                size="xs"
                                className={outputType === type ? '' : 'kk-desk-chip-idle'}
                                aria-pressed={outputType === type}
                                onClick={() => setOutputType(type)}
                            >
                                <span aria-hidden="true">{OUTPUT_TYPE_ICONS[type]}</span>
                                {OUTPUT_TYPE_LABELS[type]}
                            </Button>
                        ))}
                    </fieldset>
                </div>
                <select
                    className="input input-sm kk-desk-capture-select"
                    aria-label="Output type"
                    value={outputType}
                    onChange={(event) => setOutputType(event.target.value as DeskOutputType)}
                >
                    {DESK_OUTPUT_TYPES.map((type) => (
                        <option key={type} value={type}>
                            {OUTPUT_TYPE_LABELS[type]}
                        </option>
                    ))}
                </select>
                <input
                    className="input input-sm"
                    name="title"
                    placeholder="Idea, URL or quote…"
                    aria-label="New idea"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                />
                <input
                    className="input input-sm"
                    name="body"
                    placeholder="Notes (optional)"
                    aria-label="Idea notes"
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                />
                <Button type="submit" variant="primary" size="sm" disabled={props.disabled}>
                    Capture
                </Button>
                <p className="kk-desk-template-hint">
                    <Badge variant="primary" size="xs" className="badge-soft font-mono">
                        Template
                    </Badge>
                    <span>
                        {OUTPUT_TYPE_LABELS[outputType]} template:{' '}
                        {templateNames.length > 0 ? templateNames.join(' · ') : TEMPLATE_HINTS[outputType]}
                    </span>
                    {isUrl ? (
                        <Badge variant="success" size="xs" className="badge-soft" data-testid="capture-url-detected">
                            URL detected — harvests as a reference
                        </Badge>
                    ) : null}
                </p>
            </form>

            <section aria-label="Reference Inbox" className="kk-desk-ref-inbox">
                <button
                    type="button"
                    className="card card-border bg-base-100 shadow-sm kk-desk-inbox-toggle"
                    aria-expanded={inboxOpen}
                    aria-controls={inboxId}
                    data-testid="ref-inbox-toggle"
                    onClick={() => setInboxOverride(!inboxOpen)}
                >
                    <span className="kk-desk-inbox-title">
                        <span className="kk-desk-inbox-chevron" aria-hidden="true">
                            {inboxOpen ? '▾' : '▸'}
                        </span>
                        <span>Reference Inbox</span>
                        <Badge
                            variant={inboxCount > 0 ? 'primary' : 'neutral'}
                            size="xs"
                            className="badge-soft font-mono"
                        >
                            {inboxCount}
                        </Badge>
                    </span>
                    <span className="kk-desk-inbox-meta font-mono">
                        {inboxOpen ? 'Hide collected items' : 'Collect store · click to expand'}
                    </span>
                </button>
                {inboxOpen ? (
                    <div id={inboxId} className="kk-desk-inbox-body">
                        <div className="kk-desk-inbox-filters">
                            <input
                                className="input input-sm"
                                placeholder="Search references…"
                                aria-label="Search references"
                                value={inboxSearch}
                                onChange={(event) => setInboxSearch(event.target.value)}
                            />
                            <select
                                className="select select-sm"
                                aria-label="Reference source"
                                value={inboxSource}
                                onChange={(event) => setInboxSource(event.target.value)}
                            >
                                <option value="">All sources</option>
                                {sources.map((source) => (
                                    <option key={source} value={source}>
                                        {source}
                                    </option>
                                ))}
                            </select>
                        </div>
                        {props.inbox === null ? (
                            <p className="kk-desk-hint">Reading the Collect inbox…</p>
                        ) : props.inbox.available === false ? (
                            <EmptyState testId="inbox-unavailable">
                                {props.inbox.diagnostic ?? 'The Collect store is not available in this workspace.'}{' '}
                                Nothing can be promoted from here.
                            </EmptyState>
                        ) : inboxRows.length === 0 ? (
                            <EmptyState testId="inbox-empty">
                                Nothing new collected. `kk collect run` fills this inbox.
                            </EmptyState>
                        ) : (
                            <ul className="list kk-desk-inbox">
                                {inboxRows.map((item) => {
                                    const promoted = ideas.some(
                                        (idea) =>
                                            idea.title === item.title ||
                                            idea.body === (item.canonicalUrl ?? item.source),
                                    );
                                    const attached = [...attachedRefs.values()].some((ids) => ids.includes(item.id));
                                    const label = item.title === '' ? '(untitled)' : item.title;
                                    const href =
                                        item.canonicalUrl !== null && isSafePublicUrl(item.canonicalUrl)
                                            ? item.canonicalUrl
                                            : null;
                                    return (
                                        <li
                                            key={item.id}
                                            className="card card-border bg-base-100 shadow-sm kk-desk-inbox-row"
                                        >
                                            <strong className="kk-desk-inbox-item-title">
                                                {href === null ? (
                                                    label
                                                ) : (
                                                    <a
                                                        href={href}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="kk-desk-inbox-link"
                                                        title={href}
                                                    >
                                                        {label}
                                                    </a>
                                                )}
                                            </strong>
                                            <span className="kk-desk-inbox-badges">
                                                {item.source === '' ? null : (
                                                    <Badge variant="ghost" size="xs" className="font-mono">
                                                        {item.source}
                                                    </Badge>
                                                )}
                                                {promoted ? (
                                                    <Badge variant="success" size="xs" className="badge-soft">
                                                        promoted
                                                    </Badge>
                                                ) : null}
                                                {attached ? (
                                                    <Badge variant="info" size="xs" className="badge-soft">
                                                        attached
                                                    </Badge>
                                                ) : null}
                                            </span>
                                            <span className="kk-desk-inbox-actions">
                                                <Button
                                                    variant="primary"
                                                    size="xs"
                                                    disabled={props.disabled}
                                                    onClick={() => void props.onPromote(item, outputType)}
                                                >
                                                    Promote to Idea
                                                </Button>
                                                {ideas.length > 0 ? (
                                                    <span className="kk-desk-attach">
                                                        <select
                                                            className="select select-xs kk-desk-attach-select"
                                                            aria-label={`Attach target for ${item.title}`}
                                                            value={target}
                                                            onChange={(event) => setAttachTarget(event.target.value)}
                                                        >
                                                            {ideas.map((idea) => (
                                                                <option key={idea.id} value={idea.id}>
                                                                    {idea.title === '' ? '(untitled)' : idea.title}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <Button
                                                            variant="outline"
                                                            size="xs"
                                                            disabled={props.disabled || target === ''}
                                                            onClick={() => void props.onAttachRef(target, item)}
                                                        >
                                                            Attach Ref
                                                        </Button>
                                                    </span>
                                                ) : null}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                ) : null}
            </section>

            <ContentPanel {...props} />
        </section>
    );
}

/** One computed Needs Attention card: the count, its first entries, and where the card leads.
 * `card === null` means the runs have not been read yet: the count is unknown, not zero. A card no
 * producer records yet prints an em dash instead of a zero that would read as "all clear" (0556 F1). */
function AttentionCard({ label, tone, card }: { label: string; tone: AttentionTone; card: NeedsAttentionCard | null }) {
    const dotClass = `status kk-desk-status-${tone}`;
    if (card === null) {
        return (
            <Card variant="bordered" className={`card-border bg-base-100 shadow-sm kk-desk-attention-card is-${tone}`}>
                <CardBody>
                    <div className="kk-desk-attention-head">
                        <span className={dotClass} aria-hidden="true" />
                        <span className="kk-desk-kpi-label">{label}</span>
                    </div>
                    <strong className="kk-desk-kpi-value font-mono">…</strong>
                </CardBody>
            </Card>
        );
    }
    const shown = card.entries.slice(0, 3);
    const unreported = !card.reported && card.count === 0;
    return (
        <Card variant="bordered" className={`card-border bg-base-100 shadow-sm kk-desk-attention-card is-${tone}`}>
            <CardBody>
                <div className="kk-desk-attention-head">
                    <span className={dotClass} aria-hidden="true" />
                    <span className="kk-desk-kpi-label">{label}</span>
                </div>
                <strong className="kk-desk-kpi-value font-mono">{unreported ? '—' : card.count}</strong>
                {unreported ? <p className="kk-desk-hint">Not reported yet — nothing records this.</p> : null}
                {shown.length > 0 ? (
                    <ul className="kk-desk-attention-entries">
                        {shown.map((entry) => (
                            // Entries are unique by link + label (`needsAttentionCard` dedupes on that pair).
                            <li key={`${entry.href}#${entry.label}`}>
                                <a href={entry.href}>{entry.label}</a>
                            </li>
                        ))}
                    </ul>
                ) : null}
                {card.count > shown.length ? (
                    <small className="kk-desk-attention-more font-mono">+{card.count - shown.length} more</small>
                ) : null}
                <a className="kk-desk-attention-link" href={card.href}>
                    {card.count === 0 ? 'Open tab' : 'Review'}
                </a>
            </CardBody>
        </Card>
    );
}
