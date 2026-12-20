# Changelog

## 0.1.0 — 2026-12-20
First version. Numbers are pull requests.

- **Release** — Windows installer (per user), owl icon, start with Windows, clean uninstall, deployment guide, `TRUST_PROXY`, master key rotation.
- **Agent Guard tuning** (#19) — example `.env` files allowed unless they hold a real secret; `git show` of secret files held; allowed agent calls reported as a count.
- **Agent Guard** (#18) — Claude Code hook that holds reads and commands which would show a secret; installer in Settings; Agents tab; fail-closed policy; company words matched when run together.
- **Company words** (#17) — terms entered in Watchtower, sent to laptops as salted hashes, masked everywhere; no copy for a clean file.
- **Drop zone** (#16) — cleaned copies of text, code, CSV, Excel, Word, PDF and zip files.
- **LLM judge** (#14, #15) — optional labels for leaks that have no pattern, on masked text.
- **Watchtower** (#13) — dashboard: cases, Whispers, AI tools, audit log, policies.
- **Island polish** (#12) — the pill by default; browser address read on Windows.
- **Clipboard guard** (#11) — cleaned text for AI tools, original elsewhere, fill-back, paste with a reason.
- **Island** (#10) — the desktop app, its states, motion and owl.
- **Server** (#8, #9) — masked events in a hash chain, Whispers, cases, policy, trust registry.
- **Engine** (#3–#7) — detect, mask and score, offline.
- **Setup** (#1) — workspaces, tests, CI.
