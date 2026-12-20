# hack.md

## Status
Merged: repo setup, step 1 engine and its follow-ups, step 2 server (feat/server), server hardening, step 3 island UI (feat/island-ui). Next: step 4, clipboard guard.

## Push rule
No `Co-Authored-By`, collaborator or AI attribution lines in commits, squash messages or PR text. Applies to every push.

Never commit to main. Every change, including docs, goes through a branch and a PR.

## How to run
Node 22.18 or later (`.nvmrc`).

```
npm install
npm test                        # engine, server, island and repo tests (server on SQLite)
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/db npx vitest run server   # server on Postgres
npm run typecheck
npm run lint
npm run build                   # builds the island into apps/island/out
```

Island (desktop app), in development:
```
npm run dev -w @hussh/island          # starts the app; the pill appears at the top of the primary screen
npm run build -w @hussh/island
npm start -w @hussh/island            # runs the built app
npm run screenshots -w @hussh/island  # after a build: writes docs/screens/
```
- Open the pill, then the Clipboard tab. The "try it" box (development only) runs the real engine on pasted text; "Try as a copy" shows the caught state.
- To connect a server: tray icon, Settings, server address (`http://127.0.0.1:8080` locally) and the `ENROLMENT_CODE`. http is accepted only for this computer.
- The app keeps `hussh.db` in Electron's user data folder: counts and scores, the server address and the sealed device token. No text, no values.
- The first run needs the Electron binary. If `npm run dev` says it is missing: `node node_modules/electron/install.js`.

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
| POSTGRES_PASSWORD | compose | letters and digits |

## Endpoints
Errors are `{error, code}`.

| Who | Endpoint |
|---|---|
| anyone | `GET /healthz`, `POST /v1/devices/register`, `POST /v1/admin/login` |
| device (bearer) | `POST /v1/events`, `GET /v1/policy`, `GET /v1/notices` |
| admin (cookie, `x-csrf-token` on changes) | `GET /v1/admin/session`, `POST /v1/admin/logout`, `GET /v1/policy`, `PUT /v1/policy`, `GET/PUT /v1/trust`, `GET/PUT /v1/assets`, `GET /v1/cases`, `GET /v1/cases/:id`, `POST /v1/cases/:id/actions`, `GET /v1/stats?range=week\|month`, `GET /v1/audit/verify`, `GET /v1/audit/anchors` |

Limits per minute per address: 300 overall, login 5, register 10, events 120.

## Done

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
- No clipboard watching, active-window detection, file cleaning or Agent Guard. The Drop zone and Agents tabs say so.
- "Pause for 15 min" only changes the label: nothing is watched yet.
- The try-it box exists only in unpackaged runs, so a packaged app would have no way to give it text. There is no packaging yet.
- The tool is chosen by hand (personal or company). The server's trust registry is not used: there is no device endpoint for it. The server policy's bands are not used.
- No company word list is loaded, so codenames are not detected in the app.
- Events that could not be sent are not retried.
- The Home tab has no Whispers data: there is no device endpoint for it.
- Not checked by hand: the tray menu, click-through with a real mouse, display changes, the OS reduced-motion setting, macOS and Linux.
- Screenshots have a plain backdrop added by the screenshot script; the real window is transparent.

## Known gaps / limits (server)
- Fingerprints can be guessed by whoever controls the running server, or has a database copy plus the master key (accepted). Every enrolled laptop knows the salt.
- Only a nudge reaches the laptop. Key rotation, approve and the rest are recorded only.
- Full external timestamping is not done. The daily anchor is a local file: whoever can rewrite both it and the database goes unnoticed, and events after the day's first write are not anchored until the next day.
- Re-registering a laptop gives it a new pseudonym, so Whispers starts again for it.
- One server instance only: admin sessions, rate limits and the write lock are in memory.
- One shared enrolment code and no way to revoke a device. "Identity" on investigation is the device name it registered.
- The raw-data check is only as good as the engine: what the engine misses is stored.
- Whispers does not re-check old events when an asset is added, and shared pieces never expire. Name patterns match only the masked preview.
- Policy bands are served but the engine's `score()` still uses fixed bands.
- No database migrations, no TLS (put a proxy in front, which also changes what rate limits see), no `/judge`.
- Trust registry entries are unverified: every term is "unknown".

## Known gaps / limits (engine)
- The Watchtower app and the agent hook do not exist yet.
- Missed: card numbers glued to letters; all-hex secrets with no keyword within 20 characters; unquoted passwords containing spaces or quotes; names and postal addresses; company terms longer than 3 words.
- False alarms possible: four-part versions without "v" or "version" before them read as IPs; a digest written near "key" or "api" (such as a commit hash in an `/api/` URL) read as a secret.
- Anyone who has the company list and its salt can test guesses against it (salted SHA-256 and the Bloom filter are both fast to compute).
- Structure detection misses: tables named only in ORM code, paths outside `/api` and `/vN`, GraphQL enums and unions. Lower-case prose like "select items from inventory" reads as SQL.
- No detector for schema names on their own.
- Auth detection misses: other languages' libraries, and auth code in files not named for it that uses none of jwt.verify, passport, bcrypt.compare or an OAuth client.
- Fingerprints: anyone who controls the running server, or has both the server master key and the salt, can test guesses against stored fingerprints. This risk is accepted.
- Salted hashes of short values (phone numbers, words) can be guessed by anyone who has the salt.

## Next
Step 4 on `feat/clipboard-guard`: the clipboard watcher and active-window detection.
- On a sensitive copy show the caught state; when an AI tool is in front, put the cleaned text on the clipboard and offer "Paste original with a reason" (event kind `exception`).
- Respect the 15-minute pause.
