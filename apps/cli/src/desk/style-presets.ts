/**
 * The built-in bilingual voice/style presets (ADR-069 R1).
 *
 * Read-only by contract: they ship with the CLI and are merged into the operator's card list for
 * display, but they are never written into `~/.config/kk/desk/styles.json`. An operator card that
 * reuses a built-in id overrides that preset's directives; a new id is additive.
 */

/** Locale a style card is written for. */
export type DeskStyleLocale = 'zh-CN' | 'en';

/** One voice/style card — the durable half of the ADR-042 config split. */
export interface DeskStyleCard {
    id: string;
    name: string;
    locale: DeskStyleLocale;
    /** One-line register summary the authoring prompt carries verbatim. */
    tone: string;
    /** Concrete writing directives, applied in order. */
    directives: string[];
    /** True for a shipped preset; false for an operator card. */
    builtin: boolean;
}

/** The shipped presets — six per locale, one per authoring register the workbench offers. */
export const BUILTIN_STYLE_PRESETS: readonly DeskStyleCard[] = [
    {
        id: 'zh-technical-depth',
        name: '技术深度',
        locale: 'zh-CN',
        tone: '克制、可验证、面向有经验的工程师',
        directives: [
            '先给结论，再给机制与证据',
            '每个论断附可复现的命令、代码或数据来源',
            '术语用中文，首次出现保留英文原名',
        ],
        builtin: true,
    },
    {
        id: 'zh-opinion',
        name: '观点评论',
        locale: 'zh-CN',
        tone: '明确、敢于表态、承认不确定性',
        directives: ['开头一句话给判断', '给出最强的反方论点并正面回应', '结论落到可行动的建议'],
        builtin: true,
    },
    {
        id: 'zh-tutorial',
        name: '教程实操',
        locale: 'zh-CN',
        tone: '耐心、步骤化、可照着做',
        directives: ['每一步都有可运行命令与预期输出', '先说明前置条件与失败表现', '结尾给最小可验证的成功标准'],
        builtin: true,
    },
    {
        id: 'zh-narrative',
        name: '故事叙述',
        locale: 'zh-CN',
        tone: '叙事、场景先行、技术细节藏在故事里',
        directives: ['用一个具体场景开场', '冲突—尝试—转折—结论的结构', '技术细节只在推动情节时出现'],
        builtin: true,
    },
    {
        id: 'zh-data-brief',
        name: '数据简报',
        locale: 'zh-CN',
        tone: '紧凑、数字化、每段一个结论',
        directives: ['每个小节以一句带数字的结论开头', '表格承载对比，正文只解释差异', '标注口径与时间窗'],
        builtin: true,
    },
    {
        id: 'zh-plain-explainer',
        name: '轻松科普',
        locale: 'zh-CN',
        tone: '口语、类比先行、不牺牲准确性',
        directives: ['先给一个生活化类比', '明确说出类比的失效边界', '不省略关键前提'],
        builtin: true,
    },
    {
        id: 'en-technical-depth',
        name: 'Technical depth',
        locale: 'en',
        tone: 'Reserved, verifiable, written for experienced engineers',
        directives: [
            'Lead with the conclusion, then the mechanism and the evidence',
            'Attach a reproducible command, snippet, or source to every claim',
            'Name the failure mode each design choice avoids',
        ],
        builtin: true,
    },
    {
        id: 'en-opinion',
        name: 'Opinionated take',
        locale: 'en',
        tone: 'Direct, willing to commit, honest about uncertainty',
        directives: [
            'Open with the verdict in one sentence',
            'State the strongest counter-argument and answer it',
            'End with the action the reader should take',
        ],
        builtin: true,
    },
    {
        id: 'en-tutorial',
        name: 'Hands-on tutorial',
        locale: 'en',
        tone: 'Patient, step-wise, followable',
        directives: [
            'Every step carries a runnable command and its expected output',
            'State prerequisites and the symptom of getting them wrong',
            'Close with the smallest check that proves success',
        ],
        builtin: true,
    },
    {
        id: 'en-narrative',
        name: 'Narrative essay',
        locale: 'en',
        tone: 'Scene-first, technical detail in service of the story',
        directives: [
            'Open on a concrete scene',
            'Structure as setup → attempt → turn → resolution',
            'Admit technical detail only where it moves the story',
        ],
        builtin: true,
    },
    {
        id: 'en-data-brief',
        name: 'Data brief',
        locale: 'en',
        tone: 'Compact, numeric, one conclusion per section',
        directives: [
            'Open each section with a number-bearing conclusion',
            'Let a table carry the comparison; prose explains only the gap',
            'Always name the measurement window and definition',
        ],
        builtin: true,
    },
    {
        id: 'en-plain-explainer',
        name: 'Plain-language explainer',
        locale: 'en',
        tone: 'Conversational, analogy-first, never at accuracy\u2019s expense',
        directives: [
            'Start from an everyday analogy',
            'Say where the analogy breaks',
            'Never drop a load-bearing precondition',
        ],
        builtin: true,
    },
];

/**
 * Merge an operator's cards over the shipped presets: same id replaces the preset's directives,
 * a new id is appended. The result is never written back to disk by this module.
 *
 * @param userCards - cards read from `~/.config/kk/desk/styles.json`.
 */
export function styleCatalog(userCards: readonly DeskStyleCard[]): DeskStyleCard[] {
    const byId = new Map<string, DeskStyleCard>();
    for (const preset of BUILTIN_STYLE_PRESETS) byId.set(preset.id, preset);
    for (const card of userCards) {
        byId.set(card.id, { ...card, id: card.id, builtin: false });
    }
    return [...byId.values()];
}
