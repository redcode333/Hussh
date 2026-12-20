#!/usr/bin/env node
// Hussh Agent Guard: Claude Code PreToolUse hook. Node only, no packages.
// It decides nothing: it asks the Hussh island on this computer.
//
// Output, as Claude Code documents it (https://code.claude.com/docs/en/hooks):
//   allowed: nothing, exit 0, so that Claude Code's own permission rules still apply
//   held:    hookSpecificOutput with permissionDecision "deny"
//   no island: a systemMessage warning (fail open), or a deny if policy says fail closed
import { appendFileSync, readFileSync, statSync, truncateSync } from 'node:fs';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const WAIT_MS = 1500;
const file = process.env.HUSSH_AGENT_FILE || join(homedir(), '.hussh', 'agent.json');
// What the island needs to decide. File contents being written are never sent.
const FIELDS = ['file_path', 'notebook_path', 'path', 'pattern', 'glob', 'output_mode', '-i', 'command', 'url'];

function config() {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

async function input() {
  let text = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) text += chunk;
  return JSON.parse(text);
}

function ask({ port = 47821, token = '' }, call) {
  const body = JSON.stringify(call);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1', port, path: '/tool', method: 'POST', signal: AbortSignal.timeout(WAIT_MS),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8').on('data', (chunk) => (text += chunk));
        res.on('error', reject);
        res.on('end', () => {
          try {
            const reply = JSON.parse(text);
            if (res.statusCode !== 200 || !['allow', 'deny'].includes(reply.decision)) throw new Error();
            resolve(reply);
          } catch {
            reject(new Error('no answer'));
          }
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const deny = (reason) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
const say = (output) => process.stdout.write(`${JSON.stringify(output)}\n`);

/** The tool's name and what happened; never its input. */
function note(line) {
  try {
    const log = join(dirname(file), 'agent-hook.log');
    try {
      if (statSync(log).size > 100_000) truncateSync(log);
    } catch {
      // No log yet.
    }
    appendFileSync(log, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Nowhere to write it.
  }
}

async function main() {
  const settings = config();
  let tool = 'unknown tool';
  try {
    const event = await input();
    tool = String(event.tool_name).replace(/[^\w.:-]/g, '').slice(0, 80);
    const given = event.tool_input ?? {};
    const reply = await ask(settings, {
      tool_name: event.tool_name,
      cwd: event.cwd,
      tool_input: Object.fromEntries(FIELDS.filter((f) => f in given).map((f) => [f, given[f]])),
    });
    if (reply.decision === 'deny') say(deny(reply.reason));
  } catch {
    if (settings.failClosed) {
      note(`${tool} denied: the island did not answer`);
      say(deny('Hussh is not running, and company policy blocks agent tools until it is. Ask the user to start Hussh.'));
    } else {
      note(`${tool} allowed: the island did not answer`);
      say({ systemMessage: `Hussh Agent Guard did not answer: this ${tool} call was not checked. Start Hussh to protect your files.` });
    }
  }
}

await main();
