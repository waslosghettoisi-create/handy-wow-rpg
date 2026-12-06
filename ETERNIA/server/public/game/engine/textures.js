/**
 * ETERNIA · game/engine/textures.js
 *
 * Alle Texturen werden zur Laufzeit auf einem Canvas gezeichnet — keine
 * Bilddateien nötig. Das hält das Repository asset-frei und die Ladezeiten
 * kurz (wichtig für Handys im Mobilfunknetz).
 *
 * Prinzip: Jede Textur ist deterministisch (Seed) und kachelbar, damit
 * große Flächen ohne sichtbare Nähte gefüllt werden können.
 */
import * as THREE from '../vendor/three.js';
import { makeRng, TAU, noise2d, fbm2d } from './math.js';

const cache = new Map();

function canvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function finish(c, { repeat = 1, aniso = 4, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = aniso;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Zwischenspeicher: gleiche Textur nicht doppelt erzeugen (GPU-Speicher). */
function memo(key, factory) {
  if (cache.has(key)) return cache.get(key);
  const value = factory();
  cache.set(key, value);
  return value;
}

/* =========================================================
   GELÄNDE
   ========================================================= */

/** Wiesenboden mit Grasbüscheln und Erdflecken. */
export function grassTexture(seed = 7, size = 256) {
  return memo('grass' + seed + size, () => {
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    g.fillStyle = '#3a4a2a';
    g.fillRect(0, 0, size, size);
    // Flecken
    for (let i = 0; i < 1400; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 2 + rng() * 9;
      const v = rng();
      if (v < 0.5) g.fillStyle = `rgba(${44 + rng() * 30 | 0},${58 + rng() * 36 | 0},${30 + rng() * 22 | 0},0.55)`;
      else if (v < 0.8) g.fillStyle = `rgba(${70 + rng() * 26 | 0},${60 + rng() * 24 | 0},${34 + rng() * 18 | 0},0.35)`;
      else g.fillStyle = `rgba(${96 + rng() * 40 | 0},${118 + rng() * 44 | 0},${72 + rng() * 30 | 0},0.22)`;
      g.beginPath();
      g.ellipse(x, y, r, r * (0.5 + rng() * 0.7), rng() * TAU, 0, TAU);
      g.fill();
    }
    // Halme
    for (let i = 0; i < 900; i++) {
      const x = rng() * size;
      const y = rng() * size;
      g.strokeStyle = `rgba(${80 + rng() * 50 | 0},${110 + rng() * 50 | 0},${52 + rng() * 30 | 0},0.4)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rng() - 0.5) * 3, y - 2 - rng() * 5);
      g.stroke();
    }
    return finish(c, { repeat: 1, aniso: 8 });
  });
}

/** Erdweg (Kies, Spurrillen). */
export function dirtTexture(seed = 11) {
  return memo('dirt' + seed, () => {
    const size = 256;
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    g.fillStyle = '#4a3f2e';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 0.8 + rng() * 3.2;
      const t = rng();
      g.fillStyle = t < 0.5
        ? `rgba(${70 + rng() * 30 | 0},${58 + rng() * 24 | 0},${42 + rng() * 20 | 0},0.6)`
        : `rgba(${36 + rng() * 18 | 0},${30 + rng() * 14 | 0},${22 + rng() * 12 | 0},0.5)`;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    return finish(c, { repeat: 1, aniso: 8 });
  });
}

/** Pflasterstein für Städte (unregelmäßige Fugen). */
export function cobbleTexture(seed = 21) {
  return memo('cobble' + seed, () => {
    const size = 256;
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    g.fillStyle = '#2b2b30';
    g.fillRect(0, 0, size, size);
    const cells = 8;
    const step = size / cells;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const px = x * step + (rng() - 0.5) * 3;
        const py = y * step + (rng() - 0.5) * 3;
        const w = step - 3 - rng() * 2;
        const h = step - 3 - rng() * 2;
        const shade = 78 + rng() * 40;
        g.fillStyle = `rgb(${shade | 0},${(shade - 2) | 0},${(shade + 6) | 0})`;
        g.beginPath();
        g.roundRect(px + 1.5, py + 1.5, w, h, 3 + rng() * 2);
        g.fill();
        // Kante
        g.strokeStyle = 'rgba(20,20,26,.55)';
        g.lineWidth = 1.4;
        g.stroke();
        // Sprenkel
        for (let s = 0; s < 6; s++) {
          g.fillStyle = `rgba(${shade + 30 | 0},${shade + 28 | 0},${shade + 34 | 0},0.18)`;
          g.beginPath();
          g.arc(px + 4 + rng() * (w - 8), py + 4 + rng() * (h - 8), 1 + rng() * 2, 0, TAU);
          g.fill();
        }
      }
    }
    return finish(c, { repeat: 1, aniso: 8 });
  });
}

/** Holz (Bretter, Dachschindeln, Stege). */
export function woodTexture(seed = 31, tint = '#6b4a2b') {
  return memo('wood' + seed + tint, () => {
    const size = 256;
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    g.fillStyle = tint;
    g.fillRect(0, 0, size, size);
    const planks = 6;
    const ph = size / planks;
    for (let p = 0; p < planks; p++) {
      const base = 0.82 + rng() * 0.3;
      g.fillStyle = shade(tint, base);
      g.fillRect(0, p * ph, size, ph - 2);
      // Maserung
      for (let i = 0; i < 60; i++) {
        const y = p * ph + rng() * ph;
        g.strokeStyle = `rgba(${30 + rng() * 26 | 0},${20 + rng() * 18 | 0},${10 + rng() * 12 | 0},0.22)`;
        g.lineWidth = 0.7 + rng();
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(size * 0.3, y + (rng() - 0.5) * 6, size * 0.6, y + (rng() - 0.5) * 6, size, y + (rng() - 0.5) * 3);
        g.stroke();
      }
      // Fuge
      g.fillStyle = 'rgba(18,12,6,.7)';
      g.fillRect(0, p * ph + ph - 2, size, 2);
      // Nagel
      g.fillStyle = 'rgba(40,40,44,.9)';
      g.beginPath();
      g.arc(8 + rng() * 6, p * ph + ph * 0.5, 1.6, 0, TAU);
      g.fill();
    }
    return finish(c, { repeat: 1 });
  });
}

/** Steinmauer / Burgmauer (Felsquader). */
export function stoneWallTexture(seed = 41, tint = '#5a5c66') {
  return memo('stone' + seed + tint, () => {
    const size = 256;
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    g.fillStyle = '#2a2b31';
    g.fillRect(0, 0, size, size);
    const rows = 6;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * 18;
      let x = -offset;
      while (x < size) {
        const w = 26 + rng() * 30;
        const h = rh - 3;
        const shade = 0.75 + rng() * 0.5;
        g.fillStyle = shade_(tint, shade);
        g.beginPath();
        g.roundRect(x + 2, r * rh + 2, w - 3, h, 2);
        g.fill();
        // Flecken und Risse
        for (let i = 0; i < 10; i++) {
          g.fillStyle = `rgba(${20 + rng() * 30 | 0},${22 + rng() * 30 | 0},${26 + rng() * 30 | 0},0.2)`;
          g.beginPath();
          g.arc(x + 4 + rng() * (w - 8), r * rh + 4 + rng() * (h - 6), 1 + rng() * 2.4, 0, TAU);
          g.fill();
        }
        if (rng() < 0.25) {
          g.strokeStyle = 'rgba(16,16,20,.5)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(x + w * 0.4, r * rh + 3);
          g.lineTo(x + w * 0.55, r * rh + h - 2);
          g.stroke();
        }
        x += w;
      }
    }
    return finish(c, { repeat: 1, aniso: 8 });
  });
}

/** Schnee / Asche (für Norden und verbrannte Zone). */
export function powderTexture(seed = 51, color = '#dfe6f2') {
  return memo('powder' + seed + color, () => {
    const size = 256;
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    g.fillStyle = color;
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 5000; i++) {
      const v = 0.85 + rng() * 0.25;
      g.fillStyle = shade(color, v);
      g.beginPath();
      g.arc(rng() * size, rng() * size, 0.6 + rng() * 2.6, 0, TAU);
      g.fill();
    }
    return finish(c, { repeat: 1 });
  });
}

/** Wasser mit Wellen (Normalenoptik über Farbe angenähert). */
export function waterTexture(seed = 61) {
  return memo('water' + seed, () => {
    const size = 256;
    const c = canvas(size);
    const g = c.getContext('2d');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = fbm2d(x / 26, y / 26, { octaves: 3, seed });
        const v = 0.55 + n * 0.45;
        g.fillStyle = `rgb(${(28 * v) | 0},${(74 * v) | 0},${(112 * v) | 0})`;
        g.fillRect(x, y, 1, 1);
      }
    }
    // Schaumkämme
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = 'rgba(210,235,255,.18)';
      g.lineWidth = 1 + Math.random() * 1.5;
      g.beginPath();
      const y = Math.random() * size;
      g.moveTo(0, y);
      g.bezierCurveTo(size * 0.3, y + 6, size * 0.7, y - 6, size, y);
      g.stroke();
    }
    return finish(c, { repeat: 1 });
  });
}

/* =========================================================
   HIMMEL
   ========================================================= */

/** Verlaufstextur für Himmelskuppel (Tag/Dämmerung/Nacht). */
export function skyTexture(colors) {
  const key = 'sky' + JSON.stringify(colors);
  return memo(key, () => {
    const size = 512;
    const c = canvas(size);
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, size);
    colors.forEach((col, i) => grd.addColorStop(i / (colors.length - 1), col));
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    // Sterne für dunkle Verläufe
    const rng = makeRng(99);
    for (let i = 0; i < 400; i++) {
      const a = 0.15 + rng() * 0.5;
      g.fillStyle = `rgba(255,255,255,${a})`;
      g.beginPath();
      g.arc(rng() * size, rng() * size * 0.55, rng() * 1.4, 0, TAU);
      g.fill();
    }
    const tex = finish(c, { repeat: 1 });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

/* =========================================================
   FIGUREN / GEGENSTÄNDE
   ========================================================= */

/** Einfache Kleidungs-/Stofftextur mit Webmuster. */
export function clothTexture(seed = 71, tint = '#8a5a3c') {
  return memo('cloth' + seed + tint, () => {
    const size = 128;
    const c = canvas(size);
    const g = c.getContext('2d');
    g.fillStyle = tint;
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < size; i += 3) {
      g.fillStyle = 'rgba(0,0,0,.10)';
      g.fillRect(i, 0, 1, size);
      g.fillStyle = 'rgba(255,255,255,.06)';
      g.fillRect(0, i, size, 1);
    }
    const rng = makeRng(seed);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(0,0,0,${0.04 + rng() * 0.08})`;
      g.beginPath();
      g.arc(rng() * size, rng() * size, 1 + rng() * 2, 0, TAU);
      g.fill();
    }
    return finish(c, { repeat: 1 });
  });
}

/** Metall (Klingen, Rüstung, Beschläge). */
export function metalTexture(seed = 81, tint = '#9aa3b2') {
  return memo('metal' + seed + tint, () => {
    const size = 128;
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    g.fillStyle = tint;
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      const v = 0.7 + rng() * 0.6;
      g.fillStyle = shade(tint, v);
      g.fillRect(rng() * size, rng() * size, 1 + rng() * 2, 1);
    }
    // Kratzer
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.05 + rng() * 0.12})`;
      g.lineWidth = 0.8;
      g.beginPath();
      const x = rng() * size, y = rng() * size;
      g.moveTo(x, y);
      g.lineTo(x + (rng() - 0.5) * 40, y + (rng() - 0.5) * 10);
      g.stroke();
    }
    return finish(c, { repeat: 1 });
  });
}

/* =========================================================
   PARTIKEL / DEKALE
   ========================================================= */

/** Weicher Kreis (Glut, Rauch, Lichtschein, Auswahlring). */
export function softCircleTexture(innerAlpha = 1, hardness = 0.35) {
  const key = `soft${innerAlpha}${hardness}`;
  return memo(key, () => {
    const size = 128;
    const c = canvas(size);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grd.addColorStop(0, `rgba(255,255,255,${innerAlpha})`);
    grd.addColorStop(hardness, `rgba(255,255,255,${innerAlpha * 0.55})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

/** Ring für Zielauswahl und Bodenmarkierungen (AOE). */
export function ringTexture(color = 'rgba(255,90,60,0.9)') {
  return memo('ring' + color, () => {
    const size = 128;
    const c = canvas(size);
    const g = c.getContext('2d');
    g.clearRect(0, 0, size, size);
    g.strokeStyle = color;
    g.lineWidth = 7;
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2 - 8, 0, TAU);
    g.stroke();
    g.globalAlpha = 0.35;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2 - 16, 0, TAU);
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

/** Rauchwolke (weiche, unregelmäßige Kugel). */
export function smokeTexture(seed = 91) {
  return memo('smoke' + seed, () => {
    const size = 128;
    const c = canvas(size);
    const g = c.getContext('2d');
    const rng = makeRng(seed);
    for (let i = 0; i < 40; i++) {
      const x = size / 2 + (rng() - 0.5) * size * 0.55;
      const y = size / 2 + (rng() - 0.5) * size * 0.55;
      const r = size * (0.12 + rng() * 0.22);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.16)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

/** Blitz-/Funken-Textur (Kritzeln, Blitze). */
export function sparkTexture() {
  return memo('spark', () => {
    const size = 64;
    const c = canvas(size);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.4, 'rgba(255,230,160,0.8)');
    grd.addColorStop(1, 'rgba(255,150,60,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

/* =========================================================
   HILFEN
   ========================================================= */

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

function shade(hex, factor) {
  const { r, g, b } = hexToRgb(hex);
  const f = Math.max(0, factor);
  return `rgb(${Math.min(255, r * f) | 0},${Math.min(255, g * f) | 0},${Math.min(255, b * f) | 0})`;
}

const shade_ = shade;

/** Setzt den Zwischenspeicher zurück (nur für Tests / Szenenwechsel). */
export function clearTextureCache() {
  for (const tex of cache.values()) if (tex && tex.dispose) tex.dispose();
  cache.clear();
}
