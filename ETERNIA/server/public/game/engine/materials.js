/**
 * ETERNIA · game/engine/materials.js
 *
 * Zentrale Materialbibliothek. Ein Material pro Oberflächentyp statt
 * hunderter Einzelmaterialien — das hält die Draw-Calls auf Handys niedrig.
 *
 * Jedes Material hat `userData.baseColor`, damit Effekte (Trefferblitz,
 * Auswahl, Tag/Nacht-Tönung) es wieder zurücksetzen können.
 */
import * as THREE from '../vendor/three.js';
import {
  grassTexture, dirtTexture, cobbleTexture, woodTexture, stoneWallTexture,
  powderTexture, waterTexture, clothTexture, metalTexture
} from './textures.js';

const registry = new Map();

function register(key, material) {
  material.userData = material.userData || {};
  registry.set(key, material);
  return material;
}

/** Standard-Material aus Kacheltextur. */
function tiled(key, map, { repeat = 1, roughness = 0.95, metalness = 0, color = 0xffffff, transparent = false, opacity = 1, side = THREE.FrontSide } = {}) {
  const tex = map.clone();
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  const mat = new THREE.MeshStandardMaterial({
    map: tex, roughness, metalness, color, transparent, opacity, side
  });
  mat.userData.baseColor = new THREE.Color(color);
  return register(key, mat);
}

/* =========================================================
   GELÄNDE-MATERIALIEN
   ========================================================= */

export function terrainMaterials() {
  if (registry.has('terrain:grass')) return cacheOf();
  tiled('terrain:grass', grassTexture(7), { repeat: 26, roughness: 1 });
  tiled('terrain:dirt', dirtTexture(11), { repeat: 6, roughness: 1 });
  tiled('terrain:cobble', cobbleTexture(21), { repeat: 10, roughness: 0.9 });
  tiled('terrain:stone', stoneWallTexture(41), { repeat: 1, roughness: 0.95 });
  tiled('terrain:wood', woodTexture(31), { repeat: 1, roughness: 0.9 });
  tiled('terrain:snow', powderTexture(51, '#e6ecf5'), { repeat: 18, roughness: 0.85 });
  tiled('terrain:ash', powderTexture(53, '#4a4340'), { repeat: 16, roughness: 1 });
  tiled('terrain:sand', powderTexture(55, '#c9b48a'), { repeat: 14, roughness: 1 });
  return cacheOf();
}

function cacheOf() {
  return {
    grass: registry.get('terrain:grass'),
    dirt: registry.get('terrain:dirt'),
    cobble: registry.get('terrain:cobble'),
    stone: registry.get('terrain:stone'),
    wood: registry.get('terrain:wood'),
    snow: registry.get('terrain:snow'),
    ash: registry.get('terrain:ash'),
    sand: registry.get('terrain:sand')
  };
}

/* =========================================================
   ARCHITEKTUR
   ========================================================= */

