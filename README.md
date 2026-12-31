# Cloudbreak

**A 45-second sky reflex game built for event booths.**
Tap orbs as they burst out of the clouds. Faster and closer to the center = more points.
Gold orbs pay triple. Never touch a storm.

Entry for **Cloud9 × JetBrains: Sky's the Limit Hackathon 2026 — Category 3: Event Mini Game.**

▶ **Play:** `<GitHub Pages link>` · 🎬 **Demo video:** `<YouTube link>`

---

## Why it works at a booth

| Booth need | How Cloudbreak handles it |
|---|---|
| Zero learning curve | One input: tap/click. A 4-line how-to cycles on the attract screen. |
| Short line | Fixed 45-second rounds, 3-second countdown, no menus. |
| "One more try" | Rank tiers (Cirrus → Stratosphere), a "pts to next rank" hint, and a top-10 board with arcade initials. |
| Unattended | Results auto-return to the attract screen after 20 s; initials auto-submit after 35 s. |
| Any hardware | Mouse, touchscreen, tablet or phone; portrait or landscape; scales to any resolution. |
| Bad Wi-Fi | No network, no dependencies, no build step. Two static files. |

## How to play

- **Tap blue orbs.** Each hit = 100 base + up to 100 for precision + up to 100 for speed.
- **Combos:** every 5 hits in a row raises the multiplier (×1.5 … ×4). A miss, a storm, or a missed orb resets it.
- **Gold orbs:** 300 base, short-lived.
- **Storms (⚡ dark clouds):** −400 points and your combo.
- **Difficulty ramps:** orbs shrink, live shorter and spawn faster over the round.
- **Overdrive:** the last 10 seconds pay double.

**Ranks:** Ground Level · Cirrus 5k · Stratus 12k · Cumulus 20k · Nimbus 30k · Jet Stream 45k · Stratosphere 65k.
Tiers were tuned by simulating hundreds of rounds with a bot at different skill levels.

## Run it

No install. Either open `index.html` in a browser, or serve the folder:

```bash
npx serve .
```

### Booth setup

1. Open the game full-screen (press **F**) on a touchscreen or a monitor with a mouse.
2. Leave it running. It cycles a live demo and the leaderboard while idle.
3. **M** toggles sound. Open with `?reset` to clear the leaderboard at the start of a day.

The leaderboard is stored in the browser's `localStorage` on that machine only. No data leaves the device.

### URL options

| Option | Effect |
|---|---|
| `?mute` | Start muted |
| `?reset` | Clear the leaderboard |
| `?round=N` | Round length in seconds (default 45) |
| `?bot=0..1&auto` | A bot plays continuously at the given skill. Use it for demo loops or testing. |
| `&record=60&upload=/upload` | Record the canvas with captions (this is how the demo video was made) |

## Tech

- Vanilla JavaScript + Canvas 2D, about 700 lines, no libraries.
- Synthesized sound effects with the Web Audio API, so there are no audio files.
- HiDPI-aware rendering, pointer events for mouse and touch.
- All names, art and sound are original. Everything is drawn in code.

## License

[MIT](LICENSE)
