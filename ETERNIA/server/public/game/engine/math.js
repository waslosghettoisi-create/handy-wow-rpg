/**
 * ETERNIA · game/engine/math.js
 *
 * Kleine, dependency-freie Mathe- und Zufallsbibliothek für den 3D-Client.
 * Bewusst ohne three.js-Import, damit dieses Modul auch in Node-Tests läuft
 * (die Weltgenerierung wird dort deterministisch geprüft).
 */

/* =========================================================
   ZUFALL MIT SEED
   ========================================================= */

/**
 * Mulberry32 — schneller, reproduzierbarer PRNG.
 * Gleicher Seed ⇒ gleiche Welt auf jedem Gerät. Wichtig, weil die
 * Weltgenerierung auf dem Client läuft, aber Server und Client dieselben
 * Koordinaten für Sammelknoten, NPCs und Dungeons annehmen müssen.
 */
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** String → 32-Bit-Seed (FNV-1a). */
export function hashString(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Bequemer Seeded-Generator aus Text. */
export function rngFromText(text) {
  return makeRng(hashString(String(text)));
}

/* =========================================================
   GRUNDFUNKTIONEN
   ========================================================= */

export const TAU = Math.PI * 2;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v) => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
export const sign = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);

/** Frame-unabhängiges Annähern (exponentielles Glätten). */
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/** Winkel auf −π…π normalisieren. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

/** Kürzeste Drehung von a nach b. */
export function angleDelta(a, b) {
  return wrapAngle(b - a);
}

/** Dreht einen Winkel mit fester Geschwindigkeit Richtung Ziel. */
export function turnTowards(current, target, maxStep) {
  const d = angleDelta(current, target);
  if (Math.abs(d) <= maxStep) return target;
  return wrapAngle(current + Math.sign(d) * maxStep);
}

export const dist2 = (ax, az, bx, bz) => {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
};
export const dist = (ax, az, bx, bz) => Math.sqrt(dist2(ax, az, bx, bz));

/** Richtungsvektor (2D) von A nach B, normalisiert; bei Distanz 0 → (0,0). */
export function dirTo(ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return { x: 0, z: 0, len: 0 };
  return { x: dx / len, z: dz / len, len };
}

/* =========================================================
   RAUSCHEN (Wert-Rauschen mit Glättung)
   ========================================================= */

function hash2d(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 2147483647) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Wert-Rauschen in 2D, glatt interpoliert, Ergebnis 0…1. */
export function noise2d(x, z, seed = 0) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = smoothstep(fx);
  const uz = smoothstep(fz);
  const a = hash2d(ix, iz, seed);
  const b = hash2d(ix + 1, iz, seed);
  const c = hash2d(ix, iz + 1, seed);
  const d = hash2d(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

/** Fraktales Rauschen (mehrere Oktaven) — für Gelände und Biomgrenzen. */
export function fbm2d(x, z, { octaves = 4, seed = 0, lacunarity = 2, gain = 0.5 } = {}) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let fx = x;
  let fz = z;
  for (let o = 0; o < octaves; o++) {
    sum += noise2d(fx, fz, seed + o * 977) * amp;
    norm += amp;
    amp *= gain;
    fx *= lacunarity;
    fz *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/* =========================================================
   GEOMETRIE-HILFEN (rein rechnerisch, ohne three.js)
   ========================================================= */

/** Ist Punkt (px,pz) im Kreis (cx,cz,r)? */
export function inCircle(px, pz, cx, cz, r) {
  return dist2(px, pz, cx, cz) <= r * r;
}

/** Ist Punkt im Rechteck (achsenparallel)? */
export function inRect(px, pz, x, z, w, h) {
  return px >= x && px <= x + w && pz >= z && pz <= z + h;
}

/** Nächster Punkt auf einem Segment (für Wege und Flussläufe). */
export function closestOnSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-9) return { x: ax, z: az, t: 0 };
  const t = clamp01(((px - ax) * abx + (pz - az) * abz) / lenSq);
  return { x: ax + abx * t, z: az + abz * t, t };
}

/** Abstand eines Punktes zu einer Polylinie (Wege, Flüsse, Mauern). */
export function distToPolyline(px, pz, points) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const c = closestOnSegment(px, pz, a.x, a.z, b.x, b.z);
    best = Math.min(best, dist(px, pz, c.x, c.z));
  }
  return best;
}

/** Streuung von Punkten in einem Kreis mit Mindestabstand (Poisson-artig, einfach). */
export function scatterPoints({ count, radius, seed = 1, minDist = 2, center = { x: 0, z: 0 }, innerRadius = 0, tries = 24 }) {
  const rng = makeRng(seed);
  const out = [];
  let guard = 0;
  while (out.length < count && guard < count * tries) {
    guard++;
    const a = rng() * TAU;
    const r = innerRadius + Math.sqrt(rng()) * (radius - innerRadius);
    const x = center.x + Math.cos(a) * r;
    const z = center.z + Math.sin(a) * r;
    let ok = true;
    for (const p of out) {
      if (dist2(x, z, p.x, p.z) < minDist * minDist) { ok = false; break; }
    }
    if (ok) out.push({ x, z });
  }
  return out;
}

/* =========================================================
   FARBEN
   ========================================================= */

export function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

export function rgbToHex({ r, g, b }) {
  const c = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

export function mixHex(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex({
    r: lerp(ca.r, cb.r, t),
    g: lerp(ca.g, cb.g, t),
    b: lerp(ca.b, cb.b, t)
  });
}

/** Helligkeit 0…1 (für Textkontrast auf Raritätsfarben). */
export function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/* =========================================================
   ZEIT / FORMATIERUNG (deutsch)
   ========================================================= */

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60);
  if (m < 60) return m + ' min ' + (s % 60) + ' s';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' h ' + (m % 60) + ' min';
  const d = Math.floor(h / 24);
  return d + ' T ' + (h % 24) + ' h';
}

export function formatNumber(n) {
  const v = Math.round(Number(n) || 0);
  return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatPercent(fraction, digits = 0) {
  return (Number(fraction) * 100).toFixed(digits) + ' %';
}
