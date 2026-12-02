// hud.js — the DOM overlay: top bar (score, position, lap, time), the speed
// gauge, hearts and coins in the corner, and the live minimap. Canvas draws the
// world; the HUD is DOM so the numbers stay big, crisp and readable.
'use strict';

import { TRACK_POINTS, trackBounds } from './track.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.scoreEl = $('score');
    this.posEl = $('position');
    this.lapEl = $('lap');
    this.timeEl = $('time');
    this.bestEl = $('best');
    this.speedEl = $('speed-num');
    this.speedFill = $('speed-fill');
    this.coinsEl = $('coins');
    this.heartsEl = $('hearts');
    this.msgEl = $('center-msg');
    this.map = $('minimap');
    this.mapCtx = this.map.getContext('2d');
    this.bounds = trackBounds();
    this._lastMsg = '';
  }

  // pos is 1-based, total is the field size.
  update(state) {
    this.scoreEl.textContent = String(state.score).padStart(6, '0');
    this.posEl.textContent = `${state.position}${ordinal(state.position)}/${state.total}`;
    this.posEl.className = 'pos p' + state.position;
    this.lapEl.textContent = `LAP ${Math.min(state.lap, state.totalLaps)}/${state.totalLaps}`;
    this.timeEl.textContent = formatTime(state.time);
    this.bestEl.textContent = state.bestLap > 0 ? 'BEST ' + formatTime(state.bestLap) : 'BEST --:--.--';
    this.speedEl.textContent = String(Math.round(state.speedKmh));
    this.speedFill.style.width = Math.min(100, (state.speedKmh / 310) * 100) + '%';
    this.coinsEl.textContent = '🪙 ' + state.coins;
    this.heartsEl.textContent = '♥'.repeat(state.hearts) + '♡'.repeat(Math.max(0, 3 - state.hearts));
    this.drawMinimap(state.cars, state.playerIndex);
  }

  showMessage(text, sub = '') {
    if (text === this._lastMsg && sub === this._lastSub) return;
    this._lastMsg = text;
    this._lastSub = sub;
    this.msgEl.innerHTML = text ? `<div class="big-msg">${text}</div>${sub ? `<div class="sub-msg">${sub}</div>` : ''}` : '';
  }

  clearMessage() {
    this._lastMsg = '';
    this.msgEl.innerHTML = '';
  }

  drawMinimap(cars, playerIndex) {
    const ctx = this.mapCtx;
    const W = this.map.width;
    const H = this.map.height;
    const b = this.bounds;
    const sx = W / (b.maxX - b.minX);
    const sy = H / (b.maxY - b.minY);
    const s = Math.min(sx, sy) * 0.94;
    const ox = (W - (b.maxX - b.minX) * s) / 2;
    const oy = (H - (b.maxY - b.minY) * s) / 2;
    const px = (x) => ox + (x - b.minX) * s;
    const py = (y) => oy + (y - b.minY) * s;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10,20,14,0.72)';
    ctx.fillRect(0, 0, W, H);
    // Track loop.
    ctx.beginPath();
    TRACK_POINTS.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(px(x), py(y)) : ctx.lineTo(px(x), py(y))));
    ctx.closePath();
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#33363d';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Start line tick.
    const [sx0, sy0] = TRACK_POINTS[0];
    ctx.fillStyle = '#fff';
    ctx.fillRect(px(sx0) - 4, py(sy0) - 2, 8, 4);
    // Cars.
    cars.forEach((car, i) => {
      ctx.fillStyle = car.driver.color;
      ctx.beginPath();
      ctx.arc(px(car.x), py(car.y), i === playerIndex ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (i === playerIndex) {
        ctx.strokeStyle = '#ffe600';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
  }
}

function ordinal(n) {
  if (n === 1) return 'st';
  if (n === 2) return 'nd';
  if (n === 3) return 'rd';
  return 'th';
}

export function formatTime(t) {
  if (!t || t <= 0 || !Number.isFinite(t)) return '0:00.00';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
