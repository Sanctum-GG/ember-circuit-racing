// particles.js — drift smoke, boost flames, sparks, confetti and skid marks.
// All effects are plain canvas shapes; nothing is loaded from a file.
'use strict';

export class Particles {
  constructor() {
    this.list = [];
    this.skids = []; // fading tyre marks: {x1,y1,x2,y2,life}
  }

  smoke(x, y, vx, vy) {
    this.list.push({ kind: 'smoke', x, y, vx: vx * 0.3 + (Math.random() - 0.5) * 30, vy: vy * 0.3 + (Math.random() - 0.5) * 30, life: 0.9, max: 0.9, size: 10 + Math.random() * 8 });
  }

  flame(x, y, angle) {
    this.list.push({ kind: 'flame', x, y, vx: -Math.cos(angle) * 120 + (Math.random() - 0.5) * 40, vy: -Math.sin(angle) * 120 + (Math.random() - 0.5) * 40, life: 0.35, max: 0.35, size: 9 + Math.random() * 6 });
  }

  spark(x, y) {
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 80 + Math.random() * 160;
      this.list.push({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.4, max: 0.4, size: 2 + Math.random() * 2 });
    }
  }

  confetti(x, y) {
    const colors = ['#ff5a5a', '#ffd23e', '#4ec6ff', '#ff8fd1', '#7dff6a', '#ffffff'];
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 260;
      this.list.push({ kind: 'confetti', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, life: 1.6 + Math.random(), max: 2.4, size: 4 + Math.random() * 4, color: colors[i % colors.length], rot: Math.random() * Math.PI });
    }
  }

  coinBurst(x, y) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 140;
      this.list.push({ kind: 'coin', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, max: 0.5, size: 5 + Math.random() * 3 });
    }
  }

  addSkid(x1, y1, x2, y2) {
    this.skids.push({ x1, y1, x2, y2, life: 4 });
    if (this.skids.length > 400) this.skids.splice(0, this.skids.length - 400);
  }

  update(dt) {
    for (const p of this.list) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'smoke') { p.size += 26 * dt; p.vx *= 0.98; p.vy *= 0.98; }
      if (p.kind === 'confetti') { p.vy += 300 * dt; p.rot += dt * 6; }
      if (p.kind === 'coin') { p.vy += 200 * dt; }
    }
    this.list = this.list.filter((p) => p.life > 0);
    for (const s of this.skids) s.life -= dt;
    this.skids = this.skids.filter((s) => s.life > 0);
  }

  draw(ctx) {
    // Skid marks under the cars.
    ctx.save();
    ctx.lineCap = 'round';
    for (const s of this.skids) {
      ctx.strokeStyle = `rgba(20,20,20,${Math.min(0.55, s.life * 0.2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
    ctx.restore();
    for (const p of this.list) {
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(235,235,235,${a * 0.5})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'flame') {
        ctx.fillStyle = a > 0.5 ? `rgba(255,190,60,${a})` : `rgba(255,90,30,${a})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(255,220,120,${a})`;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      } else if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = a;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
        ctx.globalAlpha = 1;
      } else if (p.kind === 'coin') {
        ctx.fillStyle = `rgba(255,210,62,${a})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}
