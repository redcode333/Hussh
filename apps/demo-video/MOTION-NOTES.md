# Motion notes: what we copy from the two reference videos

Phase 1 study. We copy **motion and type style only**. Nothing visual from the references is reused: no logos, names, screenshots, copy or colours.

How this was measured: `demo/ref/ref1.mp4` and `demo/ref/ref2.mp4` (both 1920×1080, with audio) were read as contact sheets at 15 fps (one tile = 66 ms), plus ffmpeg scene-cut detection and a few full-resolution frames. Times are therefore **±70 ms**. Easing is judged from how far an element moves per tile, so it is a **family** (ease-out, linear, overshoot), not a fitted curve. The reanimate scripts (bun and Playwright) were not run: bun is not installed in WSL and the install was not allowed. Both references are videos, so frame reading is what those scripts would have done.

| | ref1 | ref2 |
|---|---|---|
| Length | 8.70 s, 60 fps | 7.07 s, 30 fps |
| Character | Flash-cut montage around one centred mark, ends on a typed line | Dot-matrix (halftone) world, one idea per ~0.15 to 0.5 s, ends on a calm end card |
| Cuts | 33 shots, holds 0.07 to 0.45 s | 27 shots, holds 0.13 to 1.0 s |
| Ending | Hard stop on the held typed line, no fade | Held end card, no fade |

---

## ref1: "centre-locked mark" flash montage

**Idea:** the logo never moves. It sits at frame centre (960, 540) in nearly every shot and the world changes around it. Because the pivot is constant, 15 shots a second stays readable.

### Timeline

