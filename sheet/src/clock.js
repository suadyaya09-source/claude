// One clock for every animation, so the whole piece can be slowed or stepped.
export const clock = {
  t: 0, last: 0, scale: 1, paused: false, timers: [],
  now() { return this.t; },
  tick(real) {
    if (!this.last) this.last = real;
    const d = Math.min(50, Math.max(0, real - this.last));
    this.last = real;
    if (!this.paused) this.t += d * this.scale;
    return this.paused ? 0 : (d * this.scale) / 1000;
  },
  advance(ms) { this.t += ms; return ms / 1000; },
  after(ms, fn) { const h = { at: this.t + ms, fn }; this.timers.push(h); return h; },
  cancel(h) { const i = this.timers.indexOf(h); if (i >= 0) this.timers.splice(i, 1); },
  run() {
    if (!this.timers.length) return;
    const due = this.timers.filter((h) => h.at <= this.t);
    if (!due.length) return;
    this.timers = this.timers.filter((h) => h.at > this.t);
    for (const h of due) { try { h.fn(); } catch (e) { console.error(e); } }
  },
};
