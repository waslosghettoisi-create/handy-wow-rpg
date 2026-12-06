/**
 * ETERNIA · game/engine/animation.js
 *
 * Kleine Animationsbibliothek ohne Abhängigkeiten: Tweening, Federung,
 * Zeitachsen und Kurven. Alles in einer Datei, weil es überall gebraucht wird:
 * UI-Übergänge, Kameraschwenks, Figurenbewegungen, Partikel.
 *
 * Bewusst schlank: kein Objektbaum, keine Szenengraphen — nur Werte.
 */

/* =========================================================
   Kurven
   ========================================================= */

export const Easing = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => t * (2 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  inOutQuart: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
  outExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  outBack: (t, s = 1.7) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  outElastic: (t) => {
    if (t === 0 || t === 1) return t;
    const c = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c) + 1;
  },
  inBounce: (t) => 1 - Easing.outBounce(1 - t),
  outBounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  }
};

/* =========================================================
   Werte-Helfer
   ========================================================= */

export const Num = {
  lerp: (a, b, t) => a + (b - a) * t,
  clamp: (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v),
  clamp01: (v) => (v < 0 ? 0 : v > 1 ? 1 : v),
  approach: (current, target, maxDelta) => {
    const d = target - current;
    if (Math.abs(d) <= maxDelta) return target;
    return current + Math.sign(d) * maxDelta;
  },
  round: (v, digits = 0) => {
    const p = Math.pow(10, digits);
    return Math.round(v * p) / p;
  },
  /** Weiche Annäherung unabhängig von der Bildrate. */
  damp: (current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt)),
  /** Spiegelt einen Wert um die Mitte. */
  pingPong: (t, length) => {
    const cycle = length * 2;
    const v = ((t % cycle) + cycle) % cycle;
    return v <= length ? v : cycle - v;
  }
};

/* =========================================================
   Tween
   ========================================================= */

let _tweenId = 0;

export class Tween {
  /**
   * @param {object} config
   * @param {number} config.from Startwert
   * @param {number} config.to Zielwert
   * @param {number} config.duration Sekunden
   * @param {Function} [config.ease]
   * @param {Function} [config.onUpdate] erhält (value, progress)
   * @param {Function} [config.onComplete]
   * @param {number} [config.delay] Sekunden
   * @param {boolean} [config.yoyo] zurück federn
   * @param {number} [config.repeat] Wiederholungen
   */
  constructor(config) {
    this.id = ++_tweenId;
    this.from = config.from ?? 0;
    this.to = config.to ?? 1;
    this.duration = Math.max(0.0001, config.duration ?? 0.3);
    this.ease = config.ease || Easing.outCubic;
    this.onUpdate = config.onUpdate || null;
    this.onComplete = config.onComplete || null;
    this.delay = config.delay || 0;
    this.yoyo = !!config.yoyo;
    this.repeat = config.repeat || 0;
    this.elapsed = 0;
    this.playing = false;
    this.finished = false;
    this.reversed = false;
    this.value = this.from;
  }

  play() {
    this.playing = true;
    ANIM.add(this);
    return this;
  }

  stop() {
    this.playing = false;
    ANIM.remove(this);
    return this;
  }

  /** Springt ans Ende (z. B. beim Überspringen von Animationen). */
  finish() {
    this._apply(1);
    this._done();
  }

  update(dt) {
    if (!this.playing) return;
    if (this.delay > 0) {
      this.delay -= dt;
      return;
    }
    this.elapsed += dt;
    const raw = Math.min(1, this.elapsed / this.duration);
    const t = this.reversed ? 1 - raw : raw;
    this._apply(t);
    if (raw >= 1) this._done();
  }

  _apply(t) {
    const eased = this.ease(t, t);
    this.value = this.from + (this.to - this.from) * eased;
    if (this.onUpdate) this.onUpdate(this.value, t);
  }

  _done() {
    if (this.repeat > 0) {
      const from = this.from;
      const to = this.to;
      // Rückweg als eigener Durchlauf
      this.repeat--;
      this.elapsed = 0;
      if (this.yoyo) {
        this.from = to;
        this.to = from;
      }
      return;
    }
    if (this.yoyo && !this.reversed) {
      this.reversed = true;
      this.elapsed = 0;
      this.yoyo = false;
      return;
    }
    this.playing = false;
    this.finished = true;
    ANIM.remove(this);
    if (this.onComplete) this.onComplete();
  }
}

/* =========================================================
   Federung (für Kamera, Lebensbalken, Zahlen)
   ========================================================= */

export class Spring {
  constructor({ stiffness = 170, damping = 26, mass = 1, value = 0 } = {}) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.mass = mass;
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }

  setTarget(v) {
    this.target = v;
    return this;
  }

  snap(v) {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }

  update(dt) {
    const force = (this.target - this.value) * this.stiffness;
    const damping = -this.velocity * this.damping;
    const accel = (force + damping) / this.mass;
    this.velocity += accel * dt;
    this.value += this.velocity * dt;
    return this.value;
  }

  get settled() {
    return Math.abs(this.velocity) < 0.001 && Math.abs(this.target - this.value) < 0.001;
  }
}

/* =========================================================
   Zeitachse
   ========================================================= */

export class Timeline {
  constructor({ loop = false } = {}) {
    this.tracks = [];
    this.time = 0;
    this.loop = loop;
    this.duration = 0;
    this.playing = false;
  }

