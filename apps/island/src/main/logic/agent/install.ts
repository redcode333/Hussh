/** Adds Agent Guard to Claude Code's user settings, and takes it out again. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { AgentSetup } from '../../../shared/agent.ts';

export interface InstallPaths {
  /** ~/.claude/settings.json */
  settings: string;
  /** Where the hook is copied to: it must be outside the app, which Node cannot run from. */
  script: string;
  source: string;
}

interface Handler {
  type: string;
  command?: string;
  args?: string[];
  timeout?: number;
}
interface Group {
  matcher?: string;
  hooks?: Handler[];
}
interface Settings {
  hooks?: { PreToolUse?: Group[]; [event: string]: unknown };
  [key: string]: unknown;
}

const backupOf = (settings: string): string => `${settings}.hussh-backup`;
const entry = (script: string): Group => ({ matcher: '*', hooks: [{ type: 'command', command: 'node', args: [script], timeout: 10 }] });
const ours = (handler: Handler): boolean => [handler.command, ...(handler.args ?? [])].some((part) => part?.includes('hussh-pretooluse'));
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null && !Array.isArray(value);

/** null: there is no file. Throws for one that must not be rewritten. */
function load(path: string): Settings | null {
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Hussh cannot read your settings.json as JSON, so it will not change it.');
  }
  const hooks = isObject(parsed) ? (parsed as Settings).hooks : undefined;
  const groups = isObject(hooks) ? (hooks as NonNullable<Settings['hooks']>).PreToolUse : undefined;
  if (!isObject(parsed) || (hooks !== undefined && !isObject(hooks)) || (groups !== undefined && !Array.isArray(groups))) {
    throw new Error('Your settings.json is not laid out as Hussh expects, so it will not change it.');
  }
  return parsed as Settings;
}

/** The settings without our hook, and without anything that only held it. */
function without(settings: Settings): Settings {
  const groups = settings.hooks?.PreToolUse;
  if (!groups?.some((g) => g.hooks?.some(ours))) return settings;
  const kept = groups.flatMap((group) => {
    if (!group.hooks?.some(ours)) return [group];
    const hooks = group.hooks.filter((h) => !ours(h));
    return hooks.length ? [{ ...group, hooks }] : [];
  });
  const hooks = { ...settings.hooks, PreToolUse: kept };
  if (!kept.length) delete (hooks as Settings['hooks'])!.PreToolUse;
  const next: Settings = { ...settings, hooks };
  if (!Object.keys(hooks).length) delete next.hooks;
  return next;
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.hussh-tmp`, content);
  renameSync(`${path}.hussh-tmp`, path);
}

const installed = (settings: Settings | null): boolean => !!settings?.hooks?.PreToolUse?.some((g) => g.hooks?.some(ours));

/** The script on disk, so that the manual instructions work too. */
export function copyScript({ script, source }: InstallPaths): void {
  write(script, source);
}

export function agentSetup(paths: InstallPaths): AgentSetup {
  const base = {
    settingsPath: paths.settings,
    backupPath: backupOf(paths.settings),
    addition: JSON.stringify({ hooks: { PreToolUse: [entry(paths.script)] } }, null, 2),
  };
  try {
    return { ...base, installed: installed(load(paths.settings)) };
  } catch (error) {
    return { ...base, installed: false, problem: (error as Error).message };
  }
}

export function installGuard(paths: InstallPaths): void {
  const current = load(paths.settings);
  // The backup is of the file as it was before Hussh: not replaced by a second install.
  if (!installed(current)) {
    if (current === null) rmSync(backupOf(paths.settings), { force: true });
    else copyFileSync(paths.settings, backupOf(paths.settings));
  }
  copyScript(paths);
  const settings = without(current ?? {});
  const hooks = { ...settings.hooks, PreToolUse: [...(settings.hooks?.PreToolUse ?? []), entry(paths.script)] };
  write(paths.settings, `${JSON.stringify({ ...settings, hooks }, null, 2)}\n`);
}

export function removeGuard(paths: InstallPaths): void {
  const current = load(paths.settings);
  if (current === null || !installed(current)) return;
  const next = without(current);
  const backup = backupOf(paths.settings);
  // Nothing else has changed since: put back the very text that was there.
  if (existsSync(backup) && isDeepStrictEqual(load(backup), next)) write(paths.settings, readFileSync(backup, 'utf8'));
  else if (!existsSync(backup) && Object.keys(next).length === 0) rmSync(paths.settings);
  else write(paths.settings, `${JSON.stringify(next, null, 2)}\n`);
}

/** For the uninstaller: the hook goes, and with it the token and the script it ran. */
export function uninstallGuard(paths: InstallPaths): void {
  try {
    removeGuard(paths);
  } catch {
    // The settings cannot be rewritten: the script they name has to stay.
    return;
  }
  rmSync(dirname(paths.script), { recursive: true, force: true });
}
