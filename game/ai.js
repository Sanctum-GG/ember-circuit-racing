// ai.js — the rival drivers. Each AI steers toward a look-ahead point on the
// centreline, brakes for sharp corners, and runs at its own skill level so the
// field stays close for the whole race (rubber-banding keeps the pack tight).
'use strict';

import { TRACK_POINTS, SAMPLE_COUNT, trackTangent } from './track.js';

// Per-driver racing line offset and skill: Mara is the pacesetter, Otto the
// tail-ender, the others spread between.
const AI_TUNING = [
  { offset: -30, skill: 0.97, aggression: 0.9 }, // Mara
  { offset: 28, skill: 0.94, aggression: 0.8 }, // Juno
  { offset: -8, skill: 0.91, aggression: 0.85 }, // Kiko
  { offset: 34, skill: 0.88, aggression: 0.7 }, // Vela
  { offset: 0, skill: 0.85, aggression: 0.75 }, // Otto
];

export function makeAiDriver(carIndex) {
  const tune = AI_TUNING[carIndex - 1] ?? AI_TUNING[0];
  return {
    // Returns {up, down, left, right, drift} for this car.
    drive(car, playerProgress, now) {
      const input = { up: 0, down: 0, left: 0, right: 0, drift: 0 };
      // Rubber-band: fall behind the player and the AI finds a little extra
      // pace; run ahead and it eases off, so the race never spreads out.
      const gap = playerProgress - car.progress;
      let pace = tune.skill;
      if (gap > 500) pace += 0.06;
      else if (gap < -500) pace -= 0.05;
      pace = Math.max(0.78, Math.min(1.0, pace));

      // Look-ahead target on the racing line.
      const look = Math.max(26, Math.floor(Math.abs(car.speed) * 0.09));
      const targetIdx = (car.nearest + look) % SAMPLE_COUNT;
      const tp = TRACK_POINTS[targetIdx];
      const t = trackTangent(targetIdx);
      const nx = -t[1];
      const ny = t[0];
      const tx = tp[0] + nx * tune.offset;
      const ty = tp[1] + ny * tune.offset;

      // Steer toward the target.
      const dx = tx - car.x;
      const dy = ty - car.y;
      const desired = Math.atan2(dy, dx);
      let diff = desired - car.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (diff > 0.09) input.right = 1;
      else if (diff < -0.09) input.left = 1;

      // Brake when the road ahead bends sharply.
      const ahead = trackTangent((car.nearest + 60) % SAMPLE_COUNT);
      const here = trackTangent(car.nearest);
      const bend = Math.abs(here[0] * ahead[1] - here[1] * ahead[0]);
      const targetSpeed = bend > 0.35 ? 250 : bend > 0.18 ? 380 : 560;
      if (Math.abs(car.speed) > targetSpeed * pace + 40) input.down = 1;
      else input.up = 1;

      // Drift through the sharp corners for flavour (and smoke).
      if (bend > 0.28 && Math.abs(car.speed) > 240) input.drift = 1;
      void now;
      return input;
    },
  };
}
