/**
 * The operator config reader shared by the CLI verbs and the Board reader.
 *
 * Kept out of `commands/`: importing a command module pulls the whole Commander tree into the
 * bundled Board API and closes an import cycle through `board/action-plane.ts`, after which Spur
 * cannot load the module handler and every Board API call answers 500.
 */
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import type { ContentConfigDocument } from './commands/content';

/** Read the content configuration, using defaults when no file exists. */
export async function readConfig(
    path: string,
    fs: FileSystem = createNodeFileSystem(),
): Promise<ContentConfigDocument> {
    if (!(await fs.exists(path))) return {};
    try {
        const parsed: unknown = Bun.YAML.parse(await fs.readFile(path));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
            throw new Error('expected a YAML mapping');
        return parsed as ContentConfigDocument;
    } catch (error) {
        throw new Error(`cannot read config ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
}
