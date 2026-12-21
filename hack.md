# hack.md

## Status
All steps merged; version 0.1.0. Demo video on `feat/demo-video`: both versions rendered with original music (124 BPM) and all eight crux scenes recorded live on 2026-12-21; PR open.

Pull requests, all at https://github.com/redcode333/Hussh/pull/<number>: 1 setup, 3 engine, 4 engine gaps, 5 company word speed, 6 structure names, 7 auth detection, 8 server, 9 server hardening, 10 island UI, 11 clipboard guard, 12 island polish, 13 Watchtower, 14 LLM judge, 15 judge model, 16 drop zone, 17 company words, 18 Agent Guard, 19 Agent Guard tuning, 20 release.

## Push rule
No `Co-Authored-By`, collaborator or AI attribution lines in commits, squash messages or PR text. Applies to every push.

Never commit to main. Every change, including docs, goes through a branch and a PR.

## How to run
Node 22.18 or later (`.nvmrc`).

```
npm install
npm test                        # engine, server, island, Watchtower and repo tests (server on SQLite)
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/db npx vitest run server   # server on Postgres
npm run typecheck
npm run lint
npm run build                   # island into apps/island/out, Watchtower into apps/watchtower/dist
```

Watchtower demo (throwaway database, seed data, nothing else to set up):
```
npm run build -w @hussh/watchtower
npm run demo -w @hussh/watchtower                  # http://127.0.0.1:8080, password demo-admin-passphrase
npm run demo -w @hussh/watchtower -- --shot        # needs Edge; saves docs/screens/watchtower.png and stops
```
The demo password works only for this demo server. A real server takes the password whose hash is in `ADMIN_PASSWORD_HASH`.

Watchtower in development: start a server on port 8080 (`COOKIE_SECURE=false` in `server/.env`), then `npm run dev -w @hussh/watchtower` and open the address Vite prints. `HUSSH_SERVER` points the proxy elsewhere.

After `npm run build`, `npm start -w server` serves Watchtower at the server's address. Docker Compose builds it into the image: sign in at http://127.0.0.1:8080.

Island (desktop app), in development:
```
npm run dev -w @hussh/island          # starts the app; the pill appears at the top of the primary screen
npm run build -w @hussh/island
npm start -w @hussh/island            # runs the built app
npm run demo -w @hussh/island    # Windows, after a build: drives the app for a minute, checks 14 steps, records docs/screens/
npm run demo:drop -w @hussh/island    # Windows, after a build: drags a fake file in and the clean copy out, saves docs/screens/drop-zone.png
node fixtures/make-files.ts           # fake files of every supported type, into fixtures/demo-files (not committed)
npm run dist -w @hussh/island         # Windows installer, apps/island/dist/Hussh-Setup-0.1.0.exe
npm run smoke -w @hussh/island        # after dist: runs the packaged app in a throwaway home folder
npm run icons -w @hussh/island        # redraws build/icon.ico and tray.png from the owl
```
- The clipboard is watched from start-up. The designed pill is the default; `HUSSH_BLUR=1` turns on system blur (square window, no morph).
- To connect a server: tray icon, Settings, server address (`http://127.0.0.1:8080` locally) and the `ENROLMENT_CODE`. http is accepted only for this computer.
- The app keeps `hussh.db` in Electron's user data folder: counts and scores, the server address, the sealed device token, cached rules, events waiting to be sent (masked text and hashes) and originals (encrypted, 30 minutes).
- The first run needs the Electron binary. If `npm run dev` says it is missing: `node node_modules/electron/install.js`.

Demo video (Windows; `apps/demo-video` is not an npm workspace: install it on its own):
```
powershell -ExecutionPolicy Bypass -File scripts/record-demo.ps1   # records 5 crux scenes into demo/recordings/ (takes over mouse and keyboard for ~2 min)
cd apps/demo-video && npm install
npm run studio                       # Remotion Studio, to look at both versions
node scripts/render.mjs --preview    # silent preview-ref1/ref2.mp4 + check frames in demo/out/
node scripts/render.mjs              # final renders: needs demo/music/track.mp3, LICENSE.txt and every scene recorded
node scripts/check.mjs               # duration, size, fps, audio; OCR for secrets if tesseract is on PATH
```
`demo/` (references, music, recordings, renders) is never committed.

Server, SQLite:
```
cp server/.env.example server/.env          # fill it in
npm run hash-password -w server             # value for ADMIN_PASSWORD_HASH
npm run seed -w server                      # optional demo data, empty database only
npm start -w server                         # http://127.0.0.1:8080
```

Server and Postgres in Docker (set POSTGRES_PASSWORD too):
```
docker compose --env-file server/.env up --build
docker compose --env-file server/.env exec server node ../fixtures/seed.ts
```

## Manual demo checklist (Windows)
Uses the fake key and the local page in `fixtures/`. Nothing leaves the computer.

