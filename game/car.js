// car.js — one race car: arcade physics (accelerate, brake, steer, drift) and
// its hand-drawn top-down sprite. No image assets: the body, spoiler, wheels,
// windshield and racing number are all canvas shapes.
'use strict';

import { TRACK_HALF_WIDTH, TRACK_POINTS, SAMPLE_COUNT, nearestSample, sampleDelta, trackTangent, TRACK_LENGTH, TRACK_SPACING } from './track.js';

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;

// Distinct silhouettes: each driver gets a body colour, a nose style and a number.
export const DRIVERS = [
  { name: 'YOU', color: '#ff4d2e', dark: '#b3270f', number: 7, nose: 'sharp' },
  { name: 'MARA', color: '#2e7dff', dark: '#144a9e', number: 12, nose: 'round' },
  { name: 'JUNO', color: '#22c55e', dark: '#137a37', number: 23, nose: 'sharp' },
  { name: 'KIKO', color: '#eab308', dark: '#8a6d03', number: 5, nose: 'round' },
  { name: 'VELA', color: '#a855f7', dark: '#6b21a8', number: 88, nose: 'sharp' },
  { name: 'OTTO', color: '#ec4899', dark: '#9d174d', number: 31, nose: 'round' },
];

export class RaceCar {
  constructor(driverIndex, isPlayer) {
    const d = DRIVERS[driverIndex];
    this.driver = d;
    this.isPlayer = isPlayer;
    this.x = 0;
    this.y = 0;
    this.angle = 0; // radians, 0 = east
    this.speed = 0; // world units per second (forward positive)
    this.steer = 0; // smoothed steering input -1..1
    this.drifting = false;
    this.boost = 0; // remaining boost seconds
    this.boostCooldown = 0;
    this.offTrack = false;
    this.nearest = -1; // nearest centreline sample
    this.progress = 0; // unwrapped distance travelled along the track
    this.lap = 1;
    this.finished = false;
    this.finishTime = 0;
    this.lastLapTime = 0;
    this.lapStartTime = 0;
    this.bestLap = 0;
    this.spin = 0; // spin-out timer after a hard hit
    this.slip = 0; // lateral slip amount, for skid marks and smoke
    this.skidLeft = 0;
    this.skidRight = 0;
    this.wallHits = 0;
  }

  // Place the car on the start grid, slot 0 at the front.
  placeOnGrid(slot) {
    const row = Math.floor(slot / 2);
    const side = slot % 2 === 0 ? -1 : 1;
    const idx = (SAMPLE_COUNT - 26 - row * 16 + SAMPLE_COUNT) % SAMPLE_COUNT;
    const p = TRACK_POINTS[idx];
    const t = trackTangent(idx);
    const nx = -t[1];
    const ny = t[0];
    this.x = p[0] + nx * side * 42;
    this.y = p[1] + ny * side * 42;
    this.angle = Math.atan2(t[1], t[0]);
    this.nearest = idx;
    this.progress = -((26 + row * 16) * TRACK_SPACING);
    this.speed = 0;
  }

  get speedKmh() {
    return Math.abs(this.speed) * 0.55;
  }

  // One physics step. `input` is {up, down, left, right, drift} (0/1).
  // `now` is the race clock in seconds.
  update(dt, input, now) {
    if (this.finished) {
      // Coast to a stop past the line.
      this.speed *= Math.pow(0.4, dt);
      this.x += Math.cos(this.angle) * this.speed * dt;
      this.y += Math.sin(this.angle) * this.speed * dt;
      return;
    }
    if (this.spin > 0) {
      this.spin -= dt;
      this.angle += dt * 7 * (this.spin > 0 ? 1 : 0);
      this.speed *= Math.pow(0.1, dt);
      this.x += Math.cos(this.angle) * this.speed * dt;
      this.y += Math.sin(this.angle) * this.speed * dt;
      return;
    }

    const maxSpeed = this.boost > 0 ? 720 : 560;
    const accel = this.boost > 0 ? 620 : 430;
    if (input.up) this.speed += accel * dt;
    if (input.down) this.speed -= this.speed > 30 ? 700 * dt : 260 * dt;
    // Drag and rolling resistance.
    this.speed -= this.speed * 0.35 * dt;
    if (!input.up && !input.down) this.speed -= this.speed * 0.55 * dt;
    if (this.offTrack) this.speed -= this.speed * 1.1 * dt; // grass drags hard
    if (this.speed > maxSpeed) this.speed = maxSpeed;
    if (this.speed < -140) this.speed = -140;
    if (Math.abs(this.speed) < 4 && !input.up && !input.down) this.speed = 0;

    // Steering: sharper at low speed, looser at full speed; drift loosens the rear.
    const steerTarget = (input.left ? -1 : 0) + (input.right ? 1 : 0);
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 9);
    const speedFactor = Math.min(1, Math.abs(this.speed) / 260);
    const grip = input.drift && Math.abs(this.speed) > 200 ? 1.9 : 1.0;
    const turnRate = this.steer * 2.6 * speedFactor * grip * Math.sign(this.speed || 1);
    this.angle += turnRate * dt;
    this.drifting = input.drift && Math.abs(this.speed) > 220 && Math.abs(this.steer) > 0.4;