export function buildingMaterials() {
  if (registry.has('build:plaster')) return buildingCache();
  register('build:plaster', Object.assign(new THREE.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 0.95 }), { userData: { baseColor: new THREE.Color(0xd9cfb8) } }));
  register('build:plasterDark', Object.assign(new THREE.MeshStandardMaterial({ color: 0x9a8f7a, roughness: 0.95 }), { userData: { baseColor: new THREE.Color(0x9a8f7a) } }));
  register('build:stone', Object.assign(new THREE.MeshStandardMaterial({ map: stoneWallTexture(41).clone(), roughness: 0.95 }), { userData: { baseColor: new THREE.Color(0xffffff) } }));
  registry.get('build:stone').map.wrapS = registry.get('build:stone').map.wrapT = THREE.RepeatWrapping;
  registry.get('build:stone').map.repeat.set(1, 1);

  register('build:wood', Object.assign(new THREE.MeshStandardMaterial({ map: woodTexture(31, '#6b4a2b').clone(), roughness: 0.9 }), { userData: { baseColor: new THREE.Color(0xffffff) } }));
  registry.get('build:wood').map.wrapS = registry.get('build:wood').map.wrapT = THREE.RepeatWrapping;

  register('build:woodDark', Object.assign(new THREE.MeshStandardMaterial({ color: 0x4a3320, roughness: 0.95 }), { userData: { baseColor: new THREE.Color(0x4a3320) } }));
  register('build:roofRed', Object.assign(new THREE.MeshStandardMaterial({ color: 0x8e3b2c, roughness: 0.9 }), { userData: { baseColor: new THREE.Color(0x8e3b2c) } }));
  register('build:roofBlue', Object.assign(new THREE.MeshStandardMaterial({ color: 0x33506e, roughness: 0.9 }), { userData: { baseColor: new THREE.Color(0x33506e) } }));
  register('build:roofThatch', Object.assign(new THREE.MeshStandardMaterial({ color: 0x9a7c3c, roughness: 1 }), { userData: { baseColor: new THREE.Color(0x9a7c3c) } }));

  register('build:window', Object.assign(new THREE.MeshStandardMaterial({
    color: 0xffd489, emissive: 0xffab4a, emissiveIntensity: 1.4, roughness: 0.4
  }), { userData: { baseColor: new THREE.Color(0xffd489), emissive: 0xffab4a } }));

  register('build:windowDark', Object.assign(new THREE.MeshStandardMaterial({
    color: 0x1b2433, roughness: 0.3, metalness: 0.4
  }), { userData: { baseColor: new THREE.Color(0x1b2433) } }));

  register('build:door', Object.assign(new THREE.MeshStandardMaterial({ map: woodTexture(33, '#4d3320').clone(), roughness: 0.9 }), { userData: { baseColor: new THREE.Color(0xffffff) } }));
  register('build:metal', Object.assign(new THREE.MeshStandardMaterial({ map: metalTexture(81).clone(), metalness: 0.75, roughness: 0.35 }), { userData: { baseColor: new THREE.Color(0xffffff) } }));
  register('build:gold', Object.assign(new THREE.MeshStandardMaterial({ color: 0xd9b45b, metalness: 0.9, roughness: 0.25, emissive: 0x3a2a08, emissiveIntensity: 0.6 }), { userData: { baseColor: new THREE.Color(0xd9b45b) } }));
  register('build:banner', Object.assign(new THREE.MeshStandardMaterial({ map: clothTexture(71, '#7a2230').clone(), side: THREE.DoubleSide, roughness: 0.95 }), { userData: { baseColor: new THREE.Color(0xffffff) } }));
  register('build:bannerBlue', Object.assign(new THREE.MeshStandardMaterial({ map: clothTexture(73, '#23406e').clone(), side: THREE.DoubleSide, roughness: 0.95 }), { userData: { baseColor: new THREE.Color(0xffffff) } }));
  register('build:canvas', Object.assign(new THREE.MeshStandardMaterial({ map: clothTexture(75, '#b9a882').clone(), side: THREE.DoubleSide, roughness: 1 }), { userData: { baseColor: new THREE.Color(0xffffff) } }));
  return buildingCache();
}

function buildingCache() {
  return {
    plaster: registry.get('build:plaster'),
    plasterDark: registry.get('build:plasterDark'),
    stone: registry.get('build:stone'),
    wood: registry.get('build:wood'),
    woodDark: registry.get('build:woodDark'),
    roofRed: registry.get('build:roofRed'),
    roofBlue: registry.get('build:roofBlue'),
    roofThatch: registry.get('build:roofThatch'),
    window: registry.get('build:window'),
    windowDark: registry.get('build:windowDark'),
    door: registry.get('build:door'),
    metal: registry.get('build:metal'),
    gold: registry.get('build:gold'),
    banner: registry.get('build:banner'),
    bannerBlue: registry.get('build:bannerBlue'),
    canvas: registry.get('build:canvas')
  };
}

/* =========================================================
   NATUR
   ========================================================= */

export function natureMaterials() {
  if (registry.has('nat:bark')) return natureCache();
  register('nat:bark', Object.assign(new THREE.MeshStandardMaterial({ color: 0x3c2d1e, roughness: 1, flatShading: true }), { userData: { baseColor: new THREE.Color(0x3c2d1e) } }));
  register('nat:leaf', Object.assign(new THREE.MeshStandardMaterial({ color: 0x2f5a33, roughness: 0.95, flatShading: true }), { userData: { baseColor: new THREE.Color(0x2f5a33) } }));
  register('nat:leafDark', Object.assign(new THREE.MeshStandardMaterial({ color: 0x1f3d26, roughness: 0.95, flatShading: true }), { userData: { baseColor: new THREE.Color(0x1f3d26) } }));
  register('nat:leafAutumn', Object.assign(new THREE.MeshStandardMaterial({ color: 0x8a5a22, roughness: 0.95, flatShading: true }), { userData: { baseColor: new THREE.Color(0x8a5a22) } }));
  register('nat:pine', Object.assign(new THREE.MeshStandardMaterial({ color: 0x22452c, roughness: 0.95, flatShading: true }), { userData: { baseColor: new THREE.Color(0x22452c) } }));
  register('nat:rock', Object.assign(new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 1, flatShading: true }), { userData: { baseColor: new THREE.Color(0x55595f) } }));
  register('nat:rockMoss', Object.assign(new THREE.MeshStandardMaterial({ color: 0x4a5545, roughness: 1, flatShading: true }), { userData: { baseColor: new THREE.Color(0x4a5545) } }));
  register('nat:snow', Object.assign(new THREE.MeshStandardMaterial({ color: 0xe8eef8, roughness: 0.8, flatShading: true }), { userData: { baseColor: new THREE.Color(0xe8eef8) } }));
  register('nat:water', Object.assign(new THREE.MeshStandardMaterial({
    map: waterTexture(61), transparent: true, opacity: 0.82, roughness: 0.18, metalness: 0.35,
    color: 0x7fb6d8, side: THREE.DoubleSide
  }), { userData: { baseColor: new THREE.Color(0x7fb6d8) } }));
  register('nat:grassTuft', Object.assign(new THREE.MeshStandardMaterial({
    color: 0x5c7a3a, roughness: 1, side: THREE.DoubleSide, transparent: true, alphaTest: 0.4
  }), { userData: { baseColor: new THREE.Color(0x5c7a3a) } }));
  register('nat:flower', Object.assign(new THREE.MeshStandardMaterial({ color: 0xc8a2d8, roughness: 0.9 }), { userData: { baseColor: new THREE.Color(0xc8a2d8) } }));
  register('nat:mushroom', Object.assign(new THREE.MeshStandardMaterial({ color: 0xa8452e, roughness: 0.9, emissive: 0x1a0806 }), { userData: { baseColor: new THREE.Color(0xa8452e) } }));
  register('nat:stump', Object.assign(new THREE.MeshStandardMaterial({ color: 0x4a3a24, roughness: 1 }), { userData: { baseColor: new THREE.Color(0x4a3a24) } }));
  return natureCache();
}

