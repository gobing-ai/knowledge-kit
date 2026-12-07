import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { type DeskViewItem, type IdeaCluster, STAGE_LABELS, stageOf } from './view';

/**
 * Ideas — hero summary, quick capture, relatedness clusters and the Collect inbox (G864/0508 R1).
 *
 * Pure presentation over `view.ts` projections: the panel owns no rule, only the one local form
 * state, and every mutation is handed back to the shell so the workbench keeps a single writer.
 */

/** One collect-inbox candidate the operator can promote into an idea. */
export interface InboxItem {
    id: string;
    title: string;
    source: string;
    /** The collected URL when the source has one; the promoted idea keeps it as its body. */
    canonicalUrl: string | null;
}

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
    onCreate: (title: string, body: string) => Promise<void>;
    onOpen: (id: string) => void;
    onPromote: (item: InboxItem) => Promise<void>;
}

/** The Ideas tab. */
export function IdeasPanel(props: IdeasPanelProps) {
    const scheduled = props.items.filter((item) => {
        const stage = stageOf(item);
        return stage === 'ready' || stage === 'published';
    }).length;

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

            <form
                className="kk-desk-capture"
                onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    void props.onCreate(String(form.get('title') ?? ''), String(form.get('body') ?? ''));
                    event.currentTarget.reset();
                }}
            >
                <input
                    className="input input-sm"
                    name="title"
                    placeholder="Idea, URL or quote…"
                    aria-label="New idea"
                />
                <input className="input input-sm" name="body" placeholder="Notes (optional)" aria-label="Idea notes" />
                <Button type="submit" variant="primary" size="sm" disabled={props.disabled}>
                    Capture
                </Button>
            </form>

            <p className="kk-desk-streak">
                {props.streak.streak} day streak · {props.streak.days.length} capture day(s)
            </p>

            <h3>Related ideas</h3>
            {props.ideas.length === 0 ? (
                <EmptyState testId="no-ideas">
                    No ideas yet. Capture the first one above and it lands in the Content pipeline.
                </EmptyState>
            ) : (
                <div className="kk-desk-idea-grid">
                    {props.clusters.map((cluster) => (
                        <Card key={cluster.lead.id} variant="bordered">
                            <CardBody>
                                <button
                                    type="button"
                                    className="kk-desk-card"
                                    onClick={() => props.onOpen(cluster.lead.id)}
                                >
                                    <strong>{cluster.lead.title === '' ? '(untitled)' : cluster.lead.title}</strong>
                                    <small>{STAGE_LABELS[stageOf(cluster.lead)]}</small>
                                </button>
                                <p className="kk-desk-cluster-meta">
                                    <Badge variant="ghost" size="xs">
                                        {cluster.members.length} related
                                    </Badge>
                                    <span>similarity {cluster.score}</span>
                                </p>
                                {cluster.members.length === 0 ? null : (
                                    <ul className="kk-desk-cluster-members">
                                        {cluster.members.map((member) => (
                                            <li key={member.id}>
                                                <button type="button" onClick={() => props.onOpen(member.id)}>
                                                    {member.title === '' ? '(untitled)' : member.title}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </CardBody>
                        </Card>
                    ))}
                </div>
            )}

            <h3>Collect inbox</h3>
            {props.inbox === null ? (
                <p className="kk-desk-hint">Reading the Collect inbox…</p>
            ) : props.inbox.available === false ? (
                <EmptyState testId="inbox-unavailable">
                    {props.inbox.diagnostic ?? 'The Collect store is not available in this workspace.'} Nothing can be
                    promoted from here.
                </EmptyState>
            ) : props.inbox.items.length === 0 ? (
                <EmptyState testId="inbox-empty">Nothing new collected. `kk collect run` fills this inbox.</EmptyState>
            ) : (
                <ul className="kk-desk-inbox">
                    {props.inbox.items.map((item) => (
                        <li key={item.id}>
                            <strong>{item.title === '' ? '(untitled)' : item.title}</strong>
                            <small title={item.canonicalUrl ?? item.source}>{item.canonicalUrl ?? item.source}</small>
                            <Button
                                variant="ghost"
                                size="xs"
                                disabled={props.disabled}
                                onClick={() => void props.onPromote(item)}
                            >
                                Promote to idea
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
