/** Splits a shell or PowerShell command far enough to see what it would read or send. */

export interface Command {
  /** Lower-case name without folder or .exe. */
  name: string;
  args: string[];
  /** Files fed in with "<". */
  inputs: string[];
}

const WRAPPERS = new Set(['sudo', 'time', 'nohup', 'command', 'exec', 'builtin', 'xargs', '&']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'cmd', 'powershell', 'pwsh']);
const baseName = (word: string): string => (word.split(/[\\/]/).pop() ?? word).toLowerCase().replace(/\.exe$/, '');

/** The text inside every $( ) and pair of backticks, which runs on its own. */
function substitutions(command: string): string[] {
  const found: string[] = [];
  for (let i = command.indexOf('$('); i !== -1; i = command.indexOf('$(', i + 2)) {
    let depth = 1;
    let end = i + 2;
    for (; end < command.length && depth > 0; end++) depth += command[end] === '(' ? 1 : command[end] === ')' ? -1 : 0;
    found.push(command.slice(i + 2, end - 1));
  }
  for (const match of command.matchAll(/`([^`]+)`/g)) found.push(match[1]!);
  return found;
}

/** Words per simple command. Backslashes are left alone: they are Windows paths. */
function split(command: string): string[][] {
  const commands: string[][] = [[]];
  let word = '';
  let quote = '';
  let started = false;
  const end = (): void => {
    if (started) commands.at(-1)!.push(word);
    word = '';
    started = false;
  };
  for (const char of command) {
    if (quote) {
      if (char === quote) quote = '';
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/[;|&\n()]/.test(char)) {
      end();
      commands.push([]);
    } else if (char === '<' || char === '>') {
      end();
      commands.at(-1)!.push(char);
    } else if (/\s/.test(char)) end();
    else {
      word += char;
      started = true;
    }
  }
  end();
  return commands.filter((words) => words.length > 0);
}

export function parse(command: string, depth = 0): Command[] {
  if (depth > 3) return [];
  const inner = substitutions(command).flatMap((part) => parse(part, depth + 1));
  const own = split(command).flatMap((words): Command[] => {
    const inputs: string[] = [];
    const rest: string[] = [];
    for (let i = 0; i < words.length; i++) {
      if (words[i] === '<') inputs.push(words[++i] ?? '');
      // What is written to is not read.
      else if (words[i] === '>') i += words[i + 1] === '>' ? 2 : 1;
      else rest.push(words[i]!);
    }
    while (rest.length > 1 && (WRAPPERS.has(baseName(rest[0]!)) || /^[A-Za-z_]\w*=/.test(rest[0]!))) rest.shift();
    const name = baseName(rest[0] ?? '');
    const args = rest.slice(1);
    // "bash -c ..." and the like carry a command of their own.
    const flag = SHELLS.has(name) ? args.findIndex((a) => /^(-c|\/c|-command)$/i.test(a)) : -1;
    if (flag !== -1) return parse(args.slice(flag + 1).join(' '), depth + 1);
    return [{ name, args, inputs }];
  });
  return [...inner, ...own];
}
