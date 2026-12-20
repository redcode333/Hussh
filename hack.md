# hack.md

## Status
Merged: repo setup (chore/setup). Next: step 1, `packages/engine` (feat/engine).

## Push rule
No `Co-Authored-By`, collaborator or AI attribution lines in commits, squash messages or PR text. Applies to every push.

## How to run
Node 22 (`.nvmrc`).

```
npm install
npm test
npm run typecheck
npm run lint
npm run build      # does nothing yet: no workspace has a build script
```

No app can be started yet.

## Done

### Repo setup — 2026-12-20
- Branch: `chore/setup`
- PR: https://github.com/redcode333/Hussh/pull/1
- Built:
  - npm workspaces: `packages/engine`, `server`, `apps/island`, `apps/watchtower`, `hooks`, `fixtures`
  - Strict `tsconfig.base.json`, root vitest and eslint config, `.editorconfig`, `.nvmrc`
  - CI: install, typecheck, test on every pull request
  - "How we work" rules in `CLAUDE.md`
- Decisions:
  - TypeScript 6.0, not 7: typescript-eslint supports only `<6.1.0`.
  - The one test file (`tests/workspace.test.ts`) checks the repo layout, so `npm test` runs real checks before any module exists.

## Known gaps / limits
- No product code. Every workspace is an empty package.
- CI does not run lint or build.
- Root `typecheck` covers only `tests/` and `vitest.config.ts`; each workspace needs its own `tsconfig.json` and `typecheck` script when it gets code.
- `CLAUDE.md` build step 2 says "Island UI with mock data", which conflicts with the "no mocks in product code" rule. Not resolved.

## Next
Step 1 on `feat/engine`: detectors, masking and scoring in `packages/engine`, with tests.
