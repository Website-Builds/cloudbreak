# Devpost submission: copy and paste

> Fill in every `<…>` before submitting. **Section 4 has to be true.** Do the JetBrains step first, then describe what you actually did.

---

## 1. Project name and tagline

**Cloudbreak**
A 45-second booth game: duel a friend on one screen, send storms at them, and fog their sky. Or go solo and climb the board.

## 2. Category

Category 3: Event Mini Game

## 3. Description (features)

Cloudbreak is a one-tap reflex game designed for the realities of a live booth: a line of people, loud rooms, unknown hardware and nobody around to explain the rules.

Orbs burst out of drifting clouds. Tap them before their timer ring runs out. Your points depend on **speed** (how fast you react) and **precision** (how close to the center you hit). Every 5 hits in a row raises the multiplier, up to ×4. **Gold orbs** pay triple but vanish quickly. **Storm clouds** cost 400 points and wipe your combo, so you have to read each target before you tap it, not just react. The round ramps up as it goes: orbs shrink, speed up and spawn more often. The **final 10 seconds are OVERDRIVE**, with double points and a sunset sky, so every run ends on a spike.

**2-Player Duel is the booth draw.** Two fans share one touchscreen with split arenas. Every 5-hit combo **fires a storm into your rival's arena**, and every gold orb **fogs their screen** for a moment. A live "▲ 1,306 AHEAD" tracker means the people waiting in line watch the lead swing back and forth. On a tablet lying flat, the arenas face each other, so two people can play across a table. Rematch is one tap.

Built for booths:
- **One input, no tutorial.** The attract screen loops a live demo plus a 4-line how-to.
- **Fixed 45-second rounds** keep the line moving.
- **A replay hook:** 7 rank tiers (Cirrus → Stratosphere), a "pts to next rank" line, and a top-10 leaderboard with arcade-style initials.
- **Runs unattended:** results return to the attract screen automatically, and initials auto-submit.
- **Works anywhere:** mouse or touch, portrait or landscape, any resolution. It's two static files that run offline with no install.
- **Original everything:** art, sound (synthesized with Web Audio) and names.

## 4. JetBrains tools used (must be accurate)

<Write what you actually did. For example: "Developed in WebStorm. Used JetBrains Air with the Claude Agent to <task>, and Junie to <task>. Used WebStorm's inspections, debugger and built-in preview to <…>.">

Evidence: the `.idea/` (and `.junie/` or `.air/` if created) folder is committed to the repo.

## 5. Methodology / approach

1. **Started from the booth, not the game.** We listed the constraints first: rounds under a minute, no instructions, any screen, no staff and spotty Wi-Fi. Every design choice traces back to one of these.
2. **Kept the input simple and put the depth in the scoring.** Anyone can tap. Precision, speed bonuses, the combo multiplier and storm avoidance give skilled players room to pull away, so the leaderboard means something.
3. **Shaped the round like an arcade game.** A 3-2-1 countdown leads into a ramping difficulty curve, then OVERDRIVE in the last 10 seconds, then the results. Each run ends at its most intense moment, which is what makes people want to go again.
4. **Made it something people watch.** A solo reflex game only entertains the person playing it. Duel mode turns the screen into a spectator event: attacks and fog swing the lead, and the lead tracker makes those swings readable from a few steps back. That is what pulls people into a booth.
5. **Tuned with simulation.** A headless bot that plays like one human with one cursor (with perception delay, travel time, aim error and the occasional panic-click on a storm) played hundreds of rounds at different skill levels. The rank thresholds were set from those score distributions, so a first-timer lands around Stratus or Cumulus and only very strong players reach Stratosphere.
6. **Tested on real form factors.** We played it with mouse and touch, in desktop landscape, tablet face-to-face and phone portrait, checked the initials keyboard, leaderboard persistence, rematch and the idle auto-reset. Bot-vs-bot duels were simulated to check how often attacks fire, and the fog was shortened when it covered too much of each round.

## 6. Links

- Repo: https://github.com/Website-Builds/cloudbreak
- Play: https://website-builds.github.io/cloudbreak/
- Demo video (YouTube, public, under 3 min): `<link>`

## 7. Bonus: Best AI-Powered Workflow Story (optional, $1,000)

<Only enter if you build part of it with JetBrains Air or Junie. Short case-study outline:>
- **The goal:** a booth-ready minigame in about a week.
- **How work was split between agents:** <for example, one agent drafted gameplay, another wrote the bot and simulation harness, and you reviewed diffs in the IDE>
- **Giving the agents context:** <constraints doc, the rules page, screenshots>
- **Where the tools helped most:** <balancing via simulation, catching layout bugs on portrait screens, …>
- **What you changed by hand after review:** <…>
- **What you learned:** <…>
