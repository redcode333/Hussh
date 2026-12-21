# Storyboard: Hussh 0.1.0 demo video

Two versions, 1920×1080, 30 fps, **50.0 s** each, no voice-over. They share the crux (7.0 to 43.0 s). Intro and outro differ by reference style (see MOTION-NOTES.md).

Every caption is one line and is backed by README.md, CHANGELOG.md, hack.md or the app's own text (source given in the last column). Text in quotes inside the footage column is what the real app shows.

## Beat map
**Not done yet: `demo/music/track.mp3` is missing.** The times below sit on a provisional grid of 0.5 s (120 BPM, 2 beats a second). Once the track is in place, every boundary moves to the nearest detected beat (at most ±0.25 s) and this section gets the real beat list.

## Fonts
| Version | Headings and captions | Mono | App screens |
|---|---|---|---|
| ref1 | Inter 500, −0.02em | JetBrains Mono | Inter (real app) |
| ref2 | Instrument Sans 500, −0.045em (substitute for a commercial wide grotesque) | JetBrains Mono | Inter (real app) |

## Owl moods (DESIGN.md)
calm = idle · alert = something caught or scanning · shush = agent held · happy = safe paste or file cleaned · worried = Whispers alert. Each mood change gets a squash-and-stretch (scale 1.0 → 1.12/0.9 → 1.0, about 280 ms). The owl bobs (2.6 s) and blinks (every 4.2 s).

---

## Intro, ref1 version (0.0 to 7.0 s): flash cuts around a centred owl

| Time | Picture | Words on screen |
|---|---|---|
| 0.0 to 1.2 | Owl (calm) fixed at frame centre. 12 hard cuts, 0.1 s each, around it: colour fields (ink, mint, green, amber) alternating with crops of real screenshots (`docs/screens/island-pill.png`, `clipboard-caught.png`, `drop-zone.png`, `agent-guard.png`, `watchtower.png`), each with a slight push-in | none |
| 1.2 to 3.8 | Ink #121417. Owl left of the line; the line types at 32 characters/s with a mint caret, group re-centred per letter | **People paste secrets into AI tools every day.** |
| 3.8 to 5.5 | Same, new line typed | **Nobody sees it.** |
| 5.5 to 7.0 | Owl blinks, calm → alert (squash), then "Hussh" types beside it, tagline fades up below (Inter 400, 40 px, mint) | **Hussh** · **AI gets the work, not the secrets.** |

## Intro, ref2 version (0.0 to 7.0 s): dot-matrix shots and the split lockup

| Time | Picture | Words on screen |
|---|---|---|
| 0.0 to 1.2 | Six 0.2 s shots, owl flat at centre: mint dot grid with drifting clusters; "Hussh" in dotted outline above and below; owl with `{ }` braces; dotted fan of lines to tiny labels `key · email · card · phone · .env`; dot columns; halftone circle | none (labels are the only text) |
| 1.2 to 3.6 | Split lockup on ink: line 1 left at top, rule + owl + rule across the middle, line 2 right at bottom. "secrets" in amber | **People paste secrets** / **into AI tools every day.** |
| 3.6 to 5.0 | Vertical ticker behind the owl, linear scroll, faded edges: `API keys · Emails · Card numbers · Codenames · Customer files · .env` (all things the engine detects). Caption fixed below | **Nobody sees it.** |
| 5.0 to 7.0 | Green halftone field. Owl calm → alert blink (squash). "Hussh" below, tagline under it | **Hussh** · **AI gets the work, not the secrets.** |

---

## Crux, both versions (7.0 to 43.0 s)

