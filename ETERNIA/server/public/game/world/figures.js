/**
 * ETERNIA · game/world/figures.js
 *
 * Baut Figuren aus einfachen Körperteilen (Boxen, Kugeln, Kegel, Zylinder).
 * Kein Rigging, kein Skelett — stattdessen werden Gelenke pro Frame über
 * Winkel bewegt. Das reicht für einen Stil, der an gemalte Holzfiguren
 * erinnert, und läuft auf Handys flüssig.
 *
 * Aufbau einer Figur:
 *   root (Group)
 *     ├─ body (Group)   – Rumpf, Kopf, Arme, Waffe
 *     ├─ legs (Group)   – Beine, Hufe, Spinnenbeine
 *     └─ extras         – Umhang, Krone, Aura, Namen
 *
 * Jede Figur bekommt `userData.anim` mit allen Teilen, die Animation bewegt.
 */
import * as THREE from '../vendor/three.js';
import { BODY_PLANS, MOBS, WEAPON_MODELS } from '../data/mobs.js';
import { figureMaterial, flashMaterial, resetMaterial } from '../engine/materials.js';
import { clamp, lerp, damp, TAU, makeRng } from '../engine/math.js';

/** Farbhilfen. */
function colorsFrom(def) {
  const c = def.colors || {};
  return {
    body: c.body ?? 0x8a7a62,
    accent: c.accent ?? 0x4a3a2a,
    eye: c.eye ?? 0xffaa44
  };
}

/* =========================================================
   Grundformen
   ========================================================= */

