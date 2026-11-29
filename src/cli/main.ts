import { isMimicError } from '../errors.ts';
import {
  analyzeCommand,
  doctorCommand,
  exportCommand,
  helpCommand,
  ingestCommand,
  inspectCommand,
  validateCommand,
  type Print,
} from './commands.ts';
import { auditCommand, blendCommand, compareCommand, screenshotsCommand } from './operations.ts';

/** CLI entry point. Returns the process exit code (0 ok, 1 failure, 2 usage error). */
export async function main(
  argv: string[],
  print: Print = console.log,
  log: Print = console.error,
): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case 'analyze':
        return await analyzeCommand(rest, print, log);
      case 'ingest':
        return await ingestCommand(rest, print);
      case 'export':
        return await exportCommand(rest, print);
      case 'validate':
        return await validateCommand(rest, print);
      case 'inspect':
        return await inspectCommand(rest, print);
      case 'compare':
        return await compareCommand(rest, print);
      case 'audit':
        return await auditCommand(rest, print);
      case 'blend':
        return await blendCommand(rest, print);
      case 'screenshots':
        return await screenshotsCommand(rest, print);
      case 'doctor':
        return await doctorCommand(rest, print);
      case 'version':
      case '--version':
      case '-v': {
        const { TOOL_VERSION } = await import('../version.ts');
        print(TOOL_VERSION);
        return 0;
      }
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        return helpCommand(rest, print);
      default:
        log(`error [INVALID_ARGUMENT]: unknown command "${command}".`);
        helpCommand([], log);
        return 2;
    }
  } catch (error) {
    if (isMimicError(error)) {
      log(`error [${error.code}]: ${error.message}`);
      if (error.hint) log(`hint: ${error.hint}`);
      return error.code === 'INVALID_ARGUMENT' ? 2 : 1;
    }
    log(
      `error [UNEXPECTED]: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
    return 1;
  }
}
