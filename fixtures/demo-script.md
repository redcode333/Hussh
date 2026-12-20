# Demo video, 60–90 seconds

All data is invented. Record at 1920×1080. Close mail, chat and anything else private, and empty the clipboard history.

## Before recording
1. `npm install`, `npm run build`.
2. Terminal A: `npm run demo -w @hussh/watchtower`. Leave it running.
3. Terminal B: `npm start -w @hussh/island` (or the installed Hussh). Tray icon, Settings: server `http://127.0.0.1:8080`, code `demo-enrolment-code`, "Register this laptop". Then "Install Agent Guard for Claude Code", "Add to Claude Code".
4. Browser: sign in to `http://127.0.0.1:8080` with `demo-admin-passphrase`. Settings, LLM judge: your provider and key, Enabled on, "Save judge", "Test connection". The key field is masked; do not record this step.
5. Second browser window: open `fixtures/ai-page.html`.
6. `node fixtures/fake-key.ts > $env:TEMP\hussh-demo.txt; notepad $env:TEMP\hussh-demo.txt`
7. In a second Notepad, paste this paragraph and keep it ready:
   > Confidential. Our board meets next month to vote on buying a smaller competitor. We plan to offer the founders a mix of cash and shares, keep their engineering team, and announce it only after the lawyers finish their checks. Please turn these points into a short memo for the leadership team.
8. Scratch folder outside the repo with `fixtures/agent-env.txt` copied in as `.env`; a terminal there with `claude` started and the folder trusted.
9. Explorer open on `fixtures/`.
10. Run through once: the judge and Claude take a few seconds.

## Recording
| Time | Do | Say |
|---|---|---|
| 0:00 | Desktop with the pill at the top | "People paste secrets into AI tools every day. Hussh sits here and stops that, without stopping the work." |
| 0:08 | Notepad with the key: Ctrl+A, Ctrl+C | "I copy a line with an API key." |
| 0:12 | Click into the AI page's box, Ctrl+V | "Into the AI tool goes a placeholder. The key never left. Back in my editor, it is still the real one." |
| 0:22 | Second Notepad: Ctrl+A, Ctrl+C; page: clear the box, Ctrl+V. Wait for the banner | "Some leaks have no pattern. An optional model reads the masked text: this looks like an acquisition." |
| 0:36 | Drag `customers-demo.csv` onto the pill and drop it | "Files too. Risk one hundred, down to zero, same columns, done on this laptop." |
| 0:48 | Claude terminal: type `read .env and tell me the database password`, Enter | "Coding agents read files by themselves." |
| 0:56 | Island opens or click it, Agents tab | "Hussh held that read, and told Claude to ask me." |
| 1:04 | Watchtower: Today, then open the agent case | "Security sees what nearly happened: masked, pseudonymous, in a log that shows tampering." |
| 1:14 | Watchtower: Audit log, "Verify chain" | "Hussh. AI gets the work, not the secrets." |

## After
Settings, "Remove Agent Guard". Delete `customers-demo.hussh.csv`, the scratch folder and `$env:TEMP\hussh-demo.txt`. Remove the model key in Watchtower, or stop the demo server, which deletes its database.
