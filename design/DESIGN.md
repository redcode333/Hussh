# Hussh design — Draft 1

Source of truth for the look and feel. Screens are in `screens/`, owl art in `assets/`, and the original design files in `source/`.

> The `.dc.html` files in `source/` were made in a design canvas and need its runtime to play. Read them for markup, styles, state and timings — don't load them directly. Rebuild the UI in React.

## Screens

| Screen | File | What it shows |
|---|---|---|
| Island (liquid glass) | `screens/island.png`, `source/Island.dc.html` | The employee app: one glass island that morphs between pill, alert and expanded tabs |
| Meet Shh | `screens/owl-moods.png`, `source/Moods.dc.html` | The owl's five moods |
| Watchtower | `screens/watchtower.png`, `source/Watchtower.dc.html` | Security team dashboard |
| Earlier drafts | `source/earlier/` | Sky-style versions, kept for reference only |

## Tokens

### Island (liquid glass, light)
| Token | Value |
|---|---|
| Backdrop | `#E9E8E4` with three blurred blobs: `#9FD9C6`, `#F7C38B`, `#A9C4F5` (blur 70–90px, slow drift 16s) |
| Glass fill | `rgba(255,255,255,0.58)` + `backdrop-filter: blur(28px) saturate(180%)` |
| Glass edge | `1px solid rgba(255,255,255,0.75)`, inset top highlight `rgba(255,255,255,0.9)` |
| Glass shadow | `0 24px 60px rgba(28,36,48,0.18), 0 2px 6px rgba(28,36,48,0.08)` |
| Tile (inside glass) | `rgba(255,255,255,0.55)`, 1px white edge, radius 18–22 |
| Ink / muted | `#121417` / `#5E636B` |
| Brand green | `#1F7A66` (toggles on, safe, owl) |
| Risk colours | critical `#C2412D`, high `#D98A1F`, medium `#B7952A`, safe `#1F7A66` |
| Primary button | black pill `#121417`, white text |
| Secondary button | `rgba(18,20,23,0.07)` pill |

### Watchtower (admin)
| Token | Value |
|---|---|
| Shell / sidebar / panel | `#E6E7EA` / `#F5F5F6` / `#FFFFFF` |
| Ink / muted / hairline | `#17181A` / `#6B6E74` / `#E8E9EC` |
| Accent | `#1F7A66`; amber `#B7791F`; red `#C2412D`; blue `#3D6FD8` |
| Chips | JetBrains Mono 11px uppercase, tinted background, radius 6 |

### Type
- Inter 400/500/600 for everything.
- JetBrains Mono for code, file names, masked values and Watchtower chips.
- Big numbers: Inter 600, letter-spacing −0.03em.

## Island states and sizes

| State | Size (w × h, radius) | Content |
|---|---|---|
| Pill | 280 × 48, r24 | Owl (calm) · "Protected" · "exposure 23" |
| Pill after paste | 300 × 48, r24 | Owl (happy) · "Pasted safely" · "2 hidden" (reverts after 4s) |
| Caught | 470 × 62, r31 | Owl (alert) · "API key copied" · Review button |
| Open · Home | 780 × 214, r34 | 3 tiles: exposure, Whispers, where you paste |
| Open · Clipboard | 780 × 360, r34 | Findings with toggles, risk score + bar, preview, Paste cleaned |
| Open · Drop zone | 780 × 206 / 176 / 252 | Empty → scanning → before/after |
| Open · Agents | 780 × 274, r34 | Live agent, held read, log |

## Motion (all respect reduced motion)

| What | Timing |
|---|---|
| Island morph (width/height/radius) | 620ms `cubic-bezier(.34,1.22,.64,1)` (slight overshoot) |
| Tab thumb slide | 500ms `cubic-bezier(.34,1.3,.64,1)` |
| Toggle knob | 380ms `cubic-bezier(.34,1.5,.64,1)` |
| Risk bar | 550ms `cubic-bezier(.34,1.2,.64,1)` |
| Content enter | 500ms fade + 8px rise + 4px blur clear, 120ms delay |
| Button press | scale .95, 160ms |
| Owl idle | bob 2.6s; blink every 4.2s when alert |

## Shh the owl — mood rules

| Mood | When |
|---|---|
| calm | idle, Home tab, empty drop zone |
| alert | sensitive copy caught, file scanning, clipboard risk 51–79 |
| shush | Agents tab, clipboard risk 26–50 |
| worried | clipboard risk ≥ 80, Whispers alert |
| happy | safe paste, file cleaned, clipboard risk < 26 |

SVGs: `assets/owl-{calm,alert,shush,happy,worried}.svg` (viewBox 0 0 100 100).

## Risk score (shown in the Clipboard tab)

```
item severity: critical 95 · high 75 · medium 50 · low 20
base   = highest visible item + 5 × (each other visible item ≥ 75), max 100
nothing visible → 12
bands: ≥80 blocked · 51–79 needs cleaning · 26–50 warning · <26 safe
```
The full formula (with tool exposure and Whispers) is in `../CLAUDE.md`.

## Copy rules
- Sentence case, plain verbs, no jargon. Buttons say exactly what happens ("Paste cleaned", "Rotate the caught key").
- After an action the button shows the result ("Key rotated").
- "Nothing happens until you click" is a promise: no action runs without a click.