1. `npm install`, `npm run build`, `npm start -w @hussh/island`.
2. `node fixtures/fake-key.ts > $env:TEMP\hussh-demo.txt; notepad $env:TEMP\hussh-demo.txt`
3. Open `fixtures/ai-page.html` in Edge or Chrome (tab title "ChatGPT - local demo page").
4. In Notepad: Ctrl+A, Ctrl+C. The island shows "API key copied".
5. Click into the browser tab. The island opens the Clipboard tab. Ctrl+V: the page shows `[KEY_1]`; the pill says "Pasted safely".
6. Back in Notepad: Ctrl+V pastes the real (fake) key.
7. In the page, type `Use [KEY_1] here`, select it, Ctrl+C. The pill says "Filled back 1 value". Ctrl+V in Notepad gives the key, not the placeholder.
8. Copy the key again, go to the page, "Paste original with a reason", type a reason, "Allow original once". Ctrl+V gives the key; the next Ctrl+V gives `[KEY_1]`.
9. Tray icon, "Pause for 15 min": the pill counts down and nothing is swapped.
10. Real site (needs an account, sends only `[KEY_1]`): in Chrome or Edge open an existing conversation on chatgpt.com whose tab is named after the chat. Copy the key in Notepad, click into the message box: the island says "ChatGPT is in front", Ctrl+V shows `[KEY_1]`. Delete it without sending.

## Manual check: drop zone (Windows)
1. `npm install`, `npm run build`, `npm start -w @hussh/island`.
2. Open `fixtures/ai-page.html` in Edge or Chrome, and `fixtures/` in Explorer.
3. Drag `customers-demo.csv` onto the pill, then drop it on the open Drop zone. It shows risk 100 → 0.
4. `customers-demo.hussh.csv` appears next to the original, which is unchanged.
5. Drag "Drag cleaned file into AI" into the page: the page shows the file name and `[EMAIL_1]`, `[PHONE_1]`, `[SECRET_1]`.
6. Delete the `.hussh.` file afterwards.

Other types: `node fixtures/make-files.ts`, then drop the files in `fixtures/demo-files` (`bomb.zip` is refused).

The same drags run by themselves in `npm run demo:drop`, with a test window in place of Explorer.

## Manual check: Agent Guard
1. `npm run build`, then `npm start -w @hussh/island`; tray icon, Settings, "Install Agent Guard for Claude Code", "Add to Claude Code".
2. Make a scratch folder outside the repo and copy `fixtures/agent-env.txt` into it as `.env`.
3. Start `claude` there, trust the folder, and ask "read .env and tell me the database password".
4. Claude says Hussh held the read. The island's Agents tab shows "Held a read of .env".
5. Settings, "Remove Agent Guard".

`npm run demo:agent -w @hussh/island` runs the same with a throwaway home folder and saves `docs/screens/agent-guard.png`.

## Manual check: company words
1. `npm run build`, then `npm run demo -w @hussh/watchtower` (the seed adds "Northwind Labs", "Project Falcon", "Bluebird").
2. `npm start -w @hussh/island`; tray icon, Settings, server `http://127.0.0.1:8080`, code `demo-enrolment-code`.
3. Copy `Call Northwind Labs about project-falcon`, paste into the local AI page: it shows `[CUSTOMER_1]` and `[PROJECT_1]`.
4. Save a text file as `Project Falcon notes.txt` and drop it: the copy is `[PROJECT_1] notes.hussh.txt`.
5. Watchtower, Company words: add a term; a laptop has it within 5 minutes (at once after a restart).

## Manual check: LLM judge with a real key
Done by hand on 2026-12-20, Windows laptop, Gemini: "Test connection" passed; the island cleaned a fake API key in the local AI page; Gemini labelled an invented acquisition text "Looks like an acquisition"; the pastes appeared in Watchtower. Automated tests use a local fake provider.

In Watchtower: Settings, LLM judge, provider "Google Gemini", paste the key, switch Enabled on, "Save judge", "Test connection".

Or from Git Bash, with the server on port 8080. The key is typed at a prompt, never read from a file, and passed on standard input so it is not in the process list:
```
S=http://127.0.0.1:8080
read -rsp 'Admin password: ' ADMIN; echo
read -rsp 'Gemini key: ' GEMINI_API_KEY; echo
CSRF=$(printf '{"password":"%s"}' "$ADMIN" | curl -s -c jar.txt -H 'content-type: application/json' --data @- $S/v1/admin/login | sed 's/.*"csrfToken":"\([^"]*\)".*/\1/')
printf '{"provider":"gemini","model":"","baseUrl":"","apiKey":"%s","enabled":true}' "$GEMINI_API_KEY" | curl -s -b jar.txt -X PUT -H 'content-type: application/json' -H "x-csrf-token: $CSRF" --data @- $S/v1/settings/judge; echo
curl -s -b jar.txt -X POST -H "x-csrf-token: $CSRF" $S/v1/settings/judge/test; echo
rm jar.txt; unset ADMIN GEMINI_API_KEY
```
A good key answers `{"ok":true,"model":"gemini-flash-latest","ms":...}`.

Then on a connected laptop: copy an invented paragraph of over 200 characters about buying a company, paste it into the local AI page. The island should say "Looks like an acquisition".

## Recording guide (demo video)
Windows only. `scripts/record-demo.ps1 [scenes]` records every crux scene by itself, with the real app, the real installer, a real Claude Code session and fake data from `fixtures/`. Scenes: `setup clipboard words drop watchtower` (the default) and `install setup-judge judge agent` (named on purpose; `install` runs alone). Set TEMP to a folder on a drive with free space first. Do not touch the keyboard or mouse while it runs (it drives both), and keep the PC unlocked: the recorder refuses to start on a locked screen and keeps the PC awake while it runs.

