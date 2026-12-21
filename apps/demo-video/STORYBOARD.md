# Storyboard: Hussh 0.1.0 demo video

Two versions, 1920×1080, 30 fps, no voice-over. **ref1: 53.0 s. ref2: 50.0 s** (before beat snapping). They share the crux: eight scenes, 36 s. The intro and outro follow each reference's motion (MOTION-NOTES.md; references in `demo/ref/`).

The timeline is code: `src/data/timeline.ts` (times), `src/data/captions.ts` (every word on screen), `src/data/footage.ts` (which recording, which seconds of it). The tables below match them. Every caption is backed by README.md, CHANGELOG.md, hack.md or the app's own text.

## Beat map
**124 BPM, 4/4, original music** (`music/compose.mjs`, licence in `demo/music/LICENSE.txt`: original composition, no third-party samples). Kick on every beat, claps on 2 and 4, offbeat hats, synth bass, plucked chords (Am F C G). The beat grid is exact: beat n is at n × 60/124 s = n × 0.4839 s, first beat at 0. `scripts/prepare.mjs` reads it from `demo/music/track.json` and, as a cross-check, its detector (`src/data/beats.ts`) finds the same 124 BPM in both mp3s.

Every boundary moves to the nearest beat within ±0.25 s, unless that would cut a caption's 1.2 s reading time (`snapToBeats`). The riser ends on the intro→crux cut (ref1 **8.23 s** = beat 17, ref2 **6.77 s** = beat 14); the final hit is on the last beat (ref1 52.26 s, ref2 48.87 s) and the music fades over the last 0.8 s. The tracks are as long as their videos (ref1 53.2 s, ref2 49.8 s), not 60 s.

| ref1 scene | after snapping | ref2 scene | after snapping |
|---|---|---|---|
| burst | 0.00–0.97 | dots | 0.00–0.97 |
| line 1 | 0.97–3.70 | lockup | 0.97–3.39 |
| line 2 | 3.70–6.29 | ticker | 3.39–5.20 |
| logo | 6.29–8.00 | logo | 5.20–7.00 |
| c1 install | 8.00–11.13 | c1 install | 7.00–10.16 |
| c2 setup | 11.13–15.00 | c2 setup | 10.16–14.03 |
| c3 clipboard | 15.00–21.77 | c3 clipboard | 14.03–20.81 |
| c4 judge | 21.77–25.64 | c4 judge | 20.81–24.68 |
| c5 words | 25.64–29.03 | c5 words | 24.68–27.80 |
| c6 drop | 29.03–33.87 | c6 drop | 27.80–32.90 |
| c7 agent | 33.87–37.74 | c7 agent | 32.90–36.77 |
| c8 watchtower | 37.74–44.03 | c8 watchtower | 36.77–43.06 |
| line / stack / card | 44.03–46.45 / 47.90 / 49.84 | lockup / ticker | 43.06–44.52 / 45.97 |
| end | 49.84–53.23 | end | 45.97–49.84 |

## Fonts
| Version | Headings and captions | Mono | App screens |
|---|---|---|---|
| ref1 | Inter 500, −0.02em | JetBrains Mono | Inter (real app) |
| ref2 | Instrument Sans 500, −0.045em (free stand-in for a commercial wide grotesque) | JetBrains Mono | Inter (real app) |

## Owl moods (DESIGN.md)
calm = idle · alert = something caught or scanning · shush = agent held · happy = safe paste or file cleaned · worried = Whispers. Mood changes in the crux happen at the moment they happen in the footage (`moodAt` in footage.ts). Each change: squash and stretch, 300 ms. Bob 2.6 s; blink every 4.2 s while the eyes are open.

---

## Intro, ref1 (0.0 to 8.0 s): flash cuts around a centred owl

| Time | Picture | Words |
|---|---|---|
| 0.0 to 1.0 | Owl (calm) fixed at centre in a white disc; 10 hard cuts held 2,2,2,3,3,3,3,4,4,4 frames: ink, mint, green, amber and blue fields alternating with crops of real screenshots (`docs/screens`), each pushing in | none |
| 1.0 to 3.7 | Ink. Owl beside the line; typed at 32 characters/s with a mint caret; the group stays centred | **People paste secrets into AI tools every day.** |
| 3.7 to 6.15 | Same | **Most companies can't see what leaves.** |
| 6.15 to 8.0 | Owl calm → alert (squash, blink); "Hussh" types beside it; tagline fades up in mint | **Hussh** · **AI gets the work, not the secrets.** |

## Intro, ref2 (0.0 to 7.0 s): dot-matrix shots and the split lockup

| Time | Picture | Words |
|---|---|---|
| 0.0 to 1.2 | Six 0.2 s shots, owl at centre: mint dot field with drifting clusters; "Hussh" in dotted outline above and below; braces with rippling dot rings; dotted lines fanning out to detector labels; dot columns; an expanding halftone ring | `API key · email · card number · phone · PAN · .env` (things the engine detects) |
| 1.2 to 3.6 | Ink. Line 1 left and high, rule + owl + rule, line 2 right and low; "secrets" in amber; corner arrows in halftone circles; 2% drift | **People paste secrets** / **into AI tools every day.** |
| 3.6 to 5.2 | Word ticker scrolling past the owl at 250 px/s, faded ends: API keys, Emails, Card numbers, Codenames, Customer files, .env | **Most companies can't see what leaves.** |
| 5.2 to 7.0 | Green field, mint halftone ring widening; owl calm → alert (squash, blink); name and tagline | **Hussh** · **AI gets the work, not the secrets.** |

