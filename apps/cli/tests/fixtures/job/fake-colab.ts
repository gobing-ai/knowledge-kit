/**
 * A fake `colab` CLI for the 0464 heavy E2E (R8).
 *
 * Only the remote Colab boundary is faked: every verb the production runner issues (`new`,
 * `drivemount`, `upload`, `exec`, `download`, `stop`) is implemented here, and each call appends
 * one JSON line to `$KK_FAKE_COLAB_ROOT/events.jsonl` so a test can count real allocations. The
 * runner, the runner's argv, the admission claim, the ledger and the store are all real.
 *
 * Failure and delay are driven by flag files in the same root, so a test can make one verb fail
 * without touching the code under test:
 *   - `fail-new`, `fail-exec`, `fail-download`, `fail-stop` → that verb exits 1
 *   - `slow-exec` → `exec` sleeps its content (ms) before answering
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = process.env.KK_FAKE_COLAB_ROOT;
if (root === undefined || root === '') {
    process.stderr.write('fake-colab: KK_FAKE_COLAB_ROOT is required\n');
    process.exit(9);
}
const argv = process.argv.slice(2);
const verb = argv[0] ?? '';

/** Flag file → present means "this verb fails". */
const FAIL_FLAGS: Record<string, string> = {
    new: 'fail-new',
    exec: 'fail-exec',
    download: 'fail-download',
    stop: 'fail-stop',
};

function sessionOf(args: string[]): string {
    const index = args.indexOf('--session');
    return index === -1 ? '' : (args[index + 1] ?? '');
}

function positionals(args: string[]): string[] {
    const out: string[] = [];
    for (let index = 0; index < args.length; index += 1) {
        const token = args[index] ?? '';
        if (token === '--session' || token === '--gpu' || token === '--timeout' || token === '--env' || token === '--file') {
            index += 1;
            continue;
        }
        if (token.startsWith('--')) continue;
        out.push(token);
    }
    return out;
}

/** Positional arguments after the verb. */
function operands(): string[] {
    return positionals(argv.slice(1));
}

function record(extra: Record<string, unknown> = {}): void {
    const line = JSON.stringify({ at: Date.now(), pid: process.pid, verb, session: sessionOf(argv), ...extra });
    appendFileSync(join(root as string, 'events.jsonl'), `${line}\n`);
}

function failFlag(name: string): boolean {
    return existsSync(join(root as string, name));
}

const failureFlag = FAIL_FLAGS[verb];
if (failureFlag !== undefined && failFlag(failureFlag)) {
    record({ failed: true });
    process.stderr.write(`fake-colab: ${verb} failed on purpose\n`);
    process.exit(1);
}

switch (verb) {
    case 'new': {
        const session = sessionOf(argv);
        mkdirSync(join(root, 'sessions'), { recursive: true });
        writeFileSync(join(root, 'sessions', `${session}.json`), JSON.stringify({ session, gpu: argv[argv.indexOf('--gpu') + 1] }));
        record();
        break;
    }
    case 'drivemount': {
        record();
        break;
    }
    case 'upload': {
        const [local, remote] = operands();
        if (local !== undefined && remote !== undefined) {
            mkdirSync(dirname(join(root, 'remote', remote)), { recursive: true });
            writeFileSync(join(root, 'remote', remote), readFileSync(local));
        }
        record({ local, remote });
        break;
    }
    case 'exec': {
        const slowPath = join(root, 'slow-exec');
        if (existsSync(slowPath)) {
            const ms = Number(readFileSync(slowPath, 'utf8').trim() || '30000');
            record({ sleepingMs: ms });
            Bun.sleepSync(ms);
        } else {
            record();
        }
        // The worker's last line is its contract with the runner.
        process.stdout.write(
            `KK_COLAB_RESULT ${JSON.stringify({ cache: 'local', outputs: ['clip-0.mp4'] })}\n`,
        );
        break;
    }
    case 'download': {
        const [remote, local] = operands();
        if (local === undefined) {
            process.stderr.write('fake-colab: download needs a local path\n');
            process.exit(2);
        }
        mkdirSync(dirname(local), { recursive: true });
        // Tiny stand-in for the rendered clip: the E2E never claims to prove real media.
        writeFileSync(local, Buffer.from('fake-mp4'));
        record({ remote, local });
        break;
    }
    case 'stop': {
        const session = sessionOf(argv);
        rmSync(join(root, 'sessions', `${session}.json`), { force: true });
        record();
        break;
    }
    default:
        process.stderr.write(`fake-colab: unknown verb '${verb}'\n`);
        process.exit(2);
}

process.exit(0);