const geoCache = new Map();
function boxGeo(w, h, d) {
  const key = `b${w.toFixed(2)}_${h.toFixed(2)}_${d.toFixed(2)}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(key);
}
function sphereGeo(r, seg = 10) {
  const key = `s${r.toFixed(2)}_${seg}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)));
  return geoCache.get(key);
}
function cylGeo(rt, rb, h, seg = 8) {
  const key = `c${rt.toFixed(2)}_${rb.toFixed(2)}_${h.toFixed(2)}_${seg}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.CylinderGeometry(rt, rb, h, seg));
  return geoCache.get(key);
}
function coneGeo(r, h, seg = 8) {
  const key = `k${r.toFixed(2)}_${h.toFixed(2)}_${seg}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.ConeGeometry(r, h, seg));
  return geoCache.get(key);
}
function planeGeo(w, h) {
  const key = `p${w.toFixed(2)}_${h.toFixed(2)}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.PlaneGeometry(w, h));
  return geoCache.get(key);
}

function mesh(geo, material, { x = 0, y = 0, z = 0, cast = true } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = false;
  return m;
}

/* =========================================================
   Waffen
   ========================================================= */

function buildWeapon(modelId) {
  const def = WEAPON_MODELS[modelId];
  if (!def) return null;
  const g = new THREE.Group();
  const metal = figureMaterial('metal', def.metal || 0x9aa3b2);
  const wood = figureMaterial('skin', def.color || 0x4a3320);

  if (def.type === 'sword') {
    g.add(mesh(boxGeo(0.06, 0.06, 0.24), wood));
    const blade = mesh(boxGeo(0.045, 0.012, def.length), metal, { z: -def.length / 2 - 0.1 });
    blade.rotation.x = 0;
    g.add(blade);
    const guard = mesh(boxGeo(0.22, 0.03, 0.04), metal, { z: -0.12 });
    g.add(guard);
  } else if (def.type === 'dagger') {
    g.add(mesh(boxGeo(0.05, 0.05, 0.14), wood));
    g.add(mesh(coneGeo(0.03, def.length * 0.9, 4), metal, { z: -def.length * 0.5 }));
  } else if (def.type === 'axe') {
    g.add(mesh(cylGeo(0.035, 0.045, def.length), wood));
    const head = mesh(boxGeo(0.34, 0.4, 0.06), metal, { y: def.length * 0.42, z: 0.12 });
    g.add(head);
    if (def.ice) {
      const glow = mesh(sphereGeo(0.14, 6), figureMaterial('glow', 0xbfe8ff), { y: def.length * 0.42, z: 0.16 });
      g.add(glow);
    }
  } else if (def.type === 'staff' || def.type === 'scepter') {
    g.add(mesh(cylGeo(0.03, 0.04, def.length, 6), wood, { y: def.length * 0.2 }));
    if (def.gem) {
      const gem = mesh(sphereGeo(0.09, 8), figureMaterial(def.glow ? 'glow' : 'metal', def.gem), { y: def.length * 0.72 });
      g.add(gem);
      g.userData.gem = gem;
    }
  } else if (def.type === 'wand') {
    g.add(mesh(cylGeo(0.02, 0.03, def.length, 6), wood, { z: -def.length * 0.3 }));
    if (def.gem) g.add(mesh(sphereGeo(0.06, 6), figureMaterial('glow', def.gem), { z: -def.length * 0.62 }));
  } else if (def.type === 'torch') {
    g.add(mesh(cylGeo(0.03, 0.03, def.length, 6), wood));
    const flame = mesh(coneGeo(0.08, 0.22, 6), figureMaterial('glow', 0xffa030), { y: def.length * 0.5 + 0.1 });
    g.add(flame);
    g.userData.flame = flame;
  } else if (def.type === 'club') {
    g.add(mesh(cylGeo(0.05, 0.12, def.length, 6), wood));
  }
  g.userData.type = def.type;
  return g;
}

/* =========================================================
   Zweibeiner
   ========================================================= */

function buildBiped(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const legs = new THREE.Group();
  const c = colorsFrom(def);
  const H = plan.height;
  const skin = figureMaterial('skin', c.body);
  const cloth = figureMaterial('cloth', hexStr(c.body));
  const accent = figureMaterial('skin', c.accent);
  const torsoMat = def.robe ? cloth : (def.armor ? figureMaterial('metal', c.body) : skin);

  // Rumpf
  const torsoW = plan.torso * (def.robe ? 1.15 : 1);
  const torsoH = H * 0.42;
  const torso = mesh(boxGeo(torsoW, torsoH, torsoW * 0.72), torsoMat, { y: H * 0.62 });
  body.add(torso);

  // Robe (Kegelstumpf über den Beinen)
  if (def.robe) {
    const robe = mesh(cylGeo(torsoW * 0.5, torsoW * 1.05, H * 0.62, 8), cloth, { y: H * 0.36 });
    body.add(robe);
  }

  // Kopf
  const headY = H * 0.62 + torsoH * 0.5 + plan.head * 0.75;
  const head = mesh(sphereGeo(plan.head, 10), skin, { y: headY });
  head.scale.set(1, 1.08, 0.94);
  body.add(head);

  // Augen (leuchtend, damit man Feindschaft auf Distanz erkennt)
  const eyeMat = figureMaterial('glow', c.eye);
  const eyeR = plan.head * 0.16;
  for (const sx of [-1, 1]) {
    const eye = mesh(sphereGeo(eyeR, 6), eyeMat, { x: sx * plan.head * 0.36, y: headY + plan.head * 0.12, z: plan.head * 0.86 });
    body.add(eye);
  }

  // Helm
  if (def.helm) {
    const helm = mesh(cylGeo(plan.head * 1.15, plan.head * 1.2, plan.head * 0.7, 8), figureMaterial('metal', c.accent), { y: headY + plan.head * 0.45 });
    body.add(helm);
    const nose = mesh(boxGeo(0.05, plan.head * 0.5, 0.05), figureMaterial('metal', c.accent), { y: headY + plan.head * 0.3, z: plan.head * 0.95 });
    body.add(nose);
  }

  // Krone für Bosse
  if (def.crown) {
    const crown = new THREE.Group();
    const goldMat = figureMaterial('metal', 0xe0b850);
    const ring = mesh(cylGeo(plan.head * 0.85, plan.head * 0.9, plan.head * 0.36, 8), goldMat, { y: headY + plan.head * 0.85 });
    crown.add(ring);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const spike = mesh(coneGeo(plan.head * 0.14, plan.head * 0.62, 4), goldMat, {
        x: Math.cos(a) * plan.head * 0.8, y: headY + plan.head * 1.15, z: Math.sin(a) * plan.head * 0.8
      });
      crown.add(spike);
    }
    body.add(crown);
    body.userData.crown = crown;
  }

  // Arme
  const armLen = H * 0.34;
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (torsoW * 0.5 + plan.torso * 0.12), H * 0.78, 0);
    const upper = mesh(boxGeo(plan.torso * 0.24, armLen, plan.torso * 0.24), def.robe ? cloth : skin, { y: -armLen * 0.5 });
    shoulder.add(upper);
    body.add(shoulder);
    arms.push({ group: shoulder, side, upper });
  }

  // Waffe in die rechte Hand
  let weapon = null;
  if (def.weapon) {
    weapon = buildWeapon(def.weapon);
    if (weapon) {
      weapon.position.set(0, -armLen - 0.05, 0);
      weapon.rotation.x = Math.PI * 0.1;
      arms[1].group.add(weapon);
    }
  }

  // Beine
  const legLen = H * 0.42;
  const legsArr = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * plan.stance * 0.5, H * 0.42, 0);
    const limb = mesh(boxGeo(plan.torso * 0.26, legLen, plan.torso * 0.26), def.robe ? accent : skin, { y: -legLen * 0.5 });
    hip.add(limb);
    legs.add(hip);
    legsArr.push({ group: hip, side, limb });
  }

  // Umhang
  let cape = null;
  if (def.cape) {
    const capeMat = figureMaterial('cloth', hexStr(c.accent));
    cape = mesh(planeGeo(torsoW * 1.6, H * 0.55), capeMat, { y: H * 0.58, z: torsoW * 0.42 });
    cape.rotation.x = 0.12;
    body.add(cape);
  }

  root.add(body);
  root.add(legs);

  root.userData.anim = {
    kind: 'biped', body, legs, arms, legParts: legsArr, head, headY, weapon, cape,
    height: H, phase: Math.random() * TAU, moveSpeed: 0
  };
  return root;
}

/* =========================================================
   Vierbeiner
   ========================================================= */

function buildQuadruped(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const legs = new THREE.Group();
  const c = colorsFrom(def);
  const H = plan.height;
  const skin = figureMaterial('skin', c.body);
  const accent = figureMaterial('skin', c.accent);

  // Rumpf liegend (längs der Z-Achse)
  const torsoH = plan.torso;
  const torso = mesh(boxGeo(torsoH, torsoH * 0.9, torsoH * 2.1), skin, { y: H * 0.62 });
  body.add(torso);

  // Hals + Kopf vorn
  const neck = mesh(cylGeo(torsoH * 0.26, torsoH * 0.32, torsoH * 0.7, 6), skin, { y: H * 0.72, z: -torsoH * 0.95 });
  neck.rotation.x = 0.5;
  body.add(neck);

  const headY = H * 0.62 + torsoH * 0.42;
  const head = mesh(boxGeo(plan.head, plan.head * 0.85, plan.head * 1.35), skin, { y: headY, z: -torsoH * 1.35 });
  body.add(head);

  // Schnauze
  const snout = mesh(boxGeo(plan.head * 0.55, plan.head * 0.42, plan.head * 0.7), accent, { y: headY - plan.head * 0.14, z: -torsoH * 1.35 - plan.head * 0.9 });
  body.add(snout);

  // Ohren
  for (const sx of [-1, 1]) {
    const ear = mesh(coneGeo(plan.head * 0.18, plan.head * 0.55, 4), accent, {
      x: sx * plan.head * 0.32, y: headY + plan.head * 0.55, z: -torsoH * 1.3
    });
    body.add(ear);
  }

  // Schwanz
  const tail = mesh(cylGeo(0.03, plan.head * 0.14, torsoH * 1.1, 5), accent, { y: H * 0.66, z: torsoH * 1.15 });
  tail.rotation.x = -0.6;
  body.add(tail);

  // Augen
  const eyeMat = figureMaterial('glow', c.eye);
  for (const sx of [-1, 1]) {
    body.add(mesh(sphereGeo(plan.head * 0.12, 6), eyeMat, {
      x: sx * plan.head * 0.34, y: headY + plan.head * 0.1, z: -torsoH * 1.35 - plan.head * 0.42
    }));
  }

  // Beine
  const legLen = H * 0.42;
  const legsArr = [];
  const positions = [
    [-1, -1], [1, -1], [-1, 1], [1, 1]
  ];
  for (const [sx, sz] of positions) {
    const hip = new THREE.Group();
    hip.position.set(sx * plan.stance * 0.55, H * 0.5, sz * torsoH * 0.75);
    const limb = mesh(boxGeo(torsoH * 0.22, legLen, torsoH * 0.22), skin, { y: -legLen * 0.5 });
    hip.add(limb);
    legs.add(hip);
    legsArr.push({ group: hip, side: sx, front: sz < 0 });
  }

  // Sattel/Rüstung bei Elite
  if (def.elite) {
    const plate = mesh(boxGeo(torsoH * 1.15, torsoH * 0.2, torsoH * 1.4), figureMaterial('metal', c.accent), { y: H * 0.62 + torsoH * 0.5 });
    body.add(plate);
  }

  root.add(body);
  root.add(legs);
  root.userData.anim = {
    kind: 'quadruped', body, legs, legParts: legsArr, head, headY, tail,
    height: H, phase: Math.random() * TAU, moveSpeed: 0
  };
  return root;
}

/* =========================================================
   Spinnen / Insekten
   ========================================================= */

function buildArachnid(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const legs = new THREE.Group();
  const c = colorsFrom(def);
  const skin = figureMaterial('skin', c.body);
  const accent = figureMaterial('skin', c.accent);

  const r = plan.torso;
  const abdomen = mesh(sphereGeo(r, 10), skin, { y: r * 1.1, z: r * 0.9 });
  abdomen.scale.set(1, 0.8, 1.3);
  body.add(abdomen);

  const thorax = mesh(sphereGeo(r * 0.7, 8), accent, { y: r * 1.1, z: -r * 0.5 });
  body.add(thorax);

  const eyeMat = figureMaterial('glow', c.eye);
  for (let i = 0; i < 4; i++) {
    const sx = (i % 2 === 0 ? -1 : 1);
    const sy = i < 2 ? 0.06 : -0.02;
    body.add(mesh(sphereGeo(r * 0.1, 5), eyeMat, {
      x: sx * r * 0.24, y: r * 1.2 + sy, z: -r * 1.05
    }));
  }

  const legsArr = [];
  const legCount = 8;
  for (let i = 0; i < legCount; i++) {
    const side = i < legCount / 2 ? -1 : 1;
    const idx = i % (legCount / 2);
    const hip = new THREE.Group();
    hip.position.set(side * r * 0.5, r * 1.05, -r * 0.4 + idx * r * 0.45);
    const upper = mesh(cylGeo(r * 0.06, r * 0.05, r * 1.1, 5), skin);
    upper.rotation.z = side * (0.9 + idx * 0.06);
    upper.position.set(side * r * 0.5, r * 0.1, 0);
    hip.add(upper);
    const lower = mesh(cylGeo(r * 0.05, r * 0.02, r * 1.2, 5), skin);
    lower.position.set(side * r * 1.0, -r * 0.45, 0);
    lower.rotation.z = side * -0.5;
    hip.add(lower);
    legs.add(hip);
    legsArr.push({ group: hip, side, index: i, upper, lower });
  }

  root.add(body);
  root.add(legs);
  root.userData.anim = {
    kind: 'arachnid', body, legs, legParts: legsArr,
    height: r * 2.4, phase: Math.random() * TAU, moveSpeed: 0
  };
  return root;
}

/* =========================================================
   Schwebende Gegner (Geister, Elementare)
   ========================================================= */

function buildFloating(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const c = colorsFrom(def);
  const glowMat = figureMaterial('glow', c.body);
  const accent = figureMaterial('glow', c.accent);
  const H = plan.height;

  // Körper als Kegel mit wehendem Rand
  const core = mesh(coneGeo(plan.torso, H * 0.8, 10), glowMat, { y: H * 0.55 });
  core.rotation.x = Math.PI;
  body.add(core);
  const robe = mesh(coneGeo(plan.torso * 1.3, H * 0.5, 12), accent, { y: H * 0.3 });
  robe.rotation.x = Math.PI;
  robe.material = accent;
  body.add(robe);

  // Kopfkugel
  const head = mesh(sphereGeo(plan.head, 8), glowMat, { y: H * 0.95 });
  body.add(head);

  // Augen
  const eyeMat = figureMaterial('glow', c.eye);
  for (const sx of [-1, 1]) {
    body.add(mesh(sphereGeo(plan.head * 0.14, 5), eyeMat, {
      x: sx * plan.head * 0.3, y: H * 0.95, z: plan.head * 0.85
    }));
  }

  // Arme als Zipfel
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * plan.torso * 0.9, H * 0.8, 0);
    const arm = mesh(coneGeo(0.08, H * 0.34, 5), accent, { y: -H * 0.14 });
    arm.rotation.x = Math.PI;
    shoulder.add(arm);
    body.add(shoulder);
    arms.push({ group: shoulder, side });
  }

  root.add(body);
  root.userData.anim = {
    kind: 'floating', body, arms, head, hover: plan.hover || 0.8,
    height: H, phase: Math.random() * TAU, moveSpeed: 0
  };
  return root;
}

/* =========================================================
   Golems
   ========================================================= */

function buildGolem(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const legs = new THREE.Group();
  const c = colorsFrom(def);
  const stone = figureMaterial('skin', c.body);
  const accentMat = figureMaterial('skin', c.accent);
  const H = plan.height;

  const torsoW = plan.torso;
  const torso = mesh(boxGeo(torsoW, H * 0.4, torsoW * 0.8), stone, { y: H * 0.66 });
  body.add(torso);

  // Risse leuchten
  const crackMat = figureMaterial('glow', c.accent);
  for (let i = 0; i < 4; i++) {
    const crack = mesh(boxGeo(0.05, H * 0.12, torsoW * 0.82), crackMat, {
      x: (i - 1.5) * torsoW * 0.22, y: H * 0.66, z: 0
    });
    body.add(crack);
  }

  const headY = H * 0.66 + H * 0.2 + plan.head * 0.6;
  const head = mesh(boxGeo(plan.head, plan.head * 0.9, plan.head * 0.9), stone, { y: headY });
  body.add(head);
  const eyeMat = figureMaterial('glow', c.eye);
  for (const sx of [-1, 1]) {
    body.add(mesh(boxGeo(plan.head * 0.2, plan.head * 0.14, 0.05), eyeMat, {
      x: sx * plan.head * 0.25, y: headY + plan.head * 0.1, z: plan.head * 0.47
    }));
  }

  // Arme (massiv)
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * torsoW * 0.62, H * 0.84, 0);
    const upper = mesh(boxGeo(plan.torso * 0.38, H * 0.3, plan.torso * 0.38), stone, { y: -H * 0.15 });
    shoulder.add(upper);
    const fist = mesh(boxGeo(plan.torso * 0.5, plan.torso * 0.5, plan.torso * 0.5), accentMat, { y: -H * 0.34 });
    shoulder.add(fist);
    body.add(shoulder);
    arms.push({ group: shoulder, side });
  }

  // Beine
  const legsArr = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * plan.stance * 0.5, H * 0.46, 0);
    const limb = mesh(boxGeo(plan.torso * 0.36, H * 0.46, plan.torso * 0.36), stone, { y: -H * 0.23 });
    hip.add(limb);
    legs.add(hip);
    legsArr.push({ group: hip, side });
  }

  root.add(body);
  root.add(legs);
  root.userData.anim = {
    kind: 'golem', body, legs, arms, legParts: legsArr,
    height: H, phase: Math.random() * TAU, moveSpeed: 0
  };
  return root;
}

/* =========================================================
   Bäume als Gegner (Treant)
   ========================================================= */

function buildTree(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const c = colorsFrom(def);
  const bark = figureMaterial('skin', c.body);
  const leafMat = figureMaterial('skin', c.accent);
  const H = plan.height;

  const trunk = mesh(cylGeo(plan.torso * 0.5, plan.torso * 0.8, H * 0.8, 7), bark, { y: H * 0.4 });
  body.add(trunk);

  // Gesicht
  const eyeMat = figureMaterial('glow', c.eye);
  for (const sx of [-1, 1]) {
    body.add(mesh(sphereGeo(0.1, 6), eyeMat, { x: sx * 0.22, y: H * 0.66, z: plan.torso * 0.62 }));
  }
  const mouth = mesh(boxGeo(0.24, 0.06, 0.08), bark, { y: H * 0.56, z: plan.torso * 0.64 });
  body.add(mouth);

  // Krone
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    const blob = mesh(sphereGeo(plan.torso * (0.7 + Math.random() * 0.3), 7), leafMat, {
      x: Math.cos(a) * plan.torso * 0.8, y: H * 0.85 + Math.random() * 0.4, z: Math.sin(a) * plan.torso * 0.8
    });
    body.add(blob);
  }

  // Äste als Arme
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * plan.torso * 0.7, H * 0.62, 0);
    const branch = mesh(cylGeo(0.06, plan.torso * 0.2, H * 0.4, 6), bark, { y: -H * 0.15 });
    branch.rotation.z = side * 0.4;
    shoulder.add(branch);
    body.add(shoulder);
    arms.push({ group: shoulder, side });
  }

  root.add(body);
  root.userData.anim = {
    kind: 'tree', body, arms, height: H, phase: Math.random() * TAU, moveSpeed: 0
  };
  return root;
}

/* =========================================================
   Schleim
   ========================================================= */

function buildSlime(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const c = colorsFrom(def);
  const gel = new THREE.MeshStandardMaterial({
    color: c.body, transparent: true, opacity: 0.85,
    roughness: 0.25, metalness: 0.1, emissive: c.accent, emissiveIntensity: 0.25
  });
  gel.userData.baseColor = new THREE.Color(c.body);

  const blob = mesh(sphereGeo(plan.torso * 1.2, 12), gel, { y: plan.torso * 0.9 });
  blob.scale.set(1, 0.75, 1);
  body.add(blob);

  const eyeMat = figureMaterial('glow', c.eye);
  for (const sx of [-1, 1]) {
    body.add(mesh(sphereGeo(plan.head * 0.2, 6), eyeMat, {
      x: sx * plan.torso * 0.4, y: plan.torso * 1.0, z: plan.torso * 0.9
    }));
  }

  root.add(body);
  root.userData.anim = { kind: 'slime', body, blob, height: plan.torso * 1.8, phase: Math.random() * TAU, moveSpeed: 0 };
  return root;
}

/* =========================================================
   Schlangen / Wyrme
   ========================================================= */

function buildSerpent(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const c = colorsFrom(def);
  const scaleMat = figureMaterial('skin', c.body);
  const accentMat = figureMaterial('skin', c.accent);
  const H = plan.height;

  const segments = [];
  const count = 12;
  let parent = body;
  for (let i = 0; i < count; i++) {
    const seg = new THREE.Group();
    const radius = plan.torso * (1 - i / count * 0.55);
    const m = mesh(sphereGeo(radius, 8), i % 2 === 0 ? scaleMat : accentMat, { y: H * 0.5 + (i * 0.02), z: -i * radius * 1.2 });
    seg.add(m);
    seg.position.z = 0;
    parent.add(seg);
    parent = seg;
    segments.push({ group: seg, radius });
  }

  // Kopf
  const headGroup = new THREE.Group();
  const head = mesh(boxGeo(plan.head, plan.head * 0.9, plan.head * 1.6), scaleMat, { y: H * 0.5, z: -plan.head });
  headGroup.add(head);
  const jaw = mesh(boxGeo(plan.head * 0.8, plan.head * 0.3, plan.head * 1.4), accentMat, { y: H * 0.5 - plan.head * 0.45, z: -plan.head });
  headGroup.add(jaw);
  headGroup.userData.jaw = jaw;
  const eyeMat = figureMaterial('glow', c.eye);
  for (const sx of [-1, 1]) {
    headGroup.add(mesh(sphereGeo(plan.head * 0.16, 6), eyeMat, {
      x: sx * plan.head * 0.38, y: H * 0.5 + plan.head * 0.24, z: -plan.head * 1.5
    }));
  }
  parent.add(headGroup);

  // Flügel (nur Drache)
  let wings = null;
  if (def.family === 'drache') {
    wings = new THREE.Group();
    wings.position.set(0, H * 0.55, -plan.head * 1.5);
    for (const side of [-1, 1]) {
      const w = mesh(planeGeo(plan.torso * 2.2, plan.torso * 1.6), figureMaterial('cloth', hexStr(c.accent)), {
        x: side * plan.torso * 1.1, y: 0, z: 0
      });
      w.rotation.y = side * 0.35;
      w.rotation.z = side * 0.1;
      w.material.side = THREE.DoubleSide;
      wings.add(w);
    }
    body.add(wings);
  }

  root.add(body);
  root.userData.anim = {
    kind: 'serpent', body, segments, headGroup, wings, plan,
    height: H, phase: Math.random() * TAU, moveSpeed: 0
  };
  return root;
}

/* =========================================================
   Vogel
   ========================================================= */

function buildBird(def, plan) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const c = colorsFrom(def);
  const feather = figureMaterial('skin', c.body);
  const accentMat = figureMaterial('skin', c.accent);

  const torso = mesh(sphereGeo(plan.torso, 8), feather, { y: plan.hover || 2.2 });
  torso.scale.set(1, 0.9, 1.4);
  body.add(torso);

  const headGroup = new THREE.Group();
  const head = mesh(sphereGeo(plan.head, 7), feather, { y: (plan.hover || 2.2) + plan.torso * 0.7, z: -plan.torso * 1.1 });
  headGroup.add(head);
  const beak = mesh(coneGeo(0.05, 0.22, 5), figureMaterial('skin', 0xd8a040), {
    y: (plan.hover || 2.2) + plan.torso * 0.7, z: -plan.torso * 1.1 - plan.head * 0.9
  });
  beak.rotation.x = -Math.PI / 2;
  headGroup.add(beak);
  body.add(headGroup);

  const wings = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * plan.torso * 0.6, (plan.hover || 2.2), 0);
    const wing = mesh(planeGeo(plan.torso * 2.4, plan.torso * 1.0), accentMat, { x: side * plan.torso * 1.2 });
    wing.material.side = THREE.DoubleSide;
    pivot.add(wing);
    body.add(pivot);
    wings.push({ group: pivot, side });
  }

  root.add(body);
  root.userData.anim = { kind: 'bird', body, wings, headGroup, height: 1, phase: Math.random() * TAU, moveSpeed: 0 };
  return root;
}

/* =========================================================
   Auswahl nach Körperplan
   ========================================================= */

export function buildMobMesh(mobId) {
  const def = MOBS[mobId];
  if (!def) return null;
  const plan = BODY_PLANS[def.plan] || BODY_PLANS.biped;
  let root;
  switch (def.plan) {
    case 'quadruped':
    case 'quadrupedHuge':
      root = buildQuadruped(def, plan);
      break;
    case 'arachnid':
    case 'insectoid':
      root = buildArachnid(def, plan);
      break;
    case 'floating':
      root = buildFloating(def, plan);
      break;
    case 'golem':
      root = buildGolem(def, plan);
      break;
    case 'tree':
      root = buildTree(def, plan);
      break;
    case 'slime':
      root = buildSlime(def, plan);
      break;
    case 'serpent':
      root = buildSerpent(def, plan);
      break;
    case 'bird':
      root = buildBird(def, plan);
      break;
    default:
      root = buildBiped(def, plan);
  }
  root.scale.setScalar(def.scale || 1);
  root.userData.mobId = mobId;
  root.userData.def = def;
  return root;
}

/* =========================================================
   Animation
   ========================================================= */

/**
 * Beweget eine Figur. Wird pro Frame für alle sichtbaren Figuren aufgerufen.
 * @param {THREE.Object3D} root
 * @param {number} dt
 * @param {{speed:number, state:string, attackT:number}} data
 */
export function animateFigure(root, dt, data) {
  const a = root.userData.anim;
  if (!a) return;
  a.moveSpeed = damp(a.moveSpeed, data.speed || 0, 6, dt);
  const t = performance.now() * 0.001;
  a.phase += dt * (1.4 + a.moveSpeed * 1.6);
  const walkAmt = clamp(a.moveSpeed / 3.2, 0, 1);
  const swing = Math.sin(a.phase);
  const swing2 = Math.cos(a.phase);
  const attack = data.attackT || 0;

  switch (a.kind) {
    case 'biped': {
      const s = swing * 0.55 * walkAmt;
      if (a.legParts) {
        a.legParts[0].group.rotation.x = s;
        a.legParts[1].group.rotation.x = -s;
      }
      if (a.arms) {
        a.arms[0].group.rotation.x = -s * 0.8;
        a.arms[1].group.rotation.x = s * 0.8;
        // Angriff: rechter Arm schwingt vor
        if (attack > 0) {
          const k = Math.sin(clamp(attack, 0, 1) * Math.PI);
          a.arms[1].group.rotation.x = -k * 2.2;
          a.arms[1].group.rotation.z = -k * 0.4;
        } else {
          a.arms[1].group.rotation.z = 0;
        }
      }
      a.body.position.y = Math.abs(swing) * 0.05 * walkAmt;
      a.body.rotation.z = swing * 0.03 * walkAmt;
      if (a.head) a.head.rotation.y = Math.sin(t * 0.7 + a.phase) * 0.12;
      if (a.cape) a.cape.rotation.x = 0.12 + Math.abs(swing) * 0.16 * walkAmt + Math.sin(t * 2) * 0.03;
      break;
    }
    case 'quadruped': {
      const s = swing * 0.5 * walkAmt;
      if (a.legParts) {
        a.legParts.forEach((leg, i) => {
          leg.group.rotation.x = (i % 2 === 0 ? s : -s) * (leg.front ? 1 : -1);
        });
      }
      a.body.position.y = Math.abs(swing2) * 0.04 * walkAmt;
      a.body.rotation.x = -0.04 * walkAmt;
      if (a.tail) a.tail.rotation.y = Math.sin(t * 3 + a.phase) * 0.25;
      if (attack > 0) {
        const k = Math.sin(clamp(attack, 0, 1) * Math.PI);
        a.body.position.z = -k * 0.3;
      } else {
        a.body.position.z = 0;
      }
      break;
    }
    case 'arachnid': {
      a.legParts.forEach((leg, i) => {
        const p = a.phase * 2 + i * 0.7;
        leg.group.rotation.z = Math.sin(p) * 0.18 * walkAmt;
        leg.group.rotation.x = Math.cos(p) * 0.12 * walkAmt;
      });
      a.body.position.y = Math.sin(t * 2) * 0.03;
      if (attack > 0) {
        const k = Math.sin(clamp(attack, 0, 1) * Math.PI);
        a.body.rotation.x = -k * 0.3;
      } else a.body.rotation.x = 0;
      break;
    }
    case 'floating': {
      a.body.position.y = Math.sin(t * 1.4 + a.phase) * 0.12 + (a.hover || 0) * 0.1;
      a.body.rotation.y = Math.sin(t * 0.6 + a.phase) * 0.14;
      if (a.arms) {
        a.arms[0].group.rotation.z = 0.4 + Math.sin(t * 1.8) * 0.12;
        a.arms[1].group.rotation.z = -0.4 - Math.sin(t * 1.8 + 1) * 0.12;
      }
      if (attack > 0) {
        const k = Math.sin(clamp(attack, 0, 1) * Math.PI);
        a.body.scale.setScalar(1 + k * 0.12);
      } else a.body.scale.setScalar(1);
      break;
    }
    case 'golem': {
      const s = swing * 0.4 * walkAmt;
      if (a.legParts) {
        a.legParts[0].group.rotation.x = s;
        a.legParts[1].group.rotation.x = -s;
      }
      if (a.arms) {
        const raise = attack > 0 ? Math.sin(clamp(attack, 0, 1) * Math.PI) * 2.4 : 0;
        a.arms[0].group.rotation.x = -s * 0.5 - raise;
        a.arms[1].group.rotation.x = s * 0.5 - raise;
      }
      a.body.position.y = Math.abs(swing) * 0.03 * walkAmt;
      break;
    }
    case 'tree': {
      a.body.rotation.z = Math.sin(t * 0.8 + a.phase) * 0.03 + swing * 0.02;
      if (a.arms) {
        const raise = attack > 0 ? Math.sin(clamp(attack, 0, 1) * Math.PI) : 0;
        a.arms[0].group.rotation.x = -raise * 1.6;
        a.arms[1].group.rotation.x = -raise * 1.6;
      }
      break;
    }
    case 'slime': {
      const squash = 1 + Math.sin(t * 3 + a.phase) * 0.08 + (attack > 0 ? 0.2 : 0);
      a.blob.scale.set(2 - squash, squash * 0.75, 2 - squash);
      a.body.position.y = Math.abs(Math.sin(t * 3)) * 0.12 * (0.4 + walkAmt);
      break;
    }
    case 'serpent': {
      a.segments.forEach((seg, i) => {
        seg.group.rotation.y = Math.sin(t * 2.2 - i * 0.5) * 0.22 * (0.3 + walkAmt);
        seg.group.rotation.x = Math.sin(t * 1.6 - i * 0.4) * 0.06;
      });
      if (a.wings) {
        const flap = Math.sin(t * (attack > 0 ? 7 : 2.6)) * (attack > 0 ? 0.5 : 0.18);
        a.wings.children.forEach((w, i) => {
          w.rotation.z = (i === 0 ? 1 : -1) * (0.1 + flap);
        });
      }
      if (a.headGroup && a.headGroup.userData.jaw) {
        a.headGroup.userData.jaw.rotation.x = Math.max(0, Math.sin(t * 1.2)) * 0.3 + (attack > 0 ? 0.6 : 0);
      }
      break;
    }
    case 'bird': {
      const flap = Math.sin(t * (4 + walkAmt * 4)) * 0.7;
      a.wings.forEach((w, i) => {
        w.group.rotation.z = (i === 0 ? 1 : -1) * flap;
      });
      a.body.position.y = Math.sin(t * 1.6) * 0.15;
      break;
    }
  }
}

/* =========================================================
   Trefferfeedback
   ========================================================= */

const flashTimers = new WeakMap();

export function flashFigure(root, strength = 1) {
  root.traverse((obj) => {
    if (obj.isMesh && obj.material && obj.material.emissive) {
      flashMaterial(obj.material, strength);
    }
  });
  flashTimers.set(root, 0.12);
}

export function updateFlashes(dt) {
  // Wird zentral in world.js aufgerufen: alle Figuren prüfen wäre teuer,
  // deshalb merkt sich der Aufrufer die Liste. Hier nur die Hilfsfunktion.
}

/* =========================================================
   Namensschild und Lebensbalken
   ========================================================= */

/**
 * Erzeugt ein Namensschild als Sprite mit Canvas-Text. Wird nur bei
 * ausgewählten Figuren und bei Gegnern in der Nähe eingeschaltet —
 * 30 Sprites mit Text sind auf Handys spürbar.
 */
export function makeNameplate(text, options = {}) {
  const width = 256, height = 64;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const color = options.color || '#e8e8e8';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 8, width, height - 16);
  ctx.fillStyle = color;
  ctx.fillText(text, width / 2, height / 2, width - 16);
  if (options.level) {
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillStyle = options.levelColor || '#f0d05a';
    ctx.fillText(String(options.level), 24, height / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.6, 0.65, 1);
  sprite.userData.isPlate = true;
  return sprite;
}

/**
 * Lebensbalken als Sprite: Außenrahmen + Farbfüllung, die per Skalierung
 * nachgeführt wird (kein neues Canvas pro Frame).
 */
export function makeHealthBar(options = {}) {
  const width = 256, height = 32;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  function draw(pct, color) {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(8,10,14,0.78)';
    ctx.fillRect(0, 6, width, height - 12);
    ctx.strokeStyle = 'rgba(240,230,200,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 7, width - 2, height - 14);
    const w = Math.max(0, (width - 6) * pct);
    const grd = ctx.createLinearGradient(0, 0, 0, height);
    grd.addColorStop(0, lighten(color));
    grd.addColorStop(1, color);
    ctx.fillStyle = grd;
    ctx.fillRect(3, 9, w, height - 18);
  }

  draw(options.pct ?? 1, options.color || '#d64545');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.2, 0.28, 1);

  let lastPct = -1;
  let lastColor = '';
  sprite.userData.setValue = (pct, color) => {
    if (Math.abs(pct - lastPct) < 0.005 && color === lastColor) return;
    lastPct = pct;
    lastColor = color;
    draw(pct, color);
    tex.needsUpdate = true;
  };
  return sprite;
}

function lighten(hex) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, 0.16);
  return '#' + c.getHexString();
}

function hexStr(n) {
  return '#' + new THREE.Color(n).getHexString();
}

/* =========================================================
   Spielerfigur
   ========================================================= */

/** Klassenfarben für die Spielerfigur (passend zu data/classes im UI). */
export const CLASS_LOOKS = {
  warrior: { cloth: '#7a2a2a', metal: '#9aa3b2', helm: true, cape: true, weapon: 'sword' },
  paladin: { cloth: '#c8a850', metal: '#e0d0a0', helm: true, cape: true, weapon: 'sword' },
  mage: { cloth: '#3a2a6a', metal: '#8a6ad8', robe: true, weapon: 'staff' },
  warlock: { cloth: '#2a1a32', metal: '#7a3a8a', robe: true, weapon: 'staff' },
  priest: { cloth: '#d8d0b8', metal: '#e8d898', robe: true, weapon: 'staff' },
  druid: { cloth: '#3a5a2a', metal: '#8aa858', robe: true, weapon: 'staff' },
  rogue: { cloth: '#2a2a34', metal: '#8a8a9a', weapon: 'dagger', cape: true },
  hunter: { cloth: '#4a3a22', metal: '#9a8a5a', weapon: 'bow' }
};

export function buildPlayerFigure(classId = 'warrior') {
  const look = CLASS_LOOKS[classId] || CLASS_LOOKS.warrior;
  const def = {
    colors: { body: new THREE.Color(look.cloth).getHex(), accent: new THREE.Color(look.metal).getHex(), eye: 0xffffff },
    robe: look.robe, helm: look.helm, cape: look.cape,
    weapon: look.weapon === 'sword' ? 'ironSword' : look.weapon === 'staff' ? 'boneStaff' :
      look.weapon === 'dagger' ? 'ritualDagger' : null
  };
  const plan = BODY_PLANS.biped;
  const root = buildBiped(def, plan);
  root.userData.isPlayer = true;
  root.userData.classId = classId;
  return root;
}
