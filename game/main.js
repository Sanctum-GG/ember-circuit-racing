// main.js — Ember Circuit: game states, input, camera, collisions, scoring and
// the render loop. Wires together track.js, car.js, ai.js, particles.js,
// audio.js and hud.js. Runs offline from static files only.
'use strict';

import { TRACK_POINTS, TRACK_LENGTH, SAMPLE_COUNT, buildCoins, buildBoostPads, renderStaticLayer, trackBounds, trackTangent } from './track.js';
import { RaceCar, DRIVERS, CAR_LENGTH } from './car.js';
import { makeAiDriver } from './ai.js';
import { Particles } from './particles.js';
import { SoundBank } from './audio.js';
import { Hud, formatTime } from './hud.js';

const TOTAL_LAPS = 3;
const FIELD_SIZE = 6;
const FINISH_BONUS = [2000, 1500, 1200, 900, 700, 500];

const params = new URLSearchParams(location.search);
const AUTOPILOT = params.get('autopilot') === '1';
const FAST_STEPS = Math.max(1, Math.min(6, parseInt(params.get('steps') || '1', 10) || 1));

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const hud = new Hud();
const sounds = new SoundBank();
const particles = new Particles();

let staticLayer = null;
let cars = [];
let aiDrivers = [];
let autopilotDriver = null;
let coins = [];
let pads = [];
let state = 'menu'; // menu | countdown | racing | finished
let raceTime = 0;
let countdownT = 0;
let countdownStep = -1;
let score = 0;
let coinsCollected = 0;
let hearts = 3;
let heartTimer = 0;
let hurtCooldown = 0;
let finishDelay = 0;
let confettiDone = false;
let paused = false;
let lastTs = 0;
let camX = 0;
let camY = 0;
let camScale = 1;
let lapFlashUntil = 0;
let lapFlashText = '';
let bestScore = 0;
try { bestScore = parseInt(localStorage.getItem('ember-circuit-best') || '0', 10) || 0; } catch { bestScore = 0; }

const keys = {};
const input = { up: 0, down: 0, left: 0, right: 0, drift: 0 };

function readKeys() {
  input.up = keys['ArrowUp'] || keys['KeyW'] ? 1 : 0;
  input.down = keys['ArrowDown'] || keys['KeyS'] ? 1 : 0;
  input.left = keys['ArrowLeft'] || keys['KeyA'] ? 1 : 0;
  input.right = keys['ArrowRight'] || keys['KeyD'] ? 1 : 0;
  input.drift = keys['Space'] ? 1 : 0;
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (state === 'racing' || state === 'countdown') togglePause();
  }
  if (e.code === 'KeyR' && (state === 'racing' || state === 'finished')) startRace();
  if (e.code === 'Enter' && state === 'menu') startRace();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });

function toggleMute() {
  sounds.setMuted(!sounds.muted);
  document.getElementById('mute-btn').textContent = sounds.muted ? '🔇' : '🔊';
}

function togglePause() {
  paused = !paused;
  document.getElementById('pause').classList.toggle('hidden', !paused);
  if (!paused) lastTs = performance.now();
}

document.getElementById('start-btn').addEventListener('click', () => { sounds.unlock(); startRace(); });
document.getElementById('restart-btn').addEventListener('click', () => startRace());
document.getElementById('menu-btn').addEventListener('click', () => showMenu());
document.getElementById('mute-btn').addEventListener('click', () => { sounds.unlock(); toggleMute(); });
document.getElementById('how-btn').addEventListener('click', () => {
  document.getElementById('howto').classList.toggle('hidden');
});

function showMenu() {
  state = 'menu';
  document.getElementById('menu').classList.remove('hidden');
  document.getElementById('gameover').classList.add('hidden');
  document.getElementById('pause').classList.add('hidden');
  document.getElementById('best-score').textContent = bestScore > 0 ? `BEST SCORE ${bestScore.toLocaleString()}` : '';
  hud.clearMessage();
  // Park the cars on the grid behind the menu so the menu shows the track.
  setupRace();
  state = 'menu';
}

function setupRace() {
  cars = [];
  aiDrivers = [];
  for (let i = 0; i < FIELD_SIZE; i++) {
    const car = new RaceCar(i, i === 0);
    car.placeOnGrid(FIELD_SIZE - 1 - i); // player starts last, AI ahead
    cars.push(car);
    if (i > 0) aiDrivers.push(makeAiDriver(i));
  }
  autopilotDriver = makeAiDriver(1);
  coins = buildCoins();
  pads = buildBoostPads();
  particles.list.length = 0;
  particles.skids.length = 0;
  raceTime = 0;
  score = 0;
  coinsCollected = 0;
  hearts = 3;
  heartTimer = 0;
  hurtCooldown = 0;
  finishDelay = 0;
  confettiDone = false;
  lapFlashUntil = 0;
  const p = cars[0];
  camX = p.x;
  camY = p.y;
}

