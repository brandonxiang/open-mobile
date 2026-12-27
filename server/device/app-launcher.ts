import { t, type ServerLocale } from '../i18n';

export type ShellResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type ShellRunner = (args: string[]) => Promise<ShellResult>;

export interface AppLaunchTarget {
  packageName?: string;
  appName?: string;
  activityName?: string;
}

export interface ListAppsOptions {
  includeSystemApps?: boolean;
  showLabels?: boolean;
}

export async function launchAndroidApp(
  runShell: ShellRunner,
  target: AppLaunchTarget,
  locale: ServerLocale = 'zh',
): Promise<string> {
  const explicitPackage = target.packageName?.trim();
  const appName =
    target.appName?.trim() || (!isLikelyPackageName(explicitPackage) ? explicitPackage : undefined);
  if (explicitPackage && isLikelyPackageName(explicitPackage)) {
    const directResult = await tryLaunchPackage(
      runShell,
      explicitPackage,
      target.activityName,
      locale,
    );
    if (directResult.ok) {
      return directResult.packageName;
    }
    if (!appName) {
      throw new Error(directResult.error);
    }
  }
  if (!appName) {
    throw new Error(t(locale, 'replay.launcher.needApp'));
  }
  const resolvedPackage = await resolveLaunchablePackage(runShell, appName, locale);
  const launchResult = await tryLaunchPackage(runShell, resolvedPackage, undefined, locale);
  if (!launchResult.ok) {
    throw new Error(launchResult.error);
  }
  return launchResult.packageName;
}

async function tryLaunchPackage(
  runShell: ShellRunner,
  packageName: string,
  activityName?: string,
  locale: ServerLocale = 'zh',
) {
  const command = activityName
    ? ['am', 'start', '-W', '-n', `${packageName}/${activityName}`]
    : ['monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1'];
  const result = await runShell(command);
  const output = `${result.stdout}\n${result.stderr}`.trim();
  if (result.exitCode !== 0 || /(?:No activities found|Error:|Exception|not found)/i.test(output)) {
    return {
      ok: false as const,
      packageName,
      error: formatLaunchFailure(output, packageName, locale),
    };
  }
  return {
    ok: true as const,
    packageName,
  };
}

/** Turns raw `monkey` output (with noisy `bash arg:` lines) into a short user-facing error. */
export function formatLaunchFailure(
  output: string,
  packageName: string,
  locale: ServerLocale = 'zh',
): string {
  const normalized = output.replace(/\s+/g, ' ').trim();
  if (/No activities found|monkey aborted/i.test(normalized)) {
    return t(locale, 'replay.launcher.noLauncher', { packageName });
  }
  const cleaned = normalized.replace(/bash arg:\s*/gi, '').trim();
  if (!cleaned) return t(locale, 'replay.launcher.cannotLaunch', { packageName });
  const summary = cleaned.length > 160 ? `${cleaned.slice(0, 160)}…` : cleaned;
  return t(locale, 'replay.launcher.cannotLaunchDetail', { packageName, summary });
}

async function resolveLaunchablePackage(
  runShell: ShellRunner,
  appName: string,
  locale: ServerLocale = 'zh',
) {
  const activities = await listLauncherActivities(runShell);
  const candidates = createAppSearchTokens(appName);
  const match = activities.find((activity) => {
    const normalized = normalizeSearchText(`${activity.packageName} ${activity.activityName}`);
    return candidates.some((candidate) => normalized.includes(candidate));
  });
  if (match) {
    return match.packageName;
  }
  const packages = await listInstalledPackages(runShell);
  const packageMatch = packages.find((packageName) => {
    const normalized = normalizeSearchText(packageName);
    return candidates.some((candidate) => normalized.includes(candidate));
  });
  if (packageMatch) {
    return packageMatch;
  }
  // Step 3: per-package label matching for devices without --show-labels support
  const labelMatch = await findPackageByLabel(runShell, packages, candidates);
  if (labelMatch) {
    return labelMatch;
  }
  throw new Error(t(locale, 'replay.launcher.notResolvable', { appName }));
}

