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
2. Island UI with mock data (all states and motion)
3. Clipboard guard wired to the engine
4. Drop zone
5. Server: events, audit chain, Whispers
6. Watchtower reading from the server
7. Agent Guard hook
8. Optional: /judge with an LLM