function startRace() {
  sounds.unlock();
  setupRace();
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('gameover').classList.add('hidden');
  document.getElementById('pause').classList.add('hidden');
  state = 'countdown';
  countdownT = 3.6;
  countdownStep = 4;
  hud.showMessage('3', 'GET READY — EMBER CIRCUIT');
}

// Current running order: finished cars by finish time, then by progress.
function runningOrder() {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

function playerPosition() {
  return runningOrder().indexOf(cars[0]) + 1;
}

function hurtPlayer() {
  if (hurtCooldown > 0 || hearts <= 0) return;
  hearts--;
  hurtCooldown = 1.6;
  sounds.crash();
  if (hearts <= 0) {
    // Totalled: spin out, then the pit crew patches the car back to 2 hearts.
    cars[0].spin = 1.4;
    hearts = 2;
    hud.showMessage('CRASHED!', 'PIT CREW PATCHED YOU UP — 2 HEARTS LEFT');
    lapFlashUntil = raceTime + 1.6;
  }
}

function stepPhysics(dt) {
  if (state === 'countdown') {
    countdownT -= dt;
    const step = Math.ceil(countdownT);
    if (step !== countdownStep && step >= 0) {
      countdownStep = step;
      if (step === 0) {
        hud.showMessage('GO!', '3 LAPS — FIRST TO THE LINE WINS');
        sounds.beep(true);
      } else {
        hud.showMessage(String(step), 'GET READY — EMBER CIRCUIT');
        sounds.beep(false);
      }
    }
    if (countdownT <= 0) {
      state = 'racing';
      raceTime = 0;
      for (const c of cars) c.lapStartTime = 0;
      hud.clearMessage();
    }
    return;
  }
  if (state !== 'racing') return;

  raceTime += dt;
  readKeys();
  const player = cars[0];
  const prevLap = player.lap;

  // Player input (or autopilot in demo mode).
  const pInput = AUTOPILOT ? autopilotDriver.drive(player, player.progress, raceTime) : input;
  player.update(dt, pInput, raceTime);

  // AI rivals.
  for (let i = 1; i < FIELD_SIZE; i++) {
    cars[i].update(dt, aiDrivers[i - 1].drive(cars[i], player.progress, raceTime), raceTime);
  }

  // Finish detection.
  for (const c of cars) {
    if (!c.finished && c.lap > TOTAL_LAPS) {
      c.finished = true;
      c.finishTime = raceTime;
    }
  }

  // Lap flash + sound for the player.
  if (player.lap > prevLap && player.lap <= TOTAL_LAPS) {
    sounds.lap();
    score += 500;
    coins = buildCoins();
    const msg = player.lap === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${player.lap}/${TOTAL_LAPS}`;
    hud.showMessage(msg, player.bestLap > 0 ? `LAST LAP ${formatTime(player.lastLapTime)}` : '');
    lapFlashUntil = raceTime + 1.6;
  }
  if (raceTime > lapFlashUntil && lapFlashText === '') hud.clearMessage();

  // Score trickles in with distance driven.
  score += Math.abs(player.speed) * dt * 0.06;

  // Coins.
  for (const coin of coins) {
    if (coin.taken) continue;
    const dx = coin.x - player.x;
    const dy = coin.y - player.y;
    if (dx * dx + dy * dy < 42 * 42) {
      coin.taken = true;
      coinsCollected++;
      score += 100;
      sounds.coin();
      particles.coinBurst(coin.x, coin.y);
    }
  }

  // Boost pads.
  for (const pad of pads) {
    pad.pulse += dt;
    const dx = pad.x - player.x;
    const dy = pad.y - player.y;
    if (dx * dx + dy * dy < 55 * 55 && player.boostCooldown <= 0) {
      player.boost = 1.6;
      player.boostCooldown = 2.5;
      score += 25;
      sounds.boost();
    }
    if (player.boost > 0) {
      particles.flame(player.x - Math.cos(player.angle) * 26, player.y - Math.sin(player.angle) * 26, player.angle);
    }
  }

  // Car-to-car collisions: push apart, and a hard hit costs the player a heart.
  for (let i = 0; i < FIELD_SIZE; i++) {
    for (let j = i + 1; j < FIELD_SIZE; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 34;
      if (d > 0.01 && d < min) {
        const nx = dx / d;
        const ny = dy / d;
        const overlap = (min - d) / 2;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
        const rel = Math.abs(a.speed - b.speed);
        if (rel > 240) {
          particles.spark((a.x + b.x) / 2, (a.y + b.y) / 2);
          if (i === 0 || j === 0) hurtPlayer();
          const other = i === 0 ? b : a;
          other.speed *= 0.6;
        } else {
          const avg = (a.speed + b.speed) / 2;
          a.speed = avg * 0.96;
          b.speed = avg * 0.96;
        }
      }
    }
  }

  // Drift smoke + skid marks.
  for (const c of cars) {
    if (c.drifting) {
      const [wl, wr] = c.rearWheels();
      if (wl && wr) {
        particles.smoke(wl[0], wl[1], 0, 0);
        particles.smoke(wr[0], wr[1], 0, 0);
        particles.addSkid(wl[0], wl[1], wl[0] + (Math.random() - 0.5) * 4, wl[1] + (Math.random() - 0.5) * 4);
        particles.addSkid(wr[0], wr[1], wr[0] + (Math.random() - 0.5) * 4, wr[1] + (Math.random() - 0.5) * 4);
      }
    }
    if (c.offTrack && Math.abs(c.speed) > 150) {
      const [wl] = c.rearWheels();
      if (wl) particles.smoke(wl[0], wl[1], 0, 0);
    }
  }

  // Hearts slowly regenerate.
  if (hearts < 3) {
    heartTimer += dt;
    if (heartTimer > 20) { hearts++; heartTimer = 0; }
  }
  if (hurtCooldown > 0) hurtCooldown -= dt;

  // Engine sound follows the player.
  sounds.engine(player.speedKmh, !!pInput.up, true);

  // Player finished: confetti, then the results panel.
  if (player.finished && !confettiDone) {
    confettiDone = true;
    finishDelay = 2.2;
    score += FINISH_BONUS[playerPosition() - 1];
    score += Math.max(0, Math.round((300 - raceTime) * 5));
    sounds.fanfare();
    sounds.engine(0, false, false);
    particles.confetti(player.x, player.y);
  }
  if (player.finished) {
    finishDelay -= dt;
    if (finishDelay <= 0) showResults();
  }
}

function showResults() {
  state = 'finished';
  const pos = playerPosition();
  const finalScore = Math.round(score);
  if (finalScore > bestScore) {
    bestScore = finalScore;
    try { localStorage.setItem('ember-circuit-best', String(bestScore)); } catch { /* private mode */ }
  }
  document.getElementById('final-pos').textContent = `${pos}${['st', 'nd', 'rd'][pos - 1] || 'th'}`;
  document.getElementById('final-pos').className = 'final-pos p' + pos;
  document.getElementById('final-score').textContent = finalScore.toLocaleString();
  document.getElementById('final-time').textContent = formatTime(raceTime);
  document.getElementById('final-best').textContent = cars[0].bestLap > 0 ? formatTime(cars[0].bestLap) : '--:--.--';
  document.getElementById('final-coins').textContent = String(coinsCollected);
  document.getElementById('final-msg').textContent =
    pos === 1 ? 'CHAMPION OF THE EMBER CIRCUIT!' :
    pos <= 3 ? 'PODIUM FINISH — SO CLOSE TO THE TOP!' :
    'RACE COMPLETE — THE PACK WAS FASTER TODAY.';
  document.getElementById('gameover').classList.remove('hidden');
  hud.clearMessage();
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);

function drawCoinsAndPads(now) {
  for (const pad of pads) {
    const pulse = 0.55 + 0.45 * Math.sin(pad.pulse * 6);
    ctx.save();
    ctx.translate(pad.x, pad.y);
    ctx.rotate(pad.angle);
    ctx.fillStyle = `rgba(0,229,255,${0.35 + pulse * 0.4})`;
    ctx.beginPath();
    ctx.roundRect(-34, -46, 68, 92, 10);
    ctx.fill();
    ctx.fillStyle = '#e8fdff';
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(-14 + k * 22, -18);
      ctx.lineTo(2 + k * 22, 0);
      ctx.lineTo(-14 + k * 22, 18);
      ctx.lineTo(-2 + k * 22, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  for (const coin of coins) {
    if (coin.taken) continue;
    const wob = Math.abs(Math.sin(now * 3 + coin.spin));
    ctx.save();
    ctx.translate(coin.x, coin.y);
    ctx.scale(0.45 + wob * 0.55, 1);
    ctx.fillStyle = '#b8860b';
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff3a0';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 0, 1);
    ctx.restore();
  }
}

function drawSpeedLines() {
  const p = cars[0];
  if (state !== 'racing' || p.speedKmh < 210) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const strength = Math.min(1, (p.speedKmh - 210) / 90);
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${0.35 * strength})`;
  ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const edge = i % 4;
    let x, y, dx, dy;
    if (edge === 0) { x = Math.random() * w; y = -10; dx = 0; dy = 60 + Math.random() * 60; }
    else if (edge === 1) { x = Math.random() * w; y = h + 10; dx = 0; dy = -60 - Math.random() * 60; }
    else if (edge === 2) { x = -10; y = Math.random() * h; dx = 60 + Math.random() * 60; dy = 0; }
    else { x = w + 10; y = Math.random() * h; dx = -60 - Math.random() * 60; dy = 0; }
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx * strength, y + dy * strength);
    ctx.stroke();
  }
  ctx.restore();
}

