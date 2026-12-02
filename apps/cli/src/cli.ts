import { Command } from 'commander';
import { registerBoardCommand } from './commands/board';
import { registerBotCommand } from './commands/bot';
import { registerContentVerbs } from './commands/content';
import { registerDailyCommand } from './commands/daily';
import { registerExecutorCommand } from './commands/executor';
import { registerItcCommand } from './commands/itc';
import { registerJobCommand } from './commands/job';
import { registerLedgerCommand } from './commands/ledger';
import { registerLockCommand } from './commands/lock';
import { registerMusicCommand } from './commands/music';
import { registerPluginCommand } from './commands/plugin';
import { registerScheduleCommand } from './commands/schedule';
import { registerStageCommand } from './commands/stage';
import { registerStoreCommand } from './commands/store';
import { registerWikiCommand } from './commands/wiki';
import { CLI_CONFIG } from './config';

/**
 * Create a Commander CLI program with the shipped kk subcommands registered.
 *
 * Side-effect-free factory: it only builds the command tree (each shipped noun
 * registers from apps/cli/src/commands/<noun>.ts) and never parses argv or
 * runs action bodies — main() owns parsing and the exit seam.
 */
export function createProgram(): Command {
    const program = new Command()
        .name(CLI_CONFIG.binaryName)
        .description('knowledge-kit CLI')
        .version(CLI_CONFIG.binaryVersion)
        .option('-v, --verbose', 'enable verbose diagnostics');

    registerBoardCommand(program);
    registerBotCommand(program);
    registerContentVerbs(program, 'article', 'itc');
    registerContentVerbs(program, 'news', 'news');
    registerDailyCommand(program);
    registerExecutorCommand(program);
    registerJobCommand(program);
    registerItcCommand(program);
    registerLedgerCommand(program);
    registerLockCommand(program);
    registerMusicCommand(program);
    registerPluginCommand(program);
    registerScheduleCommand(program);
    registerStageCommand(program);
    registerStoreCommand(program);
    registerWikiCommand(program);

    return program;
}
