export type CliCommand = 'serve' | 'help' | 'doctor' | 'update';

export interface CliOptions {
  command: CliCommand;
  port: number;
  host: string;
  open: boolean;
  help: boolean;
  version: boolean;
  distDir?: string;
}

export const DEFAULT_PORT = 4173;
export const DEFAULT_HOST = '127.0.0.1';

const COMMANDS: Record<string, CliCommand> = {
  serve: 'serve',
  start: 'serve',
  help: 'help',
  doctor: 'doctor',
  update: 'update',
};

export const CLI_USAGE = `Usage: open-mobile [command] [options]

Starts the local OpenMobile server: the web app plus the Pi agent API.

Commands:
  (none), serve       Start the local server (default)
  doctor              Check the local environment and print a report
  update              Upgrade open-mobile to the latest version
  help                Show this help

Options:
  -p, --port <port>   Port to listen on (default: ${DEFAULT_PORT}, env: PORT)
      --host <host>   Host to bind (default: ${DEFAULT_HOST}, env: HOST)
      --dist <dir>    Directory with the built web app (default: ./dist)
      --no-open       Do not open the browser (env: OPEN_MOBILE_NO_OPEN=1)
  -h, --help          Show this help
  -v, --version       Show the version
`;

export function parseCliArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): CliOptions {
  const options: CliOptions = {
    command: 'serve',
    port: readPort(env.PORT) ?? DEFAULT_PORT,
    host: readString(env.HOST) ?? DEFAULT_HOST,
    open: env.OPEN_MOBILE_NO_OPEN !== '1',
    help: false,
    version: false,
    distDir: readString(env.OPEN_MOBILE_DIST),
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '-h' || arg === '--help') {
      options.help = true;
      continue;
    }

    if (arg === '-v' || arg === '--version') {
      options.version = true;
      continue;
    }

    if (arg === '--no-open') {
      options.open = false;
      continue;
    }

    if (arg === '-p' || arg === '--port') {
      options.port = readRequiredPort(readNext(argv, index, arg));
      index += 1;
      continue;
    }

    if (arg.startsWith('--port=')) {
      options.port = readRequiredPort(arg.slice('--port='.length));
      continue;
    }

    if (arg === '--host') {
      options.host = readNext(argv, index, arg);
      index += 1;
      continue;
    }

    if (arg.startsWith('--host=')) {
      options.host = arg.slice('--host='.length);
      continue;
    }

    if (arg === '--dist') {
      options.distDir = readNext(argv, index, arg);
      index += 1;
      continue;
    }

    if (arg.startsWith('--dist=')) {
      options.distDir = arg.slice('--dist='.length);
      continue;
    }

    if (!arg.startsWith('-')) {
      const command = COMMANDS[arg];
      if (!command) {
        throw new Error(`Unknown command: ${arg}`);
      }
      options.command = command;
      continue;
    }

    throw new Error(`Unknown option: ${arg}`);
  }

  return options;
}

function readNext(argv: string[], index: number, flag: string) {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('-')) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

function readRequiredPort(value: string) {
  const port = readPort(value);
  if (port === undefined) {
    throw new Error(`Invalid port: ${value}`);
  }
  return port;
}

function readPort(value: string | undefined) {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) return undefined;
  return parsed;
}

function readString(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}