  /** Fügt einen Schritt hinzu: { at, duration, onUpdate, onStart, onEnd, ease } */
  add(step) {
    this.tracks.push({ ...step, started: false, ended: false });
    this.duration = Math.max(this.duration, (step.at || 0) + (step.duration || 0));
    return this;
  }

  /** Wartet `seconds` und ruft `fn` auf. */
  call(at, fn) {
    return this.add({ at, duration: 0, onStart: fn, instant: true });
  }

  play() {
    this.playing = true;
    this.time = 0;
    for (const t of this.tracks) { t.started = false; t.ended = false; }
    ANIM.addTimeline(this);
    return this;
  }

  stop() {
    this.playing = false;
    ANIM.removeTimeline(this);
    return this;
  }

  update(dt) {
    if (!this.playing) return;
    this.time += dt;
    for (const track of this.tracks) {
      const at = track.at || 0;
      if (!track.started && this.time >= at) {
        track.started = true;
        track.onStart?.();
        if (track.instant) { track.ended = true; continue; }
      }
      if (track.started && !track.ended) {
        const span = track.duration || 0.0001;
        const raw = Math.min(1, (this.time - at) / span);
        const ease = track.ease || Easing.linear;
        track.onUpdate?.(ease(raw), raw);
        if (raw >= 1) {
          track.ended = true;
          track.onEnd?.();
        }
      }
    }
    if (this.time >= this.duration) {
      if (this.loop) {
        this.time = 0;
        for (const t of this.tracks) { t.started = false; t.ended = false; }
      } else {
        this.playing = false;
        ANIM.removeTimeline(this);
      }
    }
  }
}

/* =========================================================
   Sammelstelle
   ========================================================= */

class AnimationHub {
  constructor() {
    this.tweens = new Set();
    this.timelines = new Set();
  }

  add(tween) { this.tweens.add(tween); }
  remove(tween) { this.tweens.delete(tween); }
  addTimeline(tl) { this.timelines.add(tl); }
  removeTimeline(tl) { this.timelines.delete(tl); }

  update(dt) {
    for (const tween of [...this.tweens]) tween.update(dt);
    for (const tl of [...this.timelines]) tl.update(dt);
  }

  /** Erzeugt und startet einen Tween in einem Aufruf. */
  to(config) {
    return new Tween(config).play();
  }

  clear() {
    this.tweens.clear();
    this.timelines.clear();
  }

  get count() {
    return this.tweens.size + this.timelines.size;
  }
}

export const ANIM = new AnimationHub();

/* =========================================================
   Hilfsfunktionen für Figuren
   ========================================================= */

/**
 * Einfaches Knochen-Wackeln („Squash & Stretch") für Aufprall und Sprung.
 * Wird direkt auf eine THREE.Object3D-Gruppe angewendet — ohne Abhängigkeit
 * zu three, weil nur `scale` gesetzt wird.
 */
export function squashStretch(object, strength = 0.18, duration = 0.22) {
  if (!object) return null;
  const base = object.scale.clone ? object.scale.clone() : { x: 1, y: 1, z: 1 };
  return ANIM.to({
    from: 0,
    to: 1,
    duration,
    ease: Easing.outElastic,
    onUpdate: (t) => {
      const s = 1 + Math.sin(t * Math.PI) * strength;
      const inv = 1 / s;
      if (object.scale) {
        object.scale.set(base.x * inv, base.y * s, base.z * inv);
      }
    },
    onComplete: () => {
      if (object.scale && base.set) object.scale.copy(base);
    }
  });
}

/** Lässt eine Figur kurz zusammenzucken (Treffer). */
export function recoil(object, direction = { x: 0, z: 1 }, strength = 0.25, duration = 0.18) {
  if (!object) return null;
  const start = object.position.clone ? object.position.clone() : { ...object.position };
  return ANIM.to({
    from: 0,
    to: 1,
    duration,
    ease: Easing.outQuad,
    onUpdate: (t) => {
      const push = Math.sin(t * Math.PI) * strength;
      if (object.position.set) {
        object.position.set(
          start.x + direction.x * push,
          start.y,
          start.z + direction.z * push
        );
      }
    },
    onComplete: () => {
      if (object.position.copy) object.position.copy(start);
    }
  });
}

/**
 * Zählt eine Zahl in der Oberfläche hoch (Gold, Erfahrung).
 * Gibt eine Funktion zurück, mit der man den Tween abbrechen kann.
 */
export function countUp(from, to, duration, onUpdate, ease = Easing.outCubic) {
  return ANIM.to({
    from,
    to,
    duration,
    ease,
    onUpdate
  });
}

/**
 * Blinkt ein Element (DOM) — für Fehlermeldungen und Hervorhebungen.
 * Nutzt keine Animation-API, damit es auch in älteren Browsern läuft.
 */
export function pulseElement(element, { scale = 1.06, duration = 0.3, className = 'pulse' } = {}) {
  if (!element) return;
  element.classList.remove(className);
  // Reflow erzwingen, damit die Animation neu startet
  void element.offsetWidth;
  element.classList.add(className);
  setTimeout(() => element.classList.remove(className), duration * 1000 + 40);
  if (scale !== 1) {
    const prev = element.style.transform;
    element.style.transform = `scale(${scale})`;
    setTimeout(() => { element.style.transform = prev; }, duration * 1000 * 0.5);
  }
}