    // Lateral slip: drift throws the tail out, which draws skid marks and smoke.
    const prevX = this.x;
    const prevY = this.y;
    this.x += Math.cos(this.angle) * this.speed * dt;
    this.y += Math.sin(this.angle) * this.speed * dt;
    const moved = Math.hypot(this.x - prevX, this.y - prevY);
    this.slip = this.drifting ? Math.min(1, Math.abs(this.steer)) : 0;
    if (this.boost > 0) this.boost -= dt;
    if (this.boostCooldown > 0) this.boostCooldown -= dt;

    // Track position, lap counting and off-track detection.
    const near = nearestSample(this.x, this.y, this.nearest);
    if (this.nearest >= 0) {
      let d = sampleDelta(this.nearest, near.index);
      // A huge jump means the nearest-sample search snapped across the loop;
      // trust only plausible per-frame movement.
      const maxStep = Math.ceil((Math.abs(this.speed) * dt + 40) / TRACK_SPACING) + 2;
      if (Math.abs(d) > maxStep) d = Math.sign(d) * maxStep;
      this.progress += d * TRACK_SPACING;
      const lap = Math.floor(this.progress / TRACK_LENGTH) + 1;
      if (lap > this.lap && now > 2) {
        this.lastLapTime = now - this.lapStartTime;
        if (!this.bestLap || this.lastLapTime < this.bestLap) this.bestLap = this.lastLapTime;
        this.lap = lap;
        this.lapStartTime = now;
      }
    }
    this.nearest = near.index;
    this.offTrack = near.dist > TRACK_HALF_WIDTH - 6;

    // Rear wheel world positions, for skid marks.
    const back = -CAR_LENGTH / 2 + 4;
    const ca = Math.cos(this.angle);
    const sa = Math.sin(this.angle);
    this.skidLeft = this.drifting || (this.offTrack && Math.abs(this.speed) > 150);
    this.skidRight = this.skidLeft;
    this._wheelL = [this.x + ca * back - sa * (CAR_WIDTH / 2 - 3), this.y + sa * back + ca * (CAR_WIDTH / 2 - 3)];
    this._wheelR = [this.x + ca * back + sa * (CAR_WIDTH / 2 - 3), this.y + sa * back - ca * (CAR_WIDTH / 2 - 3)];
    void moved;
  }

  // Hard hit: bounce, lose speed, spin out briefly.
  crash(otherAngle) {
    this.speed *= -0.25;
    this.spin = 0.7;
    this.angle = otherAngle;
    this.wallHits++;
  }

  // Draw the car top-down at its position and angle.
  draw(ctx) {
    const d = this.driver;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    const L = CAR_LENGTH;
    const W = CAR_WIDTH;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath();
    ctx.roundRect(-L / 2 + 3, -W / 2 + 4, L, W, 9);
    ctx.fill();
    // Wheels.
    ctx.fillStyle = '#141414';
    const wheelPos = [[-L / 2 + 8, -W / 2 - 2], [L / 2 - 12, -W / 2 - 2], [-L / 2 + 8, W / 2 - 4], [L / 2 - 12, W / 2 - 4]];
    for (const [wx, wy] of wheelPos) ctx.fillRect(wx, wy, 11, 6);
    // Body.
    ctx.fillStyle = d.color;
    ctx.beginPath();
    if (d.nose === 'sharp') {
      ctx.moveTo(L / 2, 0);
      ctx.lineTo(L / 2 - 10, -W / 2);
      ctx.lineTo(-L / 2 + 4, -W / 2);
      ctx.lineTo(-L / 2, -W / 2 + 5);
      ctx.lineTo(-L / 2, W / 2 - 5);
      ctx.lineTo(-L / 2 + 4, W / 2);
      ctx.lineTo(L / 2 - 10, W / 2);
    } else {
      ctx.roundRect(-L / 2, -W / 2, L, W, 11);
    }
    ctx.closePath();
    ctx.fill();
    // Nose stripe.
    ctx.fillStyle = d.dark;
    ctx.fillRect(L / 2 - 16, -W / 2 + 3, 4, W - 6);
    // Windshield and roof.
    ctx.fillStyle = '#101c2e';
    ctx.beginPath();
    ctx.roundRect(L / 2 - 24, -W / 2 + 4, 12, W - 8, 4);
    ctx.fill();
    ctx.fillStyle = d.dark;
    ctx.beginPath();
    ctx.roundRect(-4, -W / 2 + 5, 12, W - 10, 4);
    ctx.fill();
    // Rear spoiler.
    ctx.fillStyle = d.dark;
    ctx.fillRect(-L / 2 - 1, -W / 2 - 1, 5, W + 2);
    // Headlights.
    ctx.fillStyle = '#fff6b0';
    ctx.fillRect(L / 2 - 2, -W / 2 + 2, 3, 4);
    ctx.fillRect(L / 2 - 2, W / 2 - 6, 3, 4);
    // Racing number.
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(d.number), 2, 0);
    // Player marker: a bright chevron above the car.
    if (this.isPlayer) {
      ctx.fillStyle = '#ffe600';
      ctx.beginPath();
      ctx.moveTo(0, -W / 2 - 16);
      ctx.lineTo(-8, -W / 2 - 26);
      ctx.lineTo(8, -W / 2 - 26);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  rearWheels() {
    return [this._wheelL, this._wheelR];
  }
}