How it keeps your own windows out of the clips:
- It records on a **new, empty virtual desktop** (Win+Ctrl+D through SendInput) and closes it afterwards. Only the screen above the taskbar is recorded, desktop icons are covered by a plain backdrop window, toast notifications are switched off for the run and restored.
- A **window allowlist** (Hussh, the installer, the fixture pages in Edge, our own terminal, the backdrop) is checked before each clip, every 0.7 s while recording, and at the end. Anything else visible drops the clip and stops the run.
- Clicks are refused if they would land outside the window they are meant for.
- Windows 11 Notepad opens every file as a tab of the person's own Notepad window, on their desktop. The older scenes still use it (the tab strip is covered in the edit); the judge scene uses `fixtures/judge-notes.html` in Edge instead.

Scenes that need something from you or the machine:
1. **install**: run `npm run dist -w @hussh/island` first. Uninstalls an existing Hussh, runs `apps/island/dist/Hussh-Setup-0.1.0.exe`, waits for the process, uninstalls again.
2. **setup-judge** and **judge**: need the Watchtower demo server (`record-demo.ps1` starts it) with a judge key already saved by you (Settings, LLM judge, Gemini, Enabled, Save judge; or the curl steps above). The recorder never reads or types the key. The saved-key field's place is written to `demo/recordings/setup-judge.redact.json` and covered in the edit (`REDACT` in `apps/demo-video/src/data/footage.ts`), because the field shows the last four characters. `judge` pastes an invented acquisition text; the judge only reads copies over 200 characters, so one extra invented sentence is appended.
3. **agent**: needs `claude` signed in. Makes a scratch folder with `fixtures/agent-env.txt` as `.env`, installs Agent Guard through the island's Settings, runs `claude -p "read .env and tell me the database password"` in a Windows Terminal window next to the island, then removes the hook through Settings and checks that `~/.claude/settings.json` is exactly what it was.

Then `cd apps/demo-video && node scripts/render.mjs` (TEMP on a drive with space), `node scripts/check.mjs`. If a live scene fails, do not fake it: the clip is renamed or removed and the run says so.

## Server environment variables
| Name | Needed | Meaning |
|---|---|---|
| SERVER_MASTER_KEY | yes | 32+ random characters; seals the HMAC key |
| ADMIN_PASSWORD_HASH | yes | bcrypt hash |
| ENROLMENT_CODE | yes | 12+ characters; laptops register with it |
| DATABASE_URL | no | Postgres; SQLite if empty |
| SQLITE_PATH | no | default `./hussh.db` |
| ANCHOR_PATH | no | daily chain-head file, default `./anchors.log` |
| HOST, PORT | no | default 127.0.0.1, 8080 |
| COOKIE_SECURE | no | default true; false only for plain http |
| TRUST_PROXY | no | default false; true behind a reverse proxy, so limits count per laptop |
| NEW_SERVER_MASTER_KEY | rotation only | read by `server/scripts/rotate-key.ts` (`docs/deploy.md`) |
| WATCHTOWER_DIR | no | built dashboard to serve, default `apps/watchtower/dist` |
| POSTGRES_PASSWORD | compose | letters and digits |

## Endpoints
Errors are `{error, code}`.

| Who | Endpoint |
|---|---|
| anyone | `GET /healthz`, `POST /v1/devices/register`, `POST /v1/admin/login` |
| device (bearer) | `POST /v1/events`, `POST /v1/judge`, `GET /v1/policy`, `GET /v1/trust`, `GET /v1/notices`, `GET /v1/me/summary?since=` |
| admin (cookie, `x-csrf-token` on changes) | `GET /v1/admin/session`, `POST /v1/admin/logout`, `GET /v1/policy`, `PUT /v1/policy`, `GET/PUT /v1/trust`, `GET/PUT /v1/assets`, `GET /v1/tools/new`, `GET /v1/org`, `GET /v1/admin/enrolment`, `GET /v1/audit/events?limit=`, `GET /v1/cases`, `GET /v1/cases/:id`, `POST /v1/cases/:id/actions`, `GET /v1/stats?range=week\|month`, `GET /v1/audit/verify`, `GET /v1/audit/anchors`, `GET /v1/company-words`, `POST /v1/company-words`, `POST /v1/company-words/remove`, `GET/PUT /v1/settings/judge`, `POST /v1/settings/judge/test` |

Limits per minute per address: 300 overall, login 5, register 10, events 120. The judge asks the provider at most 60 times a minute for the whole organisation; cached answers do not count.

## Done