---

## Crux, both versions (ref1 8.0 to 44.0 s, ref2 7.0 to 43.0 s)

Each scene: 0.6 s caption card (caption large with the owl), then the real footage rises into a rounded frame (radius 24, soft shadow, push-in 100 → 104%) over the island backdrop, and the caption settles into a dark bar beneath it with the owl showing the mood. Footage is sped up by one even rate per scene (1.4× to 2.3×), never more than 3×. Times below are from the scene start.

| # | Length | Owl | Footage | Caption |
|---|---|---|---|---|
| 1 | 3.2 s | calm | `install.mp4` (recorded live: the real `Hussh-Setup-0.1.0.exe`, no admin prompt, installer progress, then the pill "Protected"; the taskbar tray is outside the recorded area, so the tray icon is not shown) | **One installer. No admin rights.** |
| 2 | 4.0 s | calm | `setup-island.mp4` (recorded): Settings, server address and enrolment code typed, "Register this laptop" → "This laptop is registered." With `setup-judge.mp4` (recorded live) it is followed by the Watchtower LLM judge with the key already masked and "Test connection" → "Connected: …" | **Connect your server. The AI key is optional.** |
| 3 | 6.4 s | calm → alert → happy | `clipboard.mp4` (recorded): fake key copied in Notepad → "API key copied" → the local AI page → Clipboard tab → Ctrl+V gives `[KEY_1]`, "Pasted safely" → Notepad gets the original | **The AI gets [KEY_1]. You keep the key.** |
| 4 | 4.0 s | alert | `judge.mp4` (recorded live, real Gemini key on the demo server): invented acquisition text copied from a fixtures page, pasted → "Looks like an acquisition" | **No pattern? An AI judge reads the masked text.** |
| 5 | 3.2 s | alert → happy | `company-words.mp4` (recorded): `Call Northwind Labs about project-falcon` → "Company name copied" → `Call [CUSTOMER_1] about [PROJECT_1]`, "Pasted safely" | **Your codenames and customers get placeholders.** |
| 6 | 5.0 s | calm → alert → happy | `drop-zone.mp4` (recorded): `customers-demo.csv` dragged from Explorer onto the pill → Drop zone → risk 100 → 0, `customers-demo.hussh.csv` appears → "Drag cleaned file into AI" → the page shows `[EMAIL_1]`, `[PHONE_1]`, `[SECRET_1]` | **Drop a file. Upload the clean copy.** |
| 7 | 4.0 s | shush | `agent.mp4` (recorded live: a real headless Claude Code session reads `.env`, Agent Guard installed through Settings; the island says "Agent held" and Claude answers that a Hussh hook blocked the read) | **A coding agent asks for .env. Hussh holds it.** |
| 8 | 6.2 s | worried | `watchtower.mp4` (recorded): Today, exposure strip, Whispers "4 of 5 · ChatGPT", case "payment-engine is almost fully described" → "Why this needs you" → "Name hidden until you open an investigation" | 0 to 3.2 s **Small pieces add up. Watchtower shows it.** · 3.2 s on **Masked, and names hidden until an investigation.** |

Privacy in the footage: Notepad's tab strip (titles of the recording machine's own tabs) and Explorer's navigation pane (account name) are covered in every frame (`REDACT` in footage.ts). The taskbar is never recorded.

---

## Outro, ref1 (44.0 to 53.0 s)

| Time | Picture | Words |
|---|---|---|
| 44.0 to 46.4 | Ink, owl beside the typed line | **Raw secrets never leave the laptop.** |
| 46.4 to 47.9 | Green; word stack around the owl (happy), drifting up 30 px/s, outer words at 55% | **Clipboard Guard · Drop Zone · Agent Guard · Whispers · Watchtower** |
| 47.9 to 49.9 | Hussh's own profile card rising in: green banner, owl avatar, name, tagline, link. No handle (`demo/handle.txt` does not exist), no counts | **Hussh** · **AI gets the work, not the secrets.** · `github.com/redcode333/Hussh` |
| 49.9 to 53.0 | Ink; owl pops in (happy); "Hussh" types beside it, caret blinks then goes; tagline, then link. Music fades over the last 0.8 s. Hard stop | **Hussh** · **AI gets the work, not the secrets.** · `github.com/redcode333/Hussh` |

## Outro, ref2 (43.0 to 50.0 s)

| Time | Picture | Words |
|---|---|---|
| 43.0 to 44.6 | Split lockup, "secrets" in mint | **Raw secrets** / **never leave the laptop.** |
| 44.6 to 46.2 | Ticker of the five features past the owl (happy) | **Clipboard Guard · Drop Zone · Agent Guard · Whispers · Watchtower** |
| 46.2 to 50.0 | End card: green, mint halftone mist drifting in from two corners, owl (happy), name, tagline, link. Music fades over the last 0.8 s | **Hussh** · **AI gets the work, not the secrets.** · `github.com/redcode333/Hussh` |

## Checks (tests in `src/data/*.test.ts`, run by the repo's `npm test`)
- Both versions 40 to 60 s, no gaps, the same crux.
- Every caption readable for at least 1.2 s after it is fully shown, before and after beat snapping.
- Footage fitted with one rate per scene, never more than 3×; mood changes land on the recorded moment.
