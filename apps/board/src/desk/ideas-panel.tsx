import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useId, useMemo, useState } from 'react';
import {
    DESK_OUTPUT_TYPES,
    type DeskOutputType,
    type DeskViewItem,
    type IdeaCluster,
    OUTPUT_TYPE_LABELS,
    parseRefs,
    STAGE_LABELS,
    stageOf,
} from './view';

/**
 * Ideas — hero summary, type-aware capture, relatedness clusters and the Reference Inbox (0514 R1-R3).
 *
 * Pure presentation over `view.ts` projections: the panel owns local form state only, and every
 * mutation is handed back to the shell so the workbench keeps a single writer. The capture form
 * resets ONLY when the shell reports success, so a refused mutation never eats the operator's text.
 */

/** One collect-inbox candidate the operator can promote or attach. */
export interface InboxItem {
    id: string;
    title: string;
    source: string;
    /** The collected URL when the source has one; the promoted idea keeps it as its body. */
    canonicalUrl: string | null;
}

/** The template hint shown under the capture bar, per output type. */
const TEMPLATE_HINTS: Record<DeskOutputType, string> = {
    article: 'H2 outline, key facts, references',
    image: 'visual brief, subject, composition',
    storyboard: 'logline, shots table, production notes',
    song: 'structure, lyrics, sound',
    podcast: 'cold open, segments, questions',
    video: 'concept, script, beats',
};

/** What the Ideas panel needs from the shell. */
export interface IdeasPanelProps {
    /** Every desk item (the hero's scheduled count reads the whole workbench). */
    items: readonly DeskViewItem[];
    /** The idea-stage items the card grid lists after filtering. */
    ideas: readonly DeskViewItem[];
    clusters: readonly IdeaCluster[];
    streak: { days: string[]; streak: number };
    /** `null` while the inbox is still loading; `available: false` when the Collect store is absent. */
    inbox: { available: boolean; diagnostic?: string; items: InboxItem[] } | null;
    disabled: boolean;
    /** `true` when the idea was captured — the form only then clears itself. */
    onCreate: (input: { title: string; body: string; outputType: DeskOutputType }) => Promise<boolean>;
    onOpen: (id: string) => void;
    onPromote: (item: InboxItem, outputType: DeskOutputType) => Promise<void>;
    onAttachRef: (ideaId: string, item: InboxItem) => Promise<void>;
}