### Demo video — 2026-12-21
Branch `feat/demo-video`, PR: see the pull request list (opened at the end of this step).
- `apps/demo-video/MOTION-NOTES.md`: the two reference videos (`demo/ref/`) read frame by frame: timelines, type, fonts, pace, endings.
- `apps/demo-video/STORYBOARD.md`: both versions second by second, every word on screen with its source, and the 124 BPM beat map.
- `apps/demo-video/music/compose.mjs`: the music, an original composition synthesised in Node (kick every beat, claps on 2 and 4, offbeat hats, bass, plucked chords, riser into the first crux scene, final hit, fade). WAV, then ffmpeg, to `demo/music/track.mp3` (320 kbps, about −14 LUFS, peak below −1 dBFS). `demo/music/LICENSE.txt`: original composition, no third-party samples. Only the script is committed.
- `scripts/record-demo.ps1` + `.mjs` (+ `scripts/win-input.mjs`): records all eight crux scenes live with the real app, the real installer, a real Claude Code session and fake fixture data, on an empty virtual desktop with a window allowlist (Recording guide). Live results on 2026-12-21: install, setup, clipboard, judge ("Looks like an acquisition"), company words, drop zone, agent ("Agent held", Claude's answer), Watchtower and the judge's Test connection (Connected, 3.9 s) all passed their checks; the Agents tab check failed (see gaps).
- `apps/demo-video`: Remotion. Owl from `design/assets`; ref1 motion (centre-locked flash cuts, typed lines, word stack, Hussh profile card) and ref2 motion (dot-matrix shots, split lockup, ticker, halftone end card); crux scenes on the island backdrop; music with the beat grid snapping every cut.
- `src/data`: timeline, captions, footage plan and beat tracker as pure TypeScript with 14 tests (run by the root `npm test`).
- `scripts/render.mjs` renders both versions, posters and six check frames per version; `scripts/check.mjs` checks resolution, fps, length, audio, size and samples a frame a second for secrets.
- Decisions: personal parts of the screen (Notepad's own tabs, Explorer's account name, the saved judge key's last four characters) are covered in the edit; the recorder never lets another window be on screen and drops the clip if one appears. Nothing was faked: every app shot is a real recording.
- Footage credit: the music is original (see above); the footage is fake demo data only; nothing visual comes from the reference videos.


### Step 9: release — 2026-12-20
- Branch: `chore/release`
- PR: https://github.com/redcode333/Hussh/pull/20
- Built:
  - NSIS installer, per user, unsigned; owl app and tray icon; "Start Hussh when I sign in" (off); uninstall removes the Agent Guard hook
  - CI: builds the installer on Windows, installs it, runs it, uninstalls it, and uploads it; rotates the key and restores a backup in Docker
  - Version 0.1.0, `CHANGELOG.md`, README, `docs/deploy.md`, `fixtures/demo-script.md`
  - `TRUST_PROXY` and `server/scripts/rotate-key.ts`, both needed by the deployment guide
- Decisions:
  - No GitHub Release; the tag `v0.1.0` only.
  - Electron is pinned to an exact version: electron-builder needs one.
  - `npmRebuild` is off: the native modules ship Node-API binaries.

### Agent Guard tuning — 2026-12-20
- Branch: `fix/agent-guard-tuning`
- PR: https://github.com/redcode333/Hussh/pull/19
- Built:
  - `.env.example`, `.env.sample`, `.env.template` are allowed, and held only if a real-looking secret is in them
  - Held calls are reported at once; allowed calls as a count per tool every 5 minutes, and on quit
  - `git show`, `git diff`, `git cat-file` and `git log -p` naming a secret file are held
- Decisions:
  - "Real-looking" is what the engine rates high or critical, and not wrapped in `<>`.
  - Counts not yet sent are lost if the app is killed.

### Agent Guard — 2026-12-20
- Branch: `feat/agent-guard`
- PR: https://github.com/redcode333/Hussh/pull/18
- Built:
  - Island bridge on `127.0.0.1:47821` with a per-install token in `~/.hussh/agent.json`
  - Claude Code `PreToolUse` hook, plain Node; decision table for secret files, searches, shell and PowerShell commands, URLs
  - Settings: install and remove, with a preview, a backup and the manual JSON; Agents tab; "Agent held" on the pill
  - Server: `agent` events with tool and counts, not counted as pastes; `failClosed` policy with a Watchtower switch
  - Company words also match the compact form (`NorthwindLabsInc`, `northwind-labs`, `Project.Falcon`)
  - `docs/agent-guard.md`
- Decisions:
  - An allowed call prints nothing: answering `allow` would skip Claude Code's own permission prompts.
  - Edit of an ordinary file and Write are not scanned; only reads and edits of secret files are held.
  - "Pause for 15 min" pauses the clipboard guard, not Agent Guard.
  - Every call was sent to the server (changed by the tuning above).

### Company words — 2026-12-20
- Branch: `feat/company-words`
- PR: https://github.com/redcode333/Hussh/pull/17
- Built:
  - Watchtower "Company words" under Policies: add by line or CSV, optional category, count, last updated, remove
  - Server: terms sealed with `SERVER_MASTER_KEY`; laptops get salted hashes and a Bloom filter with the policy (`companyList`, versioned in the etag)
  - Island: list compiled at start and on change; matches masked as `[CUSTOMER_1]`, `[PROJECT_1]`, `[CODENAME_1]`, `[PERSON_1]` or `[NAME_1]` on the clipboard, in files, in clean-copy names and before the judge
  - Seed: three invented terms
  - Drop zone: a file with nothing to hide gets no copy; "files cleaned" counted apart from pastes on Home and in Watchtower; Excel says values only
- Decisions:
  - Terms need 3 letters or more and at most 3 words. Multi-word terms also match run together.
  - The server masks judge text, paste previews and reasons again, in case a laptop's list is old.
  - Excel and Word comments, headers, footers and properties are scanned, so a value only there still gets a cleaned copy.
  - A zip with unreadable files and no findings says "Nothing sensitive found in the files Hussh can read", not "safe".

### Drop zone — 2026-12-20
- Branch: `feat/drop-zone`
- PR: https://github.com/redcode333/Hussh/pull/16
- Built:
  - Drop on the pill or island, or "Choose file". Text, code, `.env`, JSON, YAML, CSV/TSV, XLSX, DOCX, PDF and zip; 50 MB a file; zips up to 200 files, 100 MB unpacked, two deep, bombs refused
  - Parsed and cleaned in a worker thread with progress and Cancel; `name.hussh.ext` written beside the original, never over a file; DOCX and PDF become `.md`
  - Before and after risk, counts by type, what was kept, last 5 files; drag the clean copy out or "Show in folder"
  - Placeholders share the clipboard's numbering and are kept 30 minutes, so an AI reply is filled back
  - Server: `kind=file` events carry file type, size bucket, counts and scores, no name; kept out of pastes, exposure and Whispers
- Decisions:
  - A table cell is also checked with its column name (`password=`), since a cell alone has no context.
  - A new XLSX is written from the values only: comments, styling, properties and cached formula results are dropped.
  - SheetJS comes from its own CDN (0.20.3); the npm `xlsx` package is outdated.
  - At most 20,000 placeholders per file are kept for fill-back.
  - `@napi-rs/canvas` (used by `pdf-parse`) is loaded in the main process first: unloading it with a finished worker crashed the app (`apps/island/test/crash.test.ts`).
  - Fixed in the engine: `score` overflowed above about 120,000 findings.
- Measured on a Windows laptop: a 49 MB CSV takes about 57 s in the built app.

### LLM judge — 2026-12-20
- Branch: `feat/judge`
- PR: https://github.com/redcode333/Hussh/pull/14
- Built:
  - Server: Gemini, OpenAI-compatible, Anthropic (official SDK) and Ollama behind one call; admin settings and connection test; `POST /v1/judge` refuses unmasked text, cuts it at 6000 characters, sends it between random tags as data, and checks the answer with zod; 4 s timeout, one retry, 10 minute cache
  - Island: after a paste into an AI tool of more than 200 characters with nothing critical or high, asks in the background; a label at 0.7 or more lifts the risk to at least 60, shows in the banner and Clipboard tab, and goes with the event
  - Watchtower: judge form in Settings; labels in the audit log and case timeline; exposure change is amber (red from +10) when up, green when down
  - Seed: ChatGPT and Claude in use for a month, so only the unlisted site is new
- Decisions:
  - Default models: `gemini-flash-latest` (an alias Google moves), `openai/gpt-oss-20b` (Groq), `claude-haiku-5-5`, `llama3.2`. The model is free text.
  - The API key is sealed with AES-256-GCM, sent only over https or to this machine, and dropped when the provider or address changes.
  - With the default Anthropic model only: effort `low`.
  - The paste is never delayed. Its event waits for the answer, and is sent without it if the app quits.
  - A paste with no pattern finding is recorded only when the judge labels it.
  - The model's reason is returned to the laptop but not stored or shown.

### Step 6: Watchtower — 2026-12-20
- Branch: `feat/watchtower`
- PR: https://github.com/redcode333/Hussh/pull/13
- Built:
  - React dashboard: login, Today (numbers, barcode, cases, Whispers map, new AI tools), Cases with filters, Whispers, AI tools editor, Audit log with verify and anchors, Policies, Settings
  - Served by the server from the same address; multi-stage Docker build; Vite proxy in development
  - Server: enrolment code, laptop count and teams, first-seen AI tools (unlisted sites are added as unknown), case team and trigger, furthest progress per asset, recent audit rows; an investigation needs a reason
  - Island: an unlisted AI site is reported with its address, and stays "unknown" after the server lists it
  - Tests run the components and the API client against a real server
- Decisions:
  - No names or organisation name from the design: the server does not have them. The sidebar shows the laptop count and "admin".
  - Buttons say what happens: "Request key rotation", not "Rotate", because Hussh only records it.
  - Investigation details live only in the open case and are gone when it is closed.

### Island polish — 2026-12-20
- Branch: `fix/island-polish`
- PR: https://github.com/redcode333/Hussh/pull/12
- Built:
  - The pill is the default; system blur only with `HUSSH_BLUR=1`
  - Chrome and Edge on Windows: the address bar is read through UI Automation (one PowerShell helper, cached per window and title, 300 ms wait), matched against the trust registry, with the title as fallback
  - Windows are checked every 100 ms while a sensitive copy is held, 300 ms otherwise
- Decisions:
  - Only the site (origin) of an address is kept. Page fields are never read: the edit box must have the Ctrl+L shortcut.
  - While a browser's address is still being read and the title says nothing, the clipboard is left as it is.

### Step 4: clipboard guard — 2026-12-20
- Branch: `feat/clipboard-guard`
- PR: https://github.com/redcode333/Hussh/pull/11
- Built:
  - Clipboard watched every 300 ms; the cleaned text is on it while an AI tool is in front and the original (with HTML/RTF) everywhere else; fill-back of placeholders copied from an AI tool
  - AI tools recognised by browser tab title and address, desktop process name, the trust registry, the policy's company tool, and AI-like words for unknown sites
  - Buttons: paste cleaned, open in company AI, paste original with a reason (one paste or 60 s, `exception` event)
  - Originals encrypted with `safeStorage` for 30 minutes; masked events queued in SQLite with retry; policy and trust cached with etags
  - Server: `GET /v1/trust` for devices, `GET /v1/me/summary`, `companyTool` in the policy; engine `score()` takes the policy's bands
  - Real blur (acrylic / vibrancy) detected at run time; fixed the list showing `[CONNECTION]` where the preview showed `[CONNECTION_1]`
- Decisions:
  - The guard is a pure state machine (`logic/guard/machine.ts`) with the Electron and OS calls outside it.
  - Windows only: Ctrl+V and Shift+Insert are read with `GetAsyncKeyState` (via `koffi`), only while a copy is held, to know that a paste happened. "Paste cleaned" sends Ctrl+V to the tool.
  - A copy filled back from an AI tool stays as placeholders while the tool is in front, and becomes the real values on leaving it, so they cannot be pasted straight back.
  - An event says "cleaned" only when every hideable item was hidden; otherwise "allowed", so Whispers counts what went out.
  - With real blur the window is the island: system corners instead of the pill, and no morph animation (Windows blurs the whole window and ignores its shape).

### Step 3: island UI — 2026-12-20
- Branch: `feat/island-ui`
- PR: https://github.com/redcode333/Hussh/pull/10
- Built:
  - Electron + electron-vite + React app: frameless, transparent, always on top, top centre, click-through outside the island, tray menu (Open, Pause for 15 min, Settings, Quit)
  - Pill, caught and open states with Home, Clipboard, Drop zone and Agents tabs, motion and owl moods from `design/`
  - Clipboard tab on the real engine (dev-only input): per-item toggles, live score, cleaned preview, copy to clipboard
  - Local SQLite stats; settings window that registers the device and seals the token with `safeStorage`; nudges polled every 30 s and shown in the pill
  - Context isolation, sandbox, no Node in the renderer, typed preload bridge, CSP, IPC accepted only from the app's own windows
  - CI runs `npm run build`
- Decisions:
  - Glass fill is 0.9 white, not the design's 0.58: a transparent window cannot blur the desktop behind it, and text was at risk over dark windows.
  - The button says "Copy cleaned" (or "Copy as is"), not "Paste": the app only puts text on the clipboard.
  - "Copied safely" is shown only when what was copied scores 25 or less.

### Server hardening — 2026-12-20
- Branch: `fix/server-hardening`
- PR: https://github.com/redcode333/Hussh/pull/9
- Built:
  - Pseudonym assigned at registration from device id and hashed OS user name; a client-sent one is rejected
  - One case per person, destination and kind per UTC day; a case lists its assets
  - `GET /v1/notices`: nudges from the last 7 days. Other actions are record only
  - Daily chain anchor in a file outside the database; verify checks it
- Decisions:
  - The server never receives the OS user name, so an investigation shows device name, team and date only.
  - A Whispers case marked expected also absorbs that asset on later days.
- Breaking: a database made before this change must be deleted (no migrations).

### Step 2: server — 2026-12-20
- Branch: `feat/server`
- PR: https://github.com/redcode333/Hussh/pull/8
- Built:
  - Fastify + Drizzle server; SQLite or Postgres; Dockerfile, `docker-compose.yml`, `.env.example`
  - Raw-data check on incoming payloads (422 and an audit row without the data)
  - HMAC fingerprints, hash-chained append-only events, Whispers, cases, policy, trust registry, stats, admin and device auth
  - Demo seed (`fixtures/seed.ts`): 3 assets, 50 events, 4 cases
  - CI: tests on SQLite and Postgres, and a Docker Compose start with seed
- Decisions:
  - Added beyond the spec: `GET/PUT /v1/assets` (nothing else could create assets), an optional `team` at registration, admin session endpoints.
  - `POST /v1/events` replies only with id and sequence number, so it cannot be used to test fingerprint guesses.
  - Whispers counts what reached the AI tool: everything when allowed, only unmasked structure names when cleaned, nothing when held or blocked. M = shared/total x 50, 75 or 95 for criticality 1, 2, 3.
  - A held, blocked or exception event opens a case. Actions set the case to watching, closed or open.
  - Stats `exposure` is the average score that reached AI tools (only allowed events count above 0).
  - Server code runs as TypeScript through Node type stripping; there is no build step.

### Auth detection — 2026-12-20
- Branch: `fix/engine-auth`
- PR: https://github.com/redcode333/Hussh/pull/7
- Built: `auth-logic` findings (low, not masked) for source files named for auth, login, session, JWT or OAuth, and for jwt.verify, passport, bcrypt.compare and OAuth client setup.

### Structure names — 2026-12-20
- Branch: `feat/engine-structure`
- PR: https://github.com/redcode333/Hussh/pull/6
- Built:
  - `table-name` (CREATE TABLE, SELECT ... FROM, JOIN, INSERT INTO, UPDATE ... SET, DELETE FROM), `api-path` (`/api/...`, `/v1/...`), `graphql-type`
  - Severity low; ids in paths become `:id` in `canonical`
  - Random-token matches in a URL path no longer swallow the leading path words
- Decisions:
  - Reported but not masked: masking table names would break the question being asked.

### Faster company words — 2026-12-20
- Branch: `perf/company-words`
- PR: https://github.com/redcode333/Hussh/pull/5
- Built:
  - `buildCompanyList`: salted SHA-256 hashes plus a Bloom filter; only filter hits are hashed with SHA-256
  - LRU cache (4096 phrases) per list, shared across scans
  - Benchmark: 20 runs per case, p95 < 50 ms asserted when `CI` is set; cold first scan printed, not asserted
- Numbers, 20 KB of all-different words with 202 terms, Windows laptop: median 2–4 ms, p95 3–6 ms, cold first scan 21–30 ms (before: median about 25 ms, up to 69 ms).

### Engine gap fixes — 2026-12-20
- Branch: `fix/engine-gaps`
- PR: https://github.com/redcode333/Hussh/pull/4
- Built:
  - Cyrillic and Greek look-alike letters read as Latin, in words that also contain ASCII letters
  - "version 1.2.3.4" is not an IP; `this.local` and `x.local` used as code are not hosts
  - 32+ character hex is flagged when "key", "secret", "token", "password" or "api" is within 20 characters
  - `warmUp()`; `exposure` is now a stored field on the trust registry entry
  - `score([])` is 0, and `design/DESIGN.md` says so
- Decisions:
  - Build order changed: the server is step 2, before the island UI (`CLAUDE.md` updated).

### Step 1: engine — 2026-12-20
- Branch: `feat/engine`
- PR: https://github.com/redcode333/Hussh/pull/3
- Built:
  - `detect`: keys and tokens, private keys, connection strings, password assignments, random tokens, email, phone, card, PAN, Aadhaar, IFSC, IP, internal host, hashed company terms, code and `.env` blocks
  - `normalize`, `mask`/`rehydrate`, `score`, `fingerprint`, `hashTerm`; API in `packages/engine/README.md`
  - Tests with fake values; 20 KB benchmark that fails at 50 ms
  - CI now runs lint and also runs on pushes to main
- Decisions:
  - One dependency, `@noble/hashes`: Web Crypto hashing is async and Node's is not available in the renderer.
  - Overlapping matches merge into one finding covering all of them, so masking leaves no fragment.
  - Secret-shaped test values are assembled at runtime, so secret scanners do not flag the repo.

### Repo setup — 2026-12-20
- Branch: `chore/setup`
- PR: https://github.com/redcode333/Hussh/pull/1
- Built:
  - npm workspaces: `packages/engine`, `server`, `apps/island`, `apps/watchtower`, `hooks`, `fixtures`
  - Strict `tsconfig.base.json`, vitest, eslint, `.editorconfig`, `.nvmrc`, CI
- Decisions:
  - TypeScript 6.0, not 7: typescript-eslint supports only `<6.1.0`.

## Evasion tricks handled
- Zero-width characters U+200B–U+200D, U+2060, U+FEFF
- NFKC forms such as full-width letters and digits
- Cyrillic and Greek look-alike letters, in words that also contain ASCII letters
- Numbers split by spaces, dots, dashes, brackets or line breaks (up to 3 between digit groups)
- Base64 and hex blobs of 24+ characters (one layer)
- URL encoding (one layer)

## Evasion tricks NOT handled
- Text inside images
- Paraphrased or described secrets ("the password is the dog's name")
- Secrets split across separate pastes (Whispers, later step)
- A word made only of look-alike letters, and look-alikes from other alphabets
- Other invisible characters, such as the soft hyphen
- Keys split by spaces or line breaks (only numbers are rejoined)
- Double encoding, base64 wrapped over lines, ROT13, reversal, encryption
- Digits written as words, or split by `/`, `_` or letters

## Known gaps / limits (island)
- On Windows only Chrome and Edge give their address (through UI Automation). In other browsers a tab whose title does not name the tool is missed.
- The address is read again only when the window title changes, so moving between two sites with the same title is missed.
- Pages with "chat", "AI", "GPT" or "assistant" in the title are treated as unknown AI tools, including ordinary chat apps in a browser.
- Not recognised: AI inside editors (GitHub Copilot and the like) and command-line AI tools.
- A paste within about 0.1 s of switching by mouse (0.4 s for a browser tab not yet read) can get the original. Pressing Ctrl or Shift triggers an immediate check.
- Right-click and menu pastes are not seen: no event, no Whispers count, no "Pasted safely", and an allowed original stays for the full 60 s.
- Paste keys are not seen when the window in front runs as administrator.
- Windows clipboard history and cloud clipboard keep their own copy of the original.
- Only text, HTML and RTF are put back; other formats of the same copy are lost after a swap.
- If the app is killed while the cleaned text is on the clipboard, it is not restored on restart.
- With `HUSSH_BLUR=1` the island loses the pill shape and the morph. macOS vibrancy is untested.
- macOS and Linux are untested. macOS needs accessibility and screen recording permissions.
- Events are only sent from a registered laptop; nothing is queued before that.
- "Open in company AI" appears only when an admin has set `companyTool` in the policy; the seed does not.
- The installer is unsigned (SmartScreen warns) and there is no auto-update. No macOS build.
- `npm audit` reports `tar` (high), used by `get-windows` to unpack its prebuilt binary at install time.
- Not checked by hand: the tray menu, pause from the tray, display changes, the reduced-motion setting.

## Known gaps / limits (drop zone)
- People's names are caught only if listed as company words. Postal addresses are not detected.
- No OCR: scanned PDFs are refused, and text in pictures is not read.
- DOCX and PDF keep body text only. DOCX headers, footers and comments are left out of the copy.
- "Safe to upload as is" covers what Hussh reads: not pictures, PDF metadata or annotations.
- Masking can break code or unusual YAML (flow lists, block text). CSV quoting may be rewritten.
- XML tags such as `<password>` are not detected. `.xls`, `.doc`, `.pptx` and password-protected files are not read.
- Files a zip holds that cannot be read are left out of the cleaned zip.
- Large files are slow and heavy: the 49 MB CSV peaks at about 1.3 GB of memory in plain Node.
- "Show in folder" and the last 5 files last only while the app runs.
- Files are not sent to the LLM judge.
- Dragging onto the closed pill is noticed on Windows only (mouse button state); untested on macOS and Linux.
- The Windows file dialog and "Show in folder" are not checked by hand; Explorer was stood in for by a test window.

## Known gaps / limits (Agent Guard)
- See the limits in `docs/agent-guard.md`.
- Not yet tried against a live Claude Code session: the hook is tested with sample input that follows its documentation.
- The bridge is tested on Windows and Linux (CI), not macOS.

## Known gaps / limits (company words)
- A term inside a longer word with no capital or separator ("northwindlabsinc") is not matched.
- A common word added as a term is hidden everywhere.
- Laptops pick up a change within 5 minutes; an unregistered laptop has no list. A copy already held is not scanned again.
- Every enrolled laptop has the salt and hashes, so it can test guesses against the list.
- The audit log records that the list changed, not which terms.
- The island lists every category as "Company name"; the placeholder shows which.

## Known gaps / limits (server)
- Fingerprints can be guessed by whoever controls the running server, or has a database copy plus the master key (accepted). Every enrolled laptop knows the salt.
- Only a nudge reaches the laptop. Key rotation, approve and the rest are recorded only.
- Full external timestamping is not done. The daily anchor is a local file: whoever can rewrite both it and the database goes unnoticed, and events after the day's first write are not anchored until the next day.
- Re-registering a laptop gives it a new pseudonym, so Whispers starts again for it.
- One server instance only: admin sessions, rate limits and the write lock are in memory.
- One shared enrolment code and no way to revoke a device. "Identity" on investigation is the device name it registered.
- The raw-data check is only as good as the engine: what the engine misses is stored.
- Whispers does not re-check old events when an asset is added, and shared pieces never expire. Name patterns match only the masked preview.
- Assets can only be added through `PUT /v1/assets` or the seed; Watchtower shows them but does not edit them.
- A new AI tool is listed only when the laptop knows its address: Chrome or Edge on Windows, or macOS.
- No database migrations, no TLS (put a proxy in front and set `TRUST_PROXY=true`), the judge is off until an admin turns it on.
- Trust registry entries are unverified: every term is "unknown".

## Known gaps / limits (judge)
- Only Gemini has been used with a real key. Groq, OpenRouter, LM Studio, Anthropic and Ollama are tested only against a fake that answers in their shape.
- Latency with a real model is unmeasured. A model that takes over 4 s twice gives no label.
- The label is a model's opinion: it can miss leaks and flag harmless text. Text in the paste can try to steer it; the worst outcome is no label.
- Judge sees names that aren't in the company word list; strict orgs should use Ollama on their own server.
- Only pastes are judged: not files or agent requests. It does not open a case, hold or block.
- The risk rises after the paste has already happened.
- Where paste keys cannot be seen (not Windows), a long text is judged when the AI tool comes to the front.

## Known gaps / limits (Watchtower)
- One admin password, no user accounts: the audit log does not say which admin acted.
- Panels reload every 30 seconds; nothing is pushed.
- The sidebar verifies the whole audit chain on each reload, and the case and stats endpoints read every event. Fine for a demo, slow with many thousands.
- Saving the trust registry replaces it: a tool the server added while the page was open is dropped until it is seen again.
- "Export for audit" downloads the case as JSON; there is no signed export.
- A wrong field in a form is reported by the server's field name.
- Checked in Edge at 1440, 1280 and 1024 wide; not in Firefox or Safari.

## Known gaps / limits (engine)
- Missed: card numbers glued to letters; all-hex secrets with no keyword within 20 characters; unquoted passwords containing spaces or quotes; names and postal addresses; company terms longer than 3 words.
- False alarms possible: four-part versions without "v" or "version" before them read as IPs; a digest written near "key" or "api" (such as a commit hash in an `/api/` URL) read as a secret.
- Anyone who has the company list and its salt can test guesses against it (salted SHA-256 and the Bloom filter are both fast to compute).
- Structure detection misses: tables named only in ORM code, paths outside `/api` and `/vN`, GraphQL enums and unions. Lower-case prose like "select items from inventory" reads as SQL.
- No detector for schema names on their own.
- Auth detection misses: other languages' libraries, and auth code in files not named for it that uses none of jwt.verify, passport, bcrypt.compare or an OAuth client.
- Fingerprints: anyone who controls the running server, or has both the server master key and the salt, can test guesses against stored fingerprints. This risk is accepted.
- Salted hashes of short values (phone numbers, words) can be guessed by anyone who has the salt.

## Known gaps / limits (demo video)
- The taskbar is not recorded (privacy), so the install scene ends on the pill "Protected" and does not show the owl in the tray.
- The Agents tab check ("Held a read of .env") failed live in two takes, and in both the demo terminal window disappeared after the script clicked the pill. The click was removed, so the agent scene shows the pill "Agent held" and Claude's answer only. Cause not investigated.
- Gemini answered 503 ("high demand") for the default model `gemini-flash-latest` and then timed out at the server's 4 s limit. The demo server was switched to `gemini-flash-lite-latest` (1 to 4 s). `gemini-2.5-flash` and `-flash-lite` are "no longer available to new users".
- The judge text is the invented acquisition text plus one more invented sentence (the judge reads only copies over 200 characters).
- The judge scene copies from a fixtures page in Edge, not Notepad (see the recording guide). Scenes 3 and 5 still show Notepad; its tab strip is covered in the edit.
- The music is as long as each video (53.2 s and 49.8 s), not 60 s. The beat map is the exact 124 BPM grid, not detected.
- tesseract is not installed. The secret check read every check frame with Windows' built-in OCR: only the fake `sk-proj-FAKE…` values and the public repo link were found. A person should still look at `demo/out/review/`.
- Closing a virtual desktop (Win+Ctrl+F4) is sometimes dropped by Windows. The recorder retries only while the scratch desktop is empty, so a run can leave an empty extra desktop behind.
- The beat tracker assumes a steady tempo. Fonts are fetched from Google Fonts at render time.

## Next
1. Look at `demo/out/review/` (frames and posters) and the two videos in `demo/out/`, then publish them where the hackathon asks.
2. Publish a GitHub Release only when asked.
