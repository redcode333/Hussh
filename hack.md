# hack.md

## Status
Merged: repo setup, step 1 engine (feat/engine), engine gap fixes, faster company words (perf/company-words), structure names (feat/engine-structure), auth detection (fix/engine-auth). Next: step 2, server (feat/server).

## Push rule
No `Co-Authored-By`, collaborator or AI attribution lines in commits, squash messages or PR text. Applies to every push.

Never commit to main. Every change, including docs, goes through a branch and a PR.

## How to run
Node 22 (`.nvmrc`; 22.18 or later to import the engine without a bundler).

```
npm install
npm test                                   # all tests, including the benchmark
npx vitest run packages/engine             # engine tests only
npx vitest run benchmark --disableConsoleIntercept   # print scan times
npm run typecheck
npm run lint
npm run build                              # does nothing yet: no build scripts
```

No app can be started yet.

## Done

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

## Known gaps / limits
- No apps yet. Every workspace except `packages/engine` is empty.
- Missed: card numbers glued to letters; all-hex secrets with no keyword within 20 characters; unquoted passwords containing spaces or quotes; names and postal addresses; company terms longer than 3 words.
- False alarms possible: four-part versions without "v" or "version" before them read as IPs; a digest written near "key" or "api" (such as a commit hash in an `/api/` URL) read as a secret.
- Anyone who has the company list and its salt can test guesses against it (salted SHA-256 and the Bloom filter are both fast to compute).
- `warmUp()` exists but nothing calls it yet: there is no island.
- Structure detection misses: tables named only in ORM code, paths outside `/api` and `/vN`, GraphQL enums and unions. Lower-case prose like "select items from inventory" reads as SQL.
- No detector for schema names on their own.
- Auth detection misses: other languages' libraries, and auth code in files not named for it that uses none of jwt.verify, passport, bcrypt.compare or an OAuth client.
- Fingerprints: anyone who controls the running server, or has both the server master key and the salt, can test guesses against stored fingerprints. This risk is accepted.
- Salted hashes of short values (phone numbers, words) can be guessed by anyone who has the salt.
- CI does not run build.

## Next
Step 2 on `feat/server`: events, audit chain, Whispers. Requirements already set:
- Never fingerprint low-entropy values (phones, emails, single words, card numbers). Whispers fingerprints only secrets, hostnames and schema, table and endpoint names.
- Fingerprints are HMAC-SHA256 with a per-org key generated at setup, stored encrypted with `SERVER_MASTER_KEY`.
- The laptop sends a salted SHA-256 for secrets, hostnames and structure names only (never phones, emails, cards, single words).
- A test that a database dump without the master key cannot match a known hostname.
- Whispers assets are defined by structure pieces: tables, endpoints, hosts, auth files.

For the island step: call `warmUp()` at start-up.
