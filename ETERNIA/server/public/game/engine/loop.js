/**
 * ETERNIA · game/engine/loop.js
 *
 * Die Spielschleife. Ein einziges requestAnimationFrame für das ganze Spiel,
 * mit fester Obergrenze für den Zeitschritt, Einbruchserkennung und
 * Bildratenbegrenzung für schwache Geräte.
 *
 * Regeln:
 *  - dt wird auf `maxDelta` begrenzt (Tab-Wechsel, Ladespitzel).
 *  - Nach einem Einbruch werden keine Riesen-Schritte nachgeholt; lieber
 *    langsamer weiter als Sprünge.
 *  - Bei `document.hidden` pausiert die Schleife automatisch.
 */

export class GameLoop {
  constructor({ update, render, maxDelta = 0.1, targetFps = 0 } = {}) {
    this.update = update || (() => { });
    this.render = render || (() => { });
    this.maxDelta = maxDelta;
    this.targetFps = targetFps;
    this.running = false;
    this.rafId = null;
    this.lastTime = 0;
    this.accumulator = 0;
    this.elapsed = 0;
    this.frame = 0;
    this._fpsWindow = [];
    this.fps = 60;
    this.slowFrames = 0;
    this.fixedStep = 1 / 60;
    this.autoPause = true;
    this._paused = false;
    this._onVisibility = () => {
      if (!this.autoPause) return;
      if (document.hidden) this.pause(true);
      else this.resume(true);
    };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    document.addEventListener('visibilitychange', this._onVisibility);
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    document.removeEventListener('visibilitychange', this._onVisibility);
  }

  pause(silent = false) {
    this._paused = true;
    if (!silent) this.onPause?.();
  }

  resume(silent = false) {
    this._paused = false;
    this.lastTime = performance.now();
    if (!silent) this.onResume?.();
  }

  get paused() {
    return this._paused;
  }

  tick = (now) => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    if (this._paused) {
      this.lastTime = now;
      return;
    }

    let dt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    // Bildratenbegrenzung (z. B. 30 fps auf schwachen Geräten)
    if (this.targetFps > 0) {
      const minDelta = 1 / this.targetFps;
      this.accumulator += dt;
      if (this.accumulator < minDelta) return;
      dt = this.accumulator;
      this.accumulator = 0;
    }

    if (!isFinite(dt) || dt <= 0) return;

    // Einbruch erkennen (über 3 Frames hinweg langsam)
    if (dt > this.maxDelta * 0.5) {
      this.slowFrames++;
      if (this.slowFrames > 30 && this.targetFps !== 30) {
        this.targetFps = 30;
        this.onQualityDrop?.(30);
        this.slowFrames = 0;
      }
    } else {
      this.slowFrames = Math.max(0, this.slowFrames - 0.5);
    }

    dt = Math.min(dt, this.maxDelta);
    this.elapsed += dt;
    this.frame++;

    // Bildrate messen
    this._fpsWindow.push(dt);
    if (this._fpsWindow.length > 40) this._fpsWindow.shift();
    const avg = this._fpsWindow.reduce((a, b) => a + b, 0) / this._fpsWindow.length;
    this.fps = 1 / Math.max(avg, 0.0001);

    try {
      this.update(dt, this.elapsed);
      this.render(dt, this.elapsed);
    } catch (err) {
      // Ein Fehler im Spiel darf nicht die ganze Schleife töten: melden,
      // weiterlaufen. Bei Häufung stoppen, damit die Konsole lesbar bleibt.
      this.errorCount = (this.errorCount || 0) + 1;
      console.error('[loop] Fehler im Frame', err);
      if (this.errorCount > 120) {
        this.stop();
        console.error('[loop] Zu viele Fehler — Schleife gestoppt.');
        this.onFatal?.(err);
      }
    }
  };

  /** Setzt den FPS-Deckel zurück (z. B. nach Qualitätswechsel). */
  resetLimit() {
    this.targetFps = 0;
    this.slowFrames = 0;
  }
}

/**
 * Zeitgeber, der nur läuft, wenn das Spiel läuft. Nützlich für
 * Fähigkeits-Abklingzeiten in der Anzeige, Buffs und Ähnliches.
 */
export class Ticker {
  constructor() {
    this.timers = new Map();
    this.nextId = 1;
  }

  after(seconds, fn) {
    const id = this.nextId++;
    this.timers.set(id, { remaining: seconds, fn, repeat: 0 });
    return id;
  }

  every(seconds, fn, times = Infinity) {
    const id = this.nextId++;
    this.timers.set(id, { remaining: seconds, interval: seconds, fn, repeat: times - 1 });
    return id;
  }

  cancel(id) {
    this.timers.delete(id);
  }

  update(dt) {
    for (const [id, timer] of this.timers) {
      timer.remaining -= dt;
      if (timer.remaining > 0) continue;
      try {
        timer.fn();
      } catch (e) {
        console.error('[ticker]', e);
      }
      if (timer.repeat > 0) {
        timer.remaining += timer.interval;
        timer.repeat--;
      } else {
        this.timers.delete(id);
      }
    }
  }

  clear() {
    this.timers.clear();
  }
}