function render(now) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);
  // Grass under everything: the camera can look past the static layer's edge.
  ctx.fillStyle = '#3f9e4d';
  ctx.fillRect(0, 0, w, h);
  const p = cars[0];
  // Camera: follow the player with a look-ahead, smoothed.
  const look = Math.min(1, Math.abs(p.speed) / 560) * 160;
  const tx = p.x + Math.cos(p.angle) * look;
  const ty = p.y + Math.sin(p.angle) * look;
  camX += (tx - camX) * 0.12;
  camY += (ty - camY) * 0.12;
  camScale = Math.min(w / 1560, h / 940);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(camScale, camScale);
  ctx.translate(-camX, -camY);
  // Static world.
  const b = staticLayer.bounds;
  ctx.drawImage(staticLayer.canvas, b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
  drawCoinsAndPads(now);
  particles.draw(ctx);
  // Cars, sorted so the player draws on top.
  const order = [...cars].sort((a, c) => (a.isPlayer ? 1 : 0) - (c.isPlayer ? 1 : 0));
  for (const c of order) c.draw(ctx);
  ctx.restore();
  drawSpeedLines();
  // Off-track warning vignette.
  if (state === 'racing' && p.offTrack) {
    ctx.fillStyle = 'rgba(255,60,30,0.10)';
    ctx.fillRect(0, 0, w, h);
  }
}

