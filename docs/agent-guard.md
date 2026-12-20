# Agent Guard

A coding agent reads files and runs commands on its own. Agent Guard asks Hussh before each one, and holds those that would put a secret in front of the model.

## How it works
- A Claude Code `PreToolUse` hook (`hooks/hussh-pretooluse.mjs`, plain Node) sends the tool name, paths, command or URL to the island on `127.0.0.1:47821`. What is being written into a file is not sent.
- The island decides with the engine. If the laptop is registered, a held call is reported at once, with the tool name and counts of what was found. Allowed calls are reported only as a count per tool, every 5 minutes. Nothing else leaves the laptop.
- Allowed: the hook prints nothing, so Claude Code's own permission prompts work as before.
- Held: the hook answers `permissionDecision: "deny"` with a reason Claude reads, such as `Hussh held this: .env contains 3 secrets. Ask the user to share only what’s needed.`
- The Agents tab shows the last calls and why the latest was held.

## What is held
| Call | Held when |
|---|---|
| Read, Grep, Glob, Edit | the path is a secret file: `.env*` (but not the three examples below), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `*credentials*`, `secrets.*`, or anything under `.aws/`, `.ssh/`, `.gnupg/`, `.hussh/` |
| Read | any other file holds a critical secret (the first and last 1 MB are read) |
| Read and the rest, on `.env.example`, `.env.sample`, `.env.template` | the file holds a real-looking secret; placeholders such as `changeme`, `your-token` or `<key>` pass |
| Grep showing lines | a line it matches is in a secret file |
| Bash, PowerShell | it prints or sends a secret file (`cat`, `type`, `head`, `Get-Content`, `curl -d @.env`, `scp`, ...), searches recursively for `password`, `secret` or `token`, prints the environment (`env`, `printenv`, `set`, `Get-ChildItem env:`), prints a secret variable, or sends a variable |
| `git show`, `git diff`, `git cat-file`, `git log -p` | it names a secret file, as in `git show HEAD:.env` |
| WebFetch, curl | the URL carries a password or a secret in its query |

Everything else is allowed and logged.

## When Hussh is not running
If the island does not answer within 1.5 seconds, the call goes ahead and you see a warning. An admin can turn on "Block coding agents when Hussh is not running" in Watchtower, Policies; then the call is denied. Either way it is noted in `~/.hussh/agent-hook.log`.

## Install
Node.js 18 or later must be on the PATH.

Tray icon, Settings, "Install Agent Guard for Claude Code". Hussh shows the entry, and after you confirm, saves `~/.claude/settings.json.hussh-backup` and adds it. Everything else in the file is kept. A file that is not valid JSON is left alone.

### By hand
Start Hussh once, so that the hook is in `~/.hussh/`. Then add this to `~/.claude/settings.json`, with your own home folder (on Windows, write `\\` for each `\`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "*",
        "hooks": [
          { "type": "command", "command": "node", "args": ["/home/demo/.hussh/hussh-pretooluse.mjs"], "timeout": 10 }
        ]
      }
    ]
  }
}
```

## Remove
Settings, "Remove Agent Guard". If nothing else changed since installing, the file is put back exactly as it was. By hand: delete the entry that names `hussh-pretooluse.mjs`.

## Limits
- Claude Code only.
- An agent run with hooks disabled (`disableAllHooks`) is not covered. Claude Code runs hooks only in folders you have trusted.
- `@file` mentions in your own message are inserted without a tool call, so no hook sees them. A `Read` deny rule in Claude Code's permissions covers those.
- Reads through other tools, such as an MCP server, are not checked yet.
- Commands are read, not run: an agent that sets out to get round this can (encoded commands, a script file it writes and runs). It stops mistakes, not an attacker.
- Encoded commands are not decoded.
- git is held only when a secret file is named: `git show HEAD`, `git diff` with no path, `git grep` and `git blame` are not checked.
- If Node cannot start the hook, Claude Code lets the call through, even with blocking turned on.
- Another program already on port 47821 means nothing is checked; the Agents tab says so.
