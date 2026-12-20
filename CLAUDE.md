# Hussh — instructions for Claude Code

Hussh stops employees from leaking sensitive data into AI tools, without stopping their work. It's a submission for Hack The Core Weekly Hacks #05 (deadline Wed 23 Dec 2026, 11:59 PM IST).

Read `design/DESIGN.md` before building any UI. Match `design/screens/*.png` closely.

## The product in one line
A desktop app with a liquid-glass island at the top of the screen. It watches the clipboard, dropped files and coding agents, cleans secrets before they reach any AI tool, and reports only masked data to a security dashboard (Watchtower).

## Hard rules
1. **Raw secrets never leave the laptop.** The backend only ever gets masked text, hashes and metadata.
2. **Nothing happens without a click.** The app can hold or clean a paste, but sending originals, deleting or reporting needs the user's action.
3. **Core protection works offline and without any AI.** The LLM is an optional extra for meaning-based leaks.
4. Use only fake data in demos and tests. Never commit real keys.
5. No `Co-Authored-By` or collaborator lines in commit messages.

## How we work

### Branching and commits
- Never commit to main. One branch per step: `feat/<name>` (e.g. `feat/engine`). Branch from the latest main.
- Small commits with clear messages (`feat:`, `fix:`, `test:`, `docs:`, `chore:`). No `Co-Authored-By` or collaborator lines.
- When a step is done: run all tests, push the branch, open a pull request into main with `gh pr create`, then merge it with `gh pr merge --squash --delete-branch` only if every test passes. Pull main before the next step.

### Quality
- No mocks or fake implementations in product code. Every feature must really work end to end.
- Fake data is allowed only in tests and in a clearly named demo fixtures folder (`fixtures/`), and must never look like a real secret format that GitHub would flag (use obviously fake values).
- Every module gets real tests (vitest). A step is not done until its tests pass.
- TypeScript strict mode everywhere. No `any` unless commented why.
- Never read, print or commit `.env` files or real keys.

### hack.md (the project memory — keep it short and factual, no fluff)
- Update `hack.md` at the end of EVERY step, before opening the PR, and commit it in that PR.
- Structure:
  1. "Status" — one line: which steps are merged, which is next.
  2. "How to run" — exact commands that work right now (install, test, start each app).
  3. "Done" — one block per step: date, branch, PR link, what was built (3–6 bullets), key decisions and why (1–3 bullets).
  4. "Known gaps / limits" — honest list of what does NOT work yet.
  5. "Next" — the exact next step.
- Facts only. No marketing words. If something is half done, say so.

## Monorepo layout (to create)
```
apps/island/        Electron + React + TypeScript (the employee app)
apps/watchtower/    React + Vite (admin dashboard)
packages/engine/    detect → mask → score (pure TypeScript, no network)
server/             Fastify + Postgres (or SQLite for the demo)
hooks/              Claude Code hook script for Agent Guard
design/             design spec, screenshots, owl SVGs, original sources
docker-compose.yml  server + Postgres (+ optional Ollama)
```

## Architecture
```
EMPLOYEE LAPTOP — apps/island
  Sensors: clipboard watcher · drop zone (drag a file onto the island)
           agent bridge (localhost:47821 for Claude Code hooks)
           active-window detector (which app / AI site is in front)
  Engine:  packages/engine → detect → mask (+ local encrypted vault) → score → policy
  UI:      liquid-glass island (pill ↔ caught ↔ expanded tabs), owl moods
      │ only masked text + hashes + metadata
      ▼
SERVER — server/
  POST /judge     masked text → LLM labels (Gemini/Groq API or Ollama) — optional
  POST /events    append-only audit log, each row stores hash(prev row)
  Whispers        hashed pieces per asset → cumulative alert
  Trust registry  per AI tool: trains on inputs? retention? company or personal account
  Policy          thresholds per team/tool, pulled by each laptop
      ▼
WATCHTOWER — apps/watchtower (admin)
```

## Engine (`packages/engine`) — build this first, with tests
- **Detectors:** API keys/tokens (port common patterns from the gitleaks rule set), private keys, passwords in `key=value`, high-entropy strings (Shannon entropy over 20+ char tokens), emails, phones (incl. +91), card numbers with Luhn check, Indian PAN/Aadhaar formats, IPs/internal hostnames, and a hashed company word list (codenames, customer names).
- **Masking:** consistent placeholders per session (`[KEY_1]`, `[EMAIL_1]`), with a reverse map kept locally so AI replies can be filled back in.
- **Score:**
  ```
  severity: critical 95 · high 75 · medium 50 · low 20
  base = max(visible items) + 5 × (each other visible item ≥ 75), max 100
  exposure E: company tool, no training 0.4 · consumer with opt-out 0.7 · personal/unknown 1.0
  paste risk P = base × E
  whispers M = (pieces shared ÷ pieces of the asset) × asset criticality
  final R = max(P, M); a live credential is never below 80
  bands: 0–25 allow · 26–50 warn · 51–79 clean or approve · 80+ hold
  ```
- Must run in under 50 ms for a typical paste. No network calls.

## Island app (`apps/island`)
- Call `warmUp()` from the engine once at start-up.
- Frameless, transparent, always-on-top window centred at the top of the screen; click-through when collapsed except over the pill.
- Clipboard guard: poll the clipboard; on a sensitive copy show the "caught" state. If the active window is an AI tool (window title / app name list), replace the clipboard with the cleaned text, and offer "Paste original with a reason".
- Drop zone: accept PDF, DOCX, XLSX, CSV and code; parse locally (pdf-parse, mammoth, SheetJS, papaparse); write a `.hussh.` cleaned copy.
- Agent bridge: HTTP server on `127.0.0.1:47821`; `hooks/hussh-pretooluse` posts each Claude Code tool call, and gets back allow or hold.
- States, sizes, motion and owl moods: `design/DESIGN.md`.
- Package with electron-builder for macOS (.dmg) and Windows (.exe). No admin rights needed.

## Watchtower (`apps/watchtower`)
Match `design/screens/watchtower.png`: range toggle, exposure barcode strip, expandable cases with actions that show progress then a result, Whispers map, new AI tools, hold-unknown-tools toggle.

## Build order (stop and demo after each)
1. `packages/engine` + tests
2. Server: events, audit chain, Whispers
3. Island UI driven by the real engine, with sample inputs from fixtures/ (all states and motion)
4. Clipboard guard wired to the engine
5. Drop zone
6. Watchtower reading from the server
7. Agent Guard hook
8. Optional: /judge with an LLM