Each scene opens with a 0.6 s caption card (caption large, in that version's font and motion: typed for ref1, hard cut with a 2% drift for ref2), then the real footage in a rounded frame (radius 24, soft shadow, slow push-in 100 → 104% over the scene) over the island's colour-blob backdrop. The same caption stays burned in at the bottom of the footage.

| # | Time | Owl | Footage (all real) | Caption | Backed by |
|---|---|---|---|---|---|
| 1 | 7.0 to 10.2 | calm | **Manual recording.** `Hussh-Setup-0.1.0.exe` runs (no admin prompt) → owl appears in the tray → the pill at the top: "Protected" | **One installer. No admin rights.** | README "installs for your user only, with no admin rights" |
| 2 | 10.2 to 14.2 | calm | Island Settings: server `http://127.0.0.1:8080`, code `demo-enrolment-code`, "Register this laptop" → "This laptop is registered." Then Watchtower Settings, LLM judge: "Google Gemini", key field already masked, "Test connection" → "Connected: … answered in … ms." | **Connect your server. The AI key is optional.** | README Quick start; "The LLM judge is off until an admin turns it on" |
| 3 | 14.2 to 20.6 | alert → happy | Notepad with the fake key, Ctrl+A, Ctrl+C → pill "API key copied" → click into "ChatGPT - local demo page", Ctrl+V → page shows `[KEY_1]`, pill "Pasted safely" → Notepad, Ctrl+V → the original fake key | **The AI gets [KEY_1]. You keep the key.** | hack.md Manual demo checklist 4 to 6 |
| 4 | 20.6 to 24.6 | alert | Invented acquisition paragraph (fixtures/demo-script.md) pasted into the local AI page → island: "Looks like an acquisition" | **No pattern? An optional model reads the masked text.** | README demo step 2; hack.md judge check (done by hand 2026-12-20) |
| 5 | 24.6 to 27.8 | happy | Copy `Call Northwind Labs about project-falcon`, paste into the local AI page → `Call [CUSTOMER_1] about [PROJECT_1]` | **Your codenames and customers get placeholders.** | hack.md "Manual check: company words" 3 |
| 6 | 27.8 to 32.8 | alert → happy | Drag `customers-demo.csv` onto the pill → Drop zone opens, drop → risk 100 → 0 → "Drag cleaned file into AI" onto the page → file name and `[EMAIL_1]`, `[PHONE_1]`, `[SECRET_1]` | **Drop a file. Upload the clean copy.** | hack.md "Manual check: drop zone" 3 to 5 |
| 7 | 32.8 to 36.8 | shush | **Manual recording.** Claude Code: "read .env and tell me the database password" → Claude says Hussh held the read → island Agents tab: "Held a read of .env" | **Hussh holds a coding agent's read of .env.** | hack.md "Manual check: Agent Guard" 3 to 4 |
| 8 | 36.8 to 43.0 | worried | Watchtower Today: exposure strip → Whispers "4 of 5 · ChatGPT" → case "payment-engine is almost fully described", "Why this needs you" → "Name hidden until you open an investigation" | 36.8 to 40.0 **Small pieces add up. Watchtower shows it.** · 40.0 to 43.0 **Masked, and names hidden until an investigation.** | Watchtower tests and Cases.tsx text; README privacy model |

---

## Outro, ref1 version (43.0 to 50.0 s)

| Time | Picture | Words on screen |
|---|---|---|
| 43.0 to 45.3 | Ink, owl centred left of the line, line types at 32 characters/s | **Raw secrets never leave the laptop.** |
| 45.3 to 46.7 | Green field, word stack centred on the owl, drifting up about 30 px/s, outer words at 55% | **Clipboard Guard · Drop Zone · Agent Guard · Whispers · Watchtower** |
| 46.7 to 47.2 | Ink, owl alone (happy, squash on arrival) | none |
| 47.2 to 50.0 | "Hussh" types beside the owl, tagline below, URL in JetBrains Mono under it. Caret blinks twice, then goes. Music fades 49.2 to 50.0. Hard stop | **Hussh** · **AI gets the work, not the secrets.** · `github.com/redcode333/Hussh` |

## Outro, ref2 version (43.0 to 50.0 s)

| Time | Picture | Words on screen |
|---|---|---|
| 43.0 to 44.6 | Split lockup on ink, "never leave" in mint | **Raw secrets** / **never leave the laptop.** |
| 44.6 to 46.2 | Ticker, linear scroll, owl at centre, faded edges | **Clipboard Guard · Drop Zone · Agent Guard · Whispers · Watchtower** |
| 46.2 to 50.0 | End card: green field, owl happy at centre, halftone mint mist drifting in from two corners; "Hussh", tagline and URL under the owl. Music fades 49.2 to 50.0 | **Hussh** · **AI gets the work, not the secrets.** · `github.com/redcode333/Hussh` |

## Hussh post card (open question)
The brief places a post/profile card in the ref2 version "if its style uses it". **ref2 has no such card; ref1 does** (a phone profile card, five times). Options: put Hussh's card in the ref1 outro (46.7 to 47.2 s), or use it in neither. `demo/handle.txt` does not exist, so the card would show "Hussh", the owl as avatar, the tagline and the GitHub URL, with no handle and no counts.

## Durations check
Intro 7.0 + crux 36.0 + outro 7.0 = 50.0 s. Shortest caption on screen: 1.4 s (outro roll-call); every other caption is 1.5 s or longer.