/** The Ideas tab. */
export function IdeasPanel(props: IdeasPanelProps) {
    const scheduled = props.items.filter((item) => {
        const stage = stageOf(item);
        return stage === 'ready' || stage === 'published';
    }).length;

    const [outputType, setOutputType] = useState<DeskOutputType>('article');
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    // Expanded while the workbench is empty (nothing else to look at), collapsed once the operator
    // has their own ideas — the news pool must not dominate them (0514 R3). The DEFAULT follows the
    // settled data (items load asynchronously); an operator click then wins for the rest of the visit.
    const [inboxOverride, setInboxOverride] = useState<boolean | null>(null);
    const inboxOpen = inboxOverride ?? props.ideas.length === 0;
    const [inboxSearch, setInboxSearch] = useState('');
    const [inboxSource, setInboxSource] = useState('');
    const [attachTarget, setAttachTarget] = useState('');
    const inboxId = useId();

    const attachedRefs = useMemo(() => {
        const map = new Map<string, string[]>();
        for (const idea of props.ideas) {
            map.set(
                idea.id,
                parseRefs(idea.refsJson).flatMap((ref) => (ref.itemId === undefined ? [] : [ref.itemId])),
            );
        }
        return map;
    }, [props.ideas]);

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

    const target = attachTarget !== '' ? attachTarget : (props.ideas[0]?.id ?? '');

    async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        if (title.trim() === '' && body.trim() === '') return;
        const ok = await props.onCreate({ title, body, outputType });
        if (!ok) return;
        setTitle('');
        setBody('');
    }

    return (
        <section aria-label="Ideas" className="kk-desk-ideas">
            <div className="kk-desk-hero">
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Ideas waiting</span>
                        <strong className="kk-desk-kpi-value">{props.ideas.length}</strong>
                    </CardBody>
                </Card>
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Ready or published</span>
                        <strong className="kk-desk-kpi-value">{scheduled}</strong>
                    </CardBody>
                </Card>
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Capture streak</span>
                        <strong className="kk-desk-kpi-value">{props.streak.streak}</strong>
                        <small>{props.streak.days.length} capture day(s)</small>
                    </CardBody>
                </Card>
            </div>

            <form className="kk-desk-capture" onSubmit={(event) => void submit(event)}>
                <select
                    className="input input-sm"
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
                    {OUTPUT_TYPE_LABELS[outputType]} template: {TEMPLATE_HINTS[outputType]}
                </p>
            </form>

            <h3>Related ideas</h3>
            {props.ideas.length === 0 ? (
                <EmptyState testId="no-ideas">
                    No ideas yet. Capture the first one above and it lands in the Content pipeline.
                </EmptyState>
            ) : (
                <div className="kk-desk-idea-grid">
                    {props.clusters.map((cluster) => {
                        const lead = cluster.lead;
                        const tags = parseTags(lead.tagsJson);
                        const refs = parseRefs(lead.refsJson);
                        const type = (lead.outputType ?? 'article') as DeskOutputType;
                        return (
                            <Card key={lead.id} variant="bordered">
                                <CardBody>
                                    <button
                                        type="button"
                                        className="kk-desk-card"
                                        onClick={() => props.onOpen(lead.id)}
                                    >
                                        <strong>{lead.title === '' ? '(untitled)' : lead.title}</strong>
                                        <small>{STAGE_LABELS[stageOf(lead)]}</small>
                                    </button>
                                    <p className="kk-desk-idea-badges">
                                        <Badge variant="ghost" size="xs">
                                            {OUTPUT_TYPE_LABELS[type] ?? type}
                                        </Badge>
                                        <Badge variant="ghost" size="xs">
                                            {tags.length} tag(s)
                                        </Badge>
                                        <Badge variant="ghost" size="xs">
                                            {refs.length} ref(s)
                                        </Badge>
                                    </p>
                                    {cluster.members.length === 0 ? null : (
                                        <>
                                            <p className="kk-desk-cluster-meta">
                                                <Badge variant="ghost" size="xs">
                                                    {cluster.members.length} related
                                                </Badge>
                                            </p>
                                            <ul className="kk-desk-cluster-members">
                                                {cluster.members.map((member) => (
                                                    <li key={member.id}>
                                                        <button type="button" onClick={() => props.onOpen(member.id)}>
                                                            {member.title === '' ? '(untitled)' : member.title}
                                                        </button>
                                                    </li>
                                                ))}
                                            </ul>
                                        </>
                                    )}
                                </CardBody>
                            </Card>
                        );
                    })}
                </div>
            )}

            <section aria-label="Reference Inbox" className="kk-desk-ref-inbox">
                <button
                    type="button"
                    className="kk-desk-inbox-toggle"
                    aria-expanded={inboxOpen}
                    aria-controls={inboxId}
                    data-testid="ref-inbox-toggle"
                    onClick={() => setInboxOverride(!inboxOpen)}
                >
                    Reference Inbox
                    <Badge variant="ghost" size="xs">
                        {props.inbox?.items.length ?? 0}
                    </Badge>
                </button>
                {inboxOpen ? (
                    <div id={inboxId}>
                        <div className="kk-desk-inbox-filters">
                            <input
                                className="input input-sm"
                                placeholder="Search references…"
                                aria-label="Search references"
                                value={inboxSearch}
                                onChange={(event) => setInboxSearch(event.target.value)}
                            />
                            <select
                                className="input input-sm"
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
                            <ul className="kk-desk-inbox">
                                {inboxRows.map((item) => {
                                    const promoted = props.ideas.some(
                                        (idea) =>
                                            idea.title === item.title ||
                                            idea.body === (item.canonicalUrl ?? item.source),
                                    );
                                    const attached = [...attachedRefs.values()].some((ids) => ids.includes(item.id));
                                    return (
                                        <li key={item.id}>
                                            <strong>{item.title === '' ? '(untitled)' : item.title}</strong>
                                            <small title={item.canonicalUrl ?? item.source}>
                                                {item.canonicalUrl ?? item.source}
                                            </small>
                                            {promoted ? (
                                                <Badge variant="ghost" size="xs">
                                                    promoted
                                                </Badge>
                                            ) : null}
                                            {attached ? (
                                                <Badge variant="ghost" size="xs">
                                                    attached
                                                </Badge>
                                            ) : null}
                                            <Button
                                                variant="ghost"
                                                size="xs"
                                                disabled={props.disabled}
                                                onClick={() => void props.onPromote(item, outputType)}
                                            >
                                                New idea
                                            </Button>
                                            {props.ideas.length > 0 ? (
                                                <span className="kk-desk-attach">
                                                    <select
                                                        className="input input-sm"
                                                        aria-label={`Attach target for ${item.title}`}
                                                        value={target}
                                                        onChange={(event) => setAttachTarget(event.target.value)}
                                                    >
                                                        {props.ideas.map((idea) => (
                                                            <option key={idea.id} value={idea.id}>
                                                                {idea.title === '' ? '(untitled)' : idea.title}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <Button
                                                        variant="ghost"
                                                        size="xs"
                                                        disabled={props.disabled || target === ''}
                                                        onClick={() => void props.onAttachRef(target, item)}
                                                    >
                                                        Attach as reference
                                                    </Button>
                                                </span>
                                            ) : null}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                ) : null}
            </section>
        </section>
    );
}

/** Parse `tagsJson`; malformed or absent reads as an empty list. */
function parseTags(tagsJson: string | null | undefined): string[] {
    if (tagsJson === null || tagsJson === undefined || tagsJson === '') return [];
    try {
        const parsed = JSON.parse(tagsJson) as unknown;
        return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === 'string') : [];
    } catch {
        return [];
    }
}
