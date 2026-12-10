/**
 * Test preload: point the ts-utils `echo` / `echoError` defaults at a noop sink.
 *
 * Every test that judges output owns its target (`captureOutput`, `captureMain`, `captureSpawn`) and
 * still works — those helpers replace the defaults. Everything else (plugin diagnostics, stage
 * progress, CLI usage lines) would otherwise write straight into the dots reporter, interleaving
 * with the run and burying real failures. Registered in `bunfig.toml` under `[test] preload`.
 */

import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setDefaultOutputTargets, type WriteTarget } from '@gobing-ai/ts-utils';

const noop: WriteTarget = { write: () => true };

setDefaultOutputTargets({ stdout: noop, stderr: noop });

// Isolate Spur's machine-level registry files during tests unless the caller pinned them.
// Files are not created eagerly; only if a test spawns `spur self serve` will it write here,
// and the exit hook removes any created files and lock directory.
const ownedFiles: string[] = [];
if (!process.env.SPUR_PROJECTS_FILE) {
    const projectsFile = join(tmpdir(), `kk-spur-test-${process.pid}-projects.json`);
    process.env.SPUR_PROJECTS_FILE = projectsFile;
    ownedFiles.push(projectsFile, `${projectsFile}.lock`);
}
if (!process.env.SPUR_SLASH_COMMANDS_FILE) {
    const slashCommandsFile = join(tmpdir(), `kk-spur-test-${process.pid}-slash-commands.json`);
    process.env.SPUR_SLASH_COMMANDS_FILE = slashCommandsFile;
    ownedFiles.push(slashCommandsFile);
}
if (ownedFiles.length > 0) {
    process.on('exit', () => {
        for (const path of ownedFiles) {
            try {
                rmSync(path, { recursive: true, force: true });
            } catch {
                // Best-effort cleanup on process exit
            }
        }
    });
}