| Time (s) | What | Hold per shot | Notes |
|---|---|---|---|
| 0.00 to 1.33 | Burst of about 20 shots: light card, phone mock, blue gradient, dark UI close-up with cursor, one-word title, laptop, huge cropped wordmark mirrored top and bottom, photo, checklist, phone, pill of buttons, black circle | 0.07 to 0.10 s (4 to 6 frames) | Hard cuts, no transitions. Each shot already moving when it appears (push-in, slide, tilt) |
| 1.33 to 2.67 | About 16 shots: word stack, tilted dark chat, floating task list, toolbar on gradient, segmented pill | 0.13 to 0.27 s | Slightly longer holds than the burst |
| 2.67 to 4.07 | Checklist, four image tiles, huge wordmark, blurred code, 3D keycaps rotating around the mark | 0.2 to 0.4 s | Keycaps are the only shot with real depth: 6 objects orbiting, about 25° rotation per 0.3 s |
| 4.07 to 4.40 | Tilted chart close-up with cursor | 0.33 s | Perspective tilt about 20° and a slow push |
| 4.40 to 4.80 | Blue dithered gradient, mark only | 0.4 s | First real pause |
| 4.80 to 5.23 | Phone card on white | 0.43 s | Phone drifts up about 4% |
| 5.23 to 5.70 | App-icon card | 0.47 s | Scales up about 30% over the hold, ease-out |
| 5.70 to 6.20 | Blue field, vertical word stack with the mark in the middle | 0.5 s | Stack drifts up about 2 px per tile (about 30 px/s); words near the mark full white, outer words about 55% opacity |
| 6.20 to 6.70 | Plain near-black (#121212) with the mark alone | 0.5 s | The breath before the end line |
| 6.70 to 8.00 | Typed line | | See below |
| 8.00 to 8.70 | Hold | 0.7 s | Caret gone. Hard stop |

Pace: roughly 15 shots/s at the start, falling to 2 shots/s by 4.4 s, then 0.5 shots/s for the last 4 s. **The cut rate decelerates**, which gives the ending its weight.

### Text treatment
- **Typed line (ending):** per letter, about **32 characters/s** (17 characters in 0.53 s, about 2 frames each at 60 fps). A pale-blue caret (about 4 px wide, same height as the cap line) follows the last letter. The whole group (mark + text) is **re-centred on every character**, so the mark slides left as the line grows. The caret blinks 2 to 3 times after the last letter, then disappears before the hold.
- **Size:** about 86 px, weight 500, letter-spacing about −0.02em, white on #121212, sentence case. Mark is 108 px tall, 28 px left of the text.
- **Word stack:** about 40 px, weight 500, one word per row, row gap about 1.5× the line height, centre-aligned, opacity falling with distance from the mark.
- **Short titles** ("one word next to the mark"): the word is present from the first frame of the shot. There is no entrance animation, because the shot is only 0.07 to 0.2 s long.
- **Huge wordmark shot:** text about 500 px tall, cropped by the frame, mirrored top and bottom, black on the accent colour.

### Fonts
- **Main text: Inter** (or the near-identical Inter Display). Confidence about **80%**. The `y`, `t`, `a` and numerals match, and it is the common choice for this style. It is free (Google Fonts). **Used for ref1 headings and captions.** App screens keep Inter, so this version is Inter throughout.
- **Small mono labels** ("Desktop / Web / Mobile"): a clean programmer's mono, probably Geist Mono or similar. Confidence about **40%**. **Chosen: JetBrains Mono**, which the Hussh design already uses for code and chips.

### Ending
Mark alone on near-black for 0.5 s, then the line types out, then a 0.7 s hold, then the video simply stops. No logo animation, no fade.

---

## ref2: "dot-matrix world" with a calm end card

**Idea:** every shot is a small diagram made of dots, grids and thin lines, with a flat mark at the centre. Shots are one idea each and the cut rate is high until the middle, then slows to a lockup, a globe and an end card.

### Timeline

| Time (s) | What | Hold | Notes |
|---|---|---|---|
| 0.00 to 0.17 | Dotted grid, a few white dot clusters drifting | 0.17 s | Opens already in motion |
| 0.17 to 0.43 | Outlined (dotted) wordmark repeated above and below the mark, then curly braces | 0.13 s each | Braces have concentric dotted rings behind them |
| 0.43 to 0.83 | Two labels either side of the mark; binary digits; a request line | 0.13 to 0.2 s each | Binary scrolls sideways |
| 0.83 to 1.33 | Blueprint grid of the mark, dotted table columns, browser bar with typed address, three colour swatches | 0.13 to 0.2 s each | The browser address types per letter (about 20 cps) |
| 1.33 to 2.67 | Dotted circles, bar meter, dot grid filling, globe with network points, clock, search field | 0.13 to 0.4 s | Bars rise left and right of the mark; the clock hand sweeps about 120° |
| 2.67 to 3.07 | Fan of labels: dotted lines spread from the mark to 9 short words | 0.4 s | Lines draw outward from the mark, staggered about 30 ms |
| 3.07 to 3.40 | **Vertical word ticker**, mark in the middle | 0.33 s | See text treatment |
| 3.40 to 3.83 | Terminal line: `$ name [mark] word ▮` | 0.43 s | Block cursor blinks about every 4 frames (7 to 8 Hz) |
| 3.83 to 4.00 | Dotted mesh wave pinching at the mark | 0.17 s | Mesh pinches about 10% per tile |
| 4.00 to 4.50 | Row of document cards each side of the mark | 0.5 s | Cards slide sideways about 25 px/s |
| 4.50 to 4.87 | Two segmented buttons + mark + wordmark | 0.37 s | |
| **4.87 to 5.37** | **Lockup: two-line headline split by a rule, mark in the middle** | 0.5 s | The signature shot. See below |
| 5.37 to 6.10 | Dotted globe with an orbiting ring and one bright point travelling round it | 0.73 s | Orbit about one half-turn in 0.7 s, linear |
| 6.10 to 7.07 | End card: flat accent colour, mark at centre, halftone mist drifting in from two corners | 0.97 s | Mist is the only motion. Hard stop |

Pace: about 7 shots/s for the first 1.3 s, 4 shots/s to 2.7 s, then 2 shots/s, then three long holds (0.5, 0.73, 0.97 s). It accelerates in, then **settles into longer holds toward the end**.

### Text treatment
- **Lockup headline:** two lines, huge. Line 1 is **left-aligned at the top**, line 2 is **right-aligned at the bottom**, with a thin (4 px) accent rule on each side of the mark between them. One word of line 1 is in the accent colour. Cap height about 230 px (font size about 320 px), weight 400 to 500, **letter-spacing about −0.05em**, sentence case. Two corner arrows (↗ top right, ↙ bottom left) sit inside halftone circles. The shot is a hard cut in with a tiny scale drift (about 2% over 0.5 s). There is no per-letter entrance.
- **Word ticker:** one word per row, centre-aligned around the mark, about 90 px, weight 400. The row nearest the mark is white, its neighbours are tinted with the accent, outer rows fade to grey and transparent through a vertical gradient mask. The column scrolls **linearly** at about 250 px/s (row pitch about 107 px, so about 2.4 rows/s) and loops.
- **Small labels:** monospace, about 26 px, lowercase.
- **Terminal line:** monospace about 36 px, `$` in the accent colour, block cursor in the accent colour.
- **Buttons:** pill, 16 px radius, one filled (accent) and one tinted.

### Fonts
- **Display (headline, ticker, wordmark): a wide grotesque with tight tracking.** The double-storey `a`, single-storey `g`, `t` with an angled cut and flat `r` terminal look like **Aeonik** or **Neue Montreal**. Confidence about **35%**, and both are commercial. **Chosen free substitute: Instrument Sans** (Google Fonts), weight 500, letter-spacing −0.045em. It is the closest free face I know with this width and a similar `t`. I will render one test frame of "for agents" in Instrument Sans and Hanken Grotesk and keep the closer one; I will say which in the Phase 3 report.
- **Mono (terminal line, request line, labels):** looks like IBM Plex Mono or Geist Mono. Confidence about **40%**. **Chosen: JetBrains Mono.**
- App screens stay Inter in both versions.

### Ending
Flat end card with the mark and drifting halftone mist, held for about 1 s. No text on the final frame in the reference.

---

## What we take from each, in one line

- **ref1 version:** the owl sits at the centre of the frame throughout the intro and outro while shots flash around it; the cut rate starts very fast and slows; the last line types out letter by letter with a caret; the video stops on the held line.
- **ref2 version:** halftone-dot graphics and thin lines; a vertical word ticker with fading edges; the two-line lockup split by a rule with the owl in the middle; a globe-free calm end card with drifting dot mist.

## Things in the references that we must not copy
- Their logos, product names and all words ("Plan / Build / Review", "Search / Scrape / Crawl", the headlines, the typed line).
- The phone profile card in ref1 (shown at 0.07, 0.67, 1.2, 4.8 and 5.2 s). If we use a card, it is Hussh's own (see STORYBOARD.md).
- Their blue, dark and white palette. Our colours come from the brief: green #1F7A66, mint #A8E3D3, amber #D98A1F, red #C2412D, blue #3D6FD8, ink #121417.
- Stock photos, 3D keycaps, the globe art and the chart screenshots.