async function findPackageByLabel(
  runShell: ShellRunner,
  packages: string[],
  candidates: string[],
): Promise<string | undefined> {
  const seen = new Set<string>();
  for (const pkg of packages) {
    const label = await getPackageLabel(runShell, pkg);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const normalized = normalizeSearchText(label);
    if (candidates.some((c) => normalized.includes(c))) {
      return pkg;
    }
  }
  return undefined;
}

async function getPackageLabel(runShell: ShellRunner, pkg: string): Promise<string | undefined> {
  // Try per-package --show-labels first
  const labelResult = await runShell(['pm', 'list', 'packages', '--show-labels', pkg]);
  const label = parsePackageLabel(labelResult.stdout, pkg);
  if (label) return label;
  // Fallback: parse dumpsys for the label (works on all Android versions)
  const dumpsysResult = await runShell(['dumpsys', 'package', pkg]);
  return parseDumpsysLabel(dumpsysResult.stdout);
}

function parseDumpsysLabel(output: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    const labelMatch = trimmed.match(/^label=([^\s]+)/);
    if (labelMatch) return labelMatch[1];
  }
  return undefined;
}

export function parsePackageLabel(output: string, pkg: string): string | undefined {
  const line = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('package:'));
  if (!line) return undefined;
  const withoutPrefix = line.replace(/^package:/, '').trim();
  const spaceIndex = withoutPrefix.indexOf(' ');
  if (spaceIndex > 0 && withoutPrefix.slice(0, spaceIndex) === pkg) {
    return withoutPrefix.slice(spaceIndex + 1).trim();
  }
  return undefined;
}

async function listLauncherActivities(runShell: ShellRunner) {
  const result = await runShell([
    'cmd',
    'package',
    'query-activities',
    '--brief',
    '-a',
    'android.intent.action.MAIN',
    '-c',
    'android.intent.category.LAUNCHER',
  ]);
  const lines = `${result.stdout}\n${result.stderr}`.split(/\r?\n/);
  return lines
    .map((line) => line.trim())
    .map((line) => line.match(/^([a-zA-Z][\w]*(?:\.[\w]+)+)\/(.+)$/))
    .filter((match): match is RegExpMatchArray => Boolean(match?.[1] && match[2]))
    .map((match) => ({
      packageName: match[1]!,
      activityName: match[2]!,
    }));
}

export async function listInstalledPackages(runShell: ShellRunner, options: ListAppsOptions = {}) {
  const command = ['pm', 'list', 'packages'];
  if (!options.includeSystemApps) {
    command.push('-3');
  }
  const showLabels = options.showLabels === true;
  if (showLabels) {
    command.push('--show-labels');
  }
  const result = await runShell(command);
  const packages = parsePackageList(result.stdout, showLabels);
  // --show-labels not supported on this Android version, retry without it
  if (showLabels && packages.length === 0) {
    command.splice(command.indexOf('--show-labels'), 1);
    const retryResult = await runShell(command);
    return parsePackageList(retryResult.stdout, false);
  }
  return packages;
}

export function formatPackageLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return '';
  const withoutPrefix = trimmed.replace(/^package:/, '');
  // pm list packages --show-labels: "package:com.luna.music 汽水音乐"
  const spaceIndex = withoutPrefix.indexOf(' ');
  if (spaceIndex > 0) {
    const packageName = withoutPrefix.slice(0, spaceIndex);
    const label = withoutPrefix.slice(spaceIndex + 1).trim();
    if (label) {
      return `${packageName} (${label})`;
    }
  }
  return withoutPrefix;
}

function parsePackageList(output: string, showLabels?: boolean) {
  return output
    .split(/\r?\n/)
    .filter((line) => line.startsWith('package:'))
    .map((line) => (showLabels ? formatPackageLine(line) : line.trim().replace(/^package:/, '')))
    .filter((line) => line.length > 0)
    .sort((left, right) => left.localeCompare(right));
}

function createAppSearchTokens(appName: string) {
  const normalized = normalizeSearchText(appName.replace(/\s*(?:app|应用)$/i, ''));
  return [normalized].map(normalizeSearchText).filter((token) => token.length > 0);
}

function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/[\s_-]+/g, '');
}

function isLikelyPackageName(value: string | undefined) {
  return Boolean(value && /^[a-zA-Z][\w]*(?:\.[\w]+)+$/.test(value));
}
