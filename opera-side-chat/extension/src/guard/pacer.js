// Keeps a human pace: a minimum gap plus random jitter between page loads on the same site.
export class Pacer {
  constructor({ minGapMs = 3000, jitterMs = 2000, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), random = Math.random } = {}) {
    Object.assign(this, { minGapMs, jitterMs, now, sleep, random });
    this.last = new Map();
  }

  async wait(hostname) {
    const prev = this.last.get(hostname);
    if (prev !== undefined) {
      const gap = this.minGapMs + this.random() * this.jitterMs;
      const remaining = prev + gap - this.now();
      if (remaining > 0) await this.sleep(Math.round(remaining));
    }
    this.last.set(hostname, this.now());
  }
}