function natureCache() {
  return {
    bark: registry.get('nat:bark'),
    leaf: registry.get('nat:leaf'),
    leafDark: registry.get('nat:leafDark'),
    leafAutumn: registry.get('nat:leafAutumn'),
    pine: registry.get('nat:pine'),
    rock: registry.get('nat:rock'),
    rockMoss: registry.get('nat:rockMoss'),
    snow: registry.get('nat:snow'),
    water: registry.get('nat:water'),
    grassTuft: registry.get('nat:grassTuft'),
    flower: registry.get('nat:flower'),
    mushroom: registry.get('nat:mushroom'),
    stump: registry.get('nat:stump')
  };
}

/* =========================================================
   FIGUREN
   ========================================================= */

/**
 * Figurenmaterialien je Rollenfarbe (Klasse, NPC-Beruf, Gegnertyp).
 * Wird pro Farbe erzeugt und zwischengespeichert.
 */
const figureCache = new Map();

export function figureMaterial(kind, color) {
  const key = kind + ':' + color;
  if (figureCache.has(key)) return figureCache.get(key);
  let mat;
  if (kind === 'cloth') {
    mat = new THREE.MeshStandardMaterial({ map: clothTexture(71, color).clone(), roughness: 0.95 });
  } else if (kind === 'metal') {
    mat = new THREE.MeshStandardMaterial({ color, metalness: 0.7, roughness: 0.35 });
  } else if (kind === 'skin') {
    mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  } else if (kind === 'glow') {
    mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8, roughness: 0.4 });
  } else {
    mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 });
  }
  mat.userData.baseColor = new THREE.Color(color);
  figureCache.set(key, mat);
  return mat;
}

/* =========================================================
   EFFEKTE
   ========================================================= */

export const effectShaders = {
  /** Additives Leuchten für Zauber, Glut, Auren. */
  additive: () => new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  }),
  /** Bodenmarkierung (AOE), die auf dem Terrain liegt. */
  decal: (color = 0xff5533) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.45, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  }),
  /** Weicher Partikel-Sprite. */
  sprite: (color) => new THREE.SpriteMaterial({
    color, transparent: true, opacity: 1,
    blending: THREE.AdditiveBlending, depthWrite: false
  })
};

/** Setzt ein Material kurz auf Weiß (Trefferfeedback), ohne Originalfarbe zu verlieren. */
export function flashMaterial(material, intensity = 1) {
  if (!material || !material.emissive) return;
  material.emissive.setRGB(intensity, intensity * 0.75, intensity * 0.55);
  material.emissiveIntensity = 1.4;
}

/** Stellt die Ausgangsfarbe eines Materials wieder her. */
export function resetMaterial(material) {
  if (!material) return;
  if (material.userData && material.userData.emissive) {
    material.emissive.copy(material.userData.emissive);
    material.emissiveIntensity = 1;
  } else if (material.emissive) {
    material.emissive.setRGB(0, 0, 0);
    material.emissiveIntensity = 1;
  }
}

/** Disposed alle registrierten Materialien (Szenenwechsel / Neustart). */
export function disposeAllMaterials() {
  for (const mat of registry.values()) {
    if (mat.map) mat.map.dispose();
    mat.dispose();
  }
  registry.clear();
  for (const mat of figureCache.values()) {
    if (mat.map) mat.map.dispose();
    mat.dispose();
  }
  figureCache.clear();
}

export function materialCount() {
  return registry.size + figureCache.size;
}
