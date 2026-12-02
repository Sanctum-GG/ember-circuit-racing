[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Sanctum-GG/ember-circuit-racing/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Sanctum-GG/ember-circuit-racing/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

# Ember Circuit — Neon Grand Prix

An original top-down arcade racer built for the make.fun best-racing-game bounty.

Six cars, three laps around the Ember Circuit — a hand-designed club track with a
hairpin, a fast S, a sweeping bowl and a tight final chicane. Out-brake the pack,
ride the cyan boost pads, grab coins, drift the corners, and take the checkered flag.

## Play

Open `game/index.html` from any static server (or run `node serve.ts` and open
http://localhost:8080):

- **↑ / W** accelerate · **↓ / S** brake / reverse
- **← → / A D** steer · **SPACE** handbrake drift
- **P** pause · **R** restart · **M** mute

The HUD shows score, live position, lap counter (LAP x/3), race time, best lap,
a speedometer in km/h, hearts and coins — plus a live minimap of the whole circuit.

## Scoring

- Coins: +100 each (they respawn every lap) · Lap completed: +500
- Finish bonus: 1st +2000, 2nd +1500, 3rd +1200, 4th +900, 5th +700, 6th +500,
  plus a time bonus. Hard hits cost a heart; the pit crew patches you back up.

## Tech

Plain HTML5 canvas + ES modules, zero libraries, zero network requests, all
sound synthesized with WebAudio. Source is split by job:

- `game/track.js` — spline track, lap maths, coins, boost pads, scenery layer
- `game/car.js` — arcade car physics and the hand-drawn car sprite
- `game/ai.js` — rival drivers with rubber-banding so the pack stays close
- `game/particles.js` — drift smoke, flames, sparks, confetti, skid marks
- `game/audio.js` — synthesized engine, coin, crash, countdown and fanfare
- `game/hud.js` — DOM HUD and live minimap
- `game/main.js` — states, input, camera, collisions, scoring, render loop

`main.ts` (Node 22, standard library only) hands the entry in: it copies
`game/` and `screenshots/` to the output directory and writes `dossier.json`
with the kit's `vendor/makefun-game.ts`.

## Demo mode

`game/index.html?autopilot=1` starts a self-driven race (handy for watching the
game play itself). `&steps=N` runs N physics steps per frame to fast-forward.

MIT licensed. Made for the make.fun bounty
https://make.fun/bounty/best-racing-game-20261202-2000 — by sanctum-gg.