function frame(ts) {
  requestAnimationFrame(frame);
  const dtRaw = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
  lastTs = ts;
  if (paused) { render(ts / 1000); return; }
  for (let s = 0; s < FAST_STEPS; s++) stepPhysics(dtRaw);
  particles.update(dtRaw);
  if (state === 'racing' || state === 'countdown' || state === 'finished') {
    hud.update({
      score: Math.round(score),
      position: playerPosition(),
      total: FIELD_SIZE,
      lap: cars[0].lap,
      totalLaps: TOTAL_LAPS,
      time: raceTime,
      bestLap: cars[0].bestLap,
      speedKmh: cars[0].speedKmh,
      coins: coinsCollected,
      hearts,
      cars,
      playerIndex: 0,
    });
  }
  render(ts / 1000);
}

// Test/automation handle: the real game state, read-only for screenshots.
window.__ember = {
  get state() { return state; },
  get raceTime() { return raceTime; },
  get score() { return Math.round(score); },
  get lap() { return cars[0] ? cars[0].lap : 1; },
  get position() { return playerPosition(); },
  get speedKmh() { return cars[0] ? cars[0].speedKmh : 0; },
  get drifting() { return cars[0] ? cars[0].drifting : false; },
  get coins() { return coinsCollected; },
  get hearts() { return hearts; },
  get finished() { return state === 'finished'; },
  get cars() { return cars.map((c) => ({ x: c.x, y: c.y, lap: c.lap, finished: c.finished })); },
};

// Boot.
staticLayer = renderStaticLayer();
resize();
setupRace();
// Centre the camera on the grid before the first frame.
camX = cars[0].x;
camY = cars[0].y;
showMenu();
document.getElementById('menu-best').textContent = bestScore > 0 ? `BEST SCORE ${bestScore.toLocaleString()}` : '';
if (AUTOPILOT) {
  setTimeout(() => { sounds.unlock(); startRace(); }, 500);
}
lastTs = performance.now();
requestAnimationFrame(frame);
