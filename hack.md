# hack.md

## Status
Merged: repo setup, step 1 engine (feat/engine). Next: step 2, island UI.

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
- Numbers split by spaces, dots, dashes, brackets or line breaks (up to 3 between digit groups)
- Base64 and hex blobs of 24+ characters (one layer)
- URL encoding (one layer)

## Evasion tricks NOT handled
- Text inside images
- Paraphrased or described secrets ("the password is the dog's name")
- Secrets split across separate pastes (Whispers, later step)
- Look-alike letters from other alphabets (Cyrillic, Greek): NFKC does not map them
- Other invisible characters, such as the soft hyphen
- Keys split by spaces or line breaks (only numbers are rejoined)
- Double encoding, base64 wrapped over lines, ROT13, reversal, encryption
- Digits written as words, or split by `/`, `_` or letters

## Known gaps / limits
- No apps yet. Every workspace except `packages/engine` is empty.
- Missed: card numbers glued to letters; unlabelled all-hex secrets; unquoted passwords containing spaces or quotes; names and postal addresses; company terms longer than 3 words.
- False alarms possible: four-part version numbers read as IPs; code such as `this.local` read as an internal host.
- Salted hashes of short values (phone numbers, words) can be guessed by anyone who has the salt.
- `score([])` is 0. `design/DESIGN.md` shows 12 when nothing is visible; the island has to decide.
- CI does not run build.

## Next
Step 2 on `feat/island-ui`: the island UI driven by the real engine, with sample inputs from `fixtures/`.
