/**
 * Extract the JSON an agent returned: prefer the first fenced block anywhere, then fall
 * back to the outermost {...} span, then the raw stdout. Shared by the owned STORM stages
 * (tasks 0046-0047) so the tolerance logic lives in one place.
 */
export function parseAgentJson(stdout: string): unknown {
    const jsonFenced = stdout.match(/```json\s*([\s\S]*?)\s*```/i);
    if (jsonFenced?.[1]) {
        return JSON.parse(jsonFenced[1]);
    }
    for (const match of stdout.matchAll(/```[^\n]*\n([\s\S]*?)\s*```/g)) {
        if (!match[1]) continue;
        try {
            return JSON.parse(match[1]);
        } catch {
            // Ignore non-JSON fenced blocks (e.g., ```bash) and try the next candidate.
        }
    }
    const start = stdout.indexOf('{');
    const end = stdout.lastIndexOf('}');
    const candidate = start !== -1 && end > start ? stdout.slice(start, end + 1) : stdout;
    return JSON.parse(candidate);
}
