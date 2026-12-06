/**
 * ETERNIA · game/world/towns.js
 *
 * Baut Städte aus Häusern, Toren, Mauern, Marktständen, Brunnen, Laternen
 * und Schildern. Alles aus Grundkörpern, aber mit Liebe zum Detail:
 * schiefe Dächer, Fenster, die nachts leuchten, Rauch aus Schornsteinen,
 * Hängeschilder über Türen.
 *
 * Ein `Town` kennt seine Häuser und liefert Hilfsabfragen:
 *   - ist eine Position in einem Haus? (Kollision)
 *   - welches Haus steht in der Nähe? (Tür finden)
 *   - welche Laternen brennen? (Nacht)
 */
import * as THREE from '../vendor/three.js';
import { buildingMaterials, natureMaterials } from '../engine/materials.js';
import { makeRng, TAU, clamp, lerp } from '../engine/math.js';
import { makeNameplate } from './figures.js';

/* =========================================================
   Bausteine
   ========================================================= */

function box(w, h, d, mat, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = opts.cast !== false;
  m.receiveShadow = true;
  if (opts.x !== undefined) m.position.set(opts.x, opts.y, opts.z);
  return m;
}

function cyl(rTop, rBot, h, seg, mat, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
  m.castShadow = opts.cast !== false;
  m.receiveShadow = true;
  return m;
}

function cone(r, h, seg, mat) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
  m.castShadow = true;
  return m;
}

/* =========================================================
   Haus
   ========================================================= */

/**
 * Hausbau je Stil. Alle Maße in Metern, Ursprung = Mitte des Grundrisses
 * auf Bodenhöhe.
 */
export function buildHouse(rng, style = 'cottage') {
  const g = new THREE.Group();
  const mats = buildingMaterials();

  let w = 4.2 + rng() * 3.4;
  let d = 4.0 + rng() * 3.0;
  let floors = 1 + Math.floor(rng() * 2.4);
  if (style === 'manor') { w *= 1.35; d *= 1.3; floors = 2 + Math.floor(rng() * 2); }
  if (style === 'hut') { w *= 0.7; d *= 0.7; floors = 1; w = Math.max(w, 2.4); d = Math.max(d, 2.4); }
  if (style === 'tower') { w = d = 3.6; floors = 3; }

  const floorH = 2.6;
  const bodyH = floors * floorH;

  // Sockel
  const base = box(w + 0.3, 0.5, d + 0.3, mats.stone);
  base.position.y = 0.25;
  g.add(base);

  // Wände
  let wallMat = mats.plaster;
  if (style === 'manor') wallMat = mats.stone;
  if (style === 'hut') wallMat = mats.wood;
  if (style === 'tower') wallMat = mats.stone;
  const body = box(w, bodyH, d, wallMat);
  body.position.y = 0.5 + bodyH / 2;
  g.add(body);

  // Fachwerkstreben (nur bei Fachwerkstil)
  if (style === 'cottage' || style === 'tavern') {
    const beamMat = mats.woodDark;
    for (const side of [-1, 1]) {
      const beam = box(w + 0.06, 0.18, 0.16, beamMat);
      beam.position.set(0, 0.5 + bodyH * 0.55, side * (d / 2));
      g.add(beam);
      const beam2 = beam.clone();
      beam2.position.y = 0.5 + bodyH * 0.92;
      g.add(beam2);
    }
    // diagonale Streben an der Vorderseite
    for (let i = 0; i < 3; i++) {
      const brace = box(0.14, bodyH * 0.5, 0.1, beamMat);
      brace.position.set(lerp(-w * 0.42, w * 0.42, i / 2), 0.5 + bodyH * 0.36, d / 2 + 0.02);
      brace.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.45;
      g.add(brace);
    }
  }

  // Dach
  const roofH = 1.2 + rng() * 1.2;
  const roofStyle = style === 'hut' ? 'thatch' : rng() < 0.6 ? 'red' : rng() < 0.5 ? 'blue' : 'thatch';
  const roofMat = roofStyle === 'red' ? mats.roofRed : roofStyle === 'blue' ? mats.roofBlue : mats.roofThatch;

  if (style === 'tower') {
    const roof = cone(w * 0.85, roofH * 1.8, 8, roofMat);
    roof.position.y = 0.5 + bodyH + roofH * 0.9;
    g.add(roof);
  } else {
    // Satteldach aus zwei schrägen Platten
    const roofW = w + 0.8;
    const roofD = Math.hypot(d / 2 + 0.4, roofH) + 0.2;
    for (const side of [-1, 1]) {
      const half = box(roofW, 0.18, roofD, roofMat);
      half.position.set(0, 0.5 + bodyH + roofH / 2, side * (d / 4 + 0.2));
      half.rotation.x = side * Math.atan2(roofH, d / 2 + 0.4);
      g.add(half);
    }
    // Firstbalken
    const ridge = box(roofW + 0.1, 0.16, 0.2, mats.woodDark);
    ridge.position.y = 0.5 + bodyH + roofH;
    g.add(ridge);
    // Giebel dreieckig andeuten
    const gable = new THREE.Mesh(new THREE.CylinderGeometry(0.01, (d / 2 + 0.3) * 1.42, roofH, 3, 1), wallMat);
    gable.rotation.y = Math.PI / 2;
    gable.position.set(-w / 2, 0.5 + bodyH + roofH / 2, 0);
    gable.scale.set(1, 1, w / (d + 0.6) * 0.5);
    g.add(gable);
  }

  // Schornstein
  let chimney = null;
  if (rng() < 0.75 && style !== 'tower') {
    chimney = box(0.55, 1.5, 0.55, mats.stone);
    chimney.position.set(w * 0.28, 0.5 + bodyH + roofH * 0.7, -d * 0.2);
    g.add(chimney);
    g.userData.chimney = chimney;
  }

  // Fenster
  const windows = [];
  const winMat = mats.window;
  const rows = floors;
  for (let f = 0; f < rows; f++) {
    const perRow = Math.max(1, Math.floor(w / 2.1));
    for (let i = 0; i < perRow; i++) {
      const x = lerp(-w / 2 + 0.9, w / 2 - 0.9, perRow === 1 ? 0.5 : i / (perRow - 1));
      for (const side of [1, -1]) {
        if (side === -1 && rng() < 0.5) continue;
        const win = box(0.62, 0.78, 0.1, winMat);
        win.position.set(x, 0.5 + f * floorH + 1.55, side * (d / 2 + 0.05));
        g.add(win);
        windows.push(win);
        // Fensterladen
        if (rng() < 0.5) {
          for (const s of [-1, 1]) {
            const shutter = box(0.3, 0.82, 0.06, mats.woodDark);
            shutter.position.set(x + s * 0.48, 0.5 + f * floorH + 1.55, side * (d / 2 + 0.09));
            g.add(shutter);
          }
        }
      }
    }
  }

  // Tür
  const door = box(0.95, 1.95, 0.14, mats.door);
  door.position.set((rng() - 0.5) * (w * 0.4), 0.5 + 0.98, d / 2 + 0.06);
  g.add(door);
  // Türrahmen
  const frame = box(1.2, 2.15, 0.08, mats.woodDark);
  frame.position.copy(door.position);
  frame.position.z -= 0.04;
  g.add(frame);

  // Vordach
  if (rng() < 0.6) {
    const canopy = box(1.8, 0.12, 1.0, mats.roofThatch);
    canopy.position.set(door.position.x, 0.5 + 2.15, d / 2 + 0.5);
    canopy.rotation.x = 0.18;
    g.add(canopy);
  }

  // Hängeschild bei Handwerkshäusern
  if (style === 'shop' || style === 'tavern' || style === 'smithy') {
    const arm = box(0.9, 0.08, 0.08, mats.woodDark);
    arm.position.set(w / 2 - 0.5, 0.5 + 2.6, d / 2 + 0.1);
    g.add(arm);
    const sign = box(0.7, 0.7, 0.06, mats.gold);
    sign.position.set(w / 2 - 0.9, 0.5 + 2.2, d / 2 + 0.1);
    g.add(sign);
  }

  // Blumenkasten
  if (rng() < 0.4) {
    const planter = box(1.1, 0.22, 0.28, mats.woodDark);
    planter.position.set(door.position.x, 0.5 + 1.5, d / 2 + 0.2);
    g.add(planter);
    const flowers = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 4), natureMaterials().flower);
    flowers.position.set(door.position.x, 0.5 + 1.72, d / 2 + 0.2);
    flowers.scale.set(1.6, 0.6, 1);
    g.add(flowers);
  }

  g.userData.house = { width: w, depth: d, height: bodyH, floors, style, doorX: door.position.x };
  g.userData.windows = windows;
  return g;
}

/* =========================================================
   Stadtteile
   ========================================================= */

/** Brunnen: runder Steinrand, Wasserfläche, Eimer an Kette. */
export function buildWell() {
  const g = new THREE.Group();
  const mats = buildingMaterials();
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 0.9, 12), mats.stone);
  ring.position.y = 0.45;
  ring.castShadow = true;
  g.add(ring);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(1.25, 14),
    new THREE.MeshStandardMaterial({ color: 0x3a6a90, roughness: 0.1, metalness: 0.5 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.75;
  g.add(water);
  for (const sx of [-1, 1]) {
    const post = box(0.16, 2.2, 0.16, mats.woodDark);
    post.position.set(sx * 1.1, 1.1, 0);
    g.add(post);
  }
  const beam = box(2.6, 0.16, 0.16, mats.woodDark);
  beam.position.y = 2.15;
  g.add(beam);
  const roof = box(2.8, 0.12, 1.2, mats.roofThatch);
  roof.position.y = 2.4;
  roof.rotation.x = 0.06;
  g.add(roof);
  const rope = box(0.03, 0.9, 0.03, mats.canvas);
  rope.position.set(0, 1.65, 0);
  g.add(rope);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.3, 8), mats.wood);
  bucket.position.set(0, 1.14, 0);
  g.add(bucket);
  g.userData.kind = 'well';
  return g;
}

/** Marktstand mit Zeltdach und Auslage. */
export function buildStall(rng, goods = []) {
  const g = new THREE.Group();
  const mats = buildingMaterials();
  const w = 2.6 + rng() * 0.8;
  const d = 1.6;

  const counter = box(w, 0.85, d * 0.7, mats.wood);
  counter.position.y = 0.42;
  g.add(counter);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = box(0.11, 2.2, 0.11, mats.woodDark);
      post.position.set(sx * w * 0.45, 1.1, sz * d * 0.35);
      g.add(post);
    }
  }
  // Zeltdach (zwei schräge Platten, gestreift)
  for (const side of [-1, 1]) {
    const cloth = box(w + 0.3, 0.08, d * 0.8, side === 1 ? mats.banner : mats.canvas);
    cloth.position.set(0, 2.1, side * d * 0.28);
    cloth.rotation.x = side * 0.42;
    g.add(cloth);
  }
  // Waren auf der Theke
  const colors = [0x8a5a3a, 0xa83a3a, 0xc8a850, 0x4a8a4a, 0x3a6a9a];
  for (let i = 0; i < 5; i++) {
    const item = new THREE.Mesh(
      new THREE.SphereGeometry(0.12 + rng() * 0.07, 6, 5),
      new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.8 })
    );
    item.position.set(lerp(-w * 0.35, w * 0.35, i / 4), 0.92, (rng() - 0.5) * 0.2);
    item.castShadow = true;
    g.add(item);
  }
  g.userData.kind = 'stall';
  return g;
}

/** Laterne mit Lichtkegel bei Nacht. */
export function buildLantern() {
  const g = new THREE.Group();
  const mats = buildingMaterials();
  const post = box(0.14, 3.2, 0.14, mats.woodDark);
  post.position.y = 1.6;
  g.add(post);
  const arm = box(0.6, 0.1, 0.1, mats.metal);
  arm.position.set(0.3, 3.1, 0);
  g.add(arm);
  const cage = box(0.3, 0.42, 0.3, mats.metal);
  cage.position.set(0.58, 2.85, 0);
  g.add(cage);
  const flame = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xffc060 })
  );
  flame.position.set(0.58, 2.85, 0);
  g.add(flame);
  g.userData.flame = flame;
  g.userData.kind = 'lantern';
  return g;
}

/** Zaun zwischen zwei Punkten. */
export function buildFence(from, to, rng) {
  const g = new THREE.Group();
  const mats = buildingMaterials();
  const len = Math.hypot(to.x - from.x, to.z - from.z);
  const angle = Math.atan2(to.z - from.z, to.x - from.x);
  const posts = Math.max(2, Math.round(len / 1.6));
  for (let i = 0; i <= posts; i++) {
    const t = i / posts;
    const post = box(0.12, 1.0, 0.12, mats.woodDark);
    post.position.set(lerp(from.x, to.x, t), 0.5, lerp(from.z, to.z, t));
    post.rotation.y = angle;
    g.add(post);
  }
  for (const h of [0.35, 0.75]) {
    const rail = box(len, 0.08, 0.05, mats.wood);
    rail.position.set((from.x + to.x) / 2, h, (from.z + to.z) / 2);
    rail.rotation.y = -angle;
    g.add(rail);
  }
  return g;
}

/** Stadttor mit Wachtürmen. */
export function buildGate(width = 6) {
  const g = new THREE.Group();
  const mats = buildingMaterials();
  for (const sx of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 6.5, 8), mats.stone);
    tower.position.set(sx * (width / 2 + 1.0), 3.25, 0);
    tower.castShadow = true;
    tower.receiveShadow = true;
    g.add(tower);
    const roof = cone(1.5, 2.2, 8, mats.roofRed);
    roof.position.set(sx * (width / 2 + 1.0), 7.6, 0);
    g.add(roof);
    // Zinnen
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const merlon = box(0.4, 0.5, 0.4, mats.stone);
      merlon.position.set(sx * (width / 2 + 1.0) + Math.cos(a) * 1.25, 7.0, Math.sin(a) * 1.25);
      g.add(merlon);
    }
    // Fackel
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 6, 5),
      new THREE.MeshBasicMaterial({ color: 0xff8830 })
    );
    flame.position.set(sx * (width / 2 + 1.0), 5.2, 1.3);
    g.add(flame);
  }
  // Torrahmen
  const lintel = box(width + 1.6, 0.7, 1.2, mats.stone);
  lintel.position.y = 5.2;
  g.add(lintel);
  // Torflügel (offen)
  for (const sx of [-1, 1]) {
    const door = box(width * 0.46, 4.6, 0.2, mats.wood);
    door.position.set(sx * width * 0.36, 2.4, -0.7);
    door.rotation.y = sx * 0.9;
    g.add(door);
    for (let i = 0; i < 3; i++) {
      const band = box(width * 0.44, 0.12, 0.24, mats.metal);
      band.position.set(sx * width * 0.36, 1.2 + i * 1.3, -0.7);
      band.rotation.y = sx * 0.9;
      g.add(band);
    }
  }
  g.userData.kind = 'gate';
  return g;
}

/** Stadtmauerabschnitt zwischen zwei Punkten. */
export function buildWall(from, to, height = 4.2) {
  const g = new THREE.Group();
  const mats = buildingMaterials();
  const len = Math.hypot(to.x - from.x, to.z - from.z);
  const angle = Math.atan2(to.z - from.z, to.x - from.x);
  const wall = box(len, height, 0.9, mats.stone);
  wall.position.set((from.x + to.x) / 2, height / 2, (from.z + to.z) / 2);
  wall.rotation.y = -angle;
  g.add(wall);
  // Zinnen
  const merlons = Math.floor(len / 1.5);
  for (let i = 0; i < merlons; i++) {
    const t = (i + 0.5) / merlons;
    const m = box(0.7, 0.7, 1.0, mats.stone);
    m.position.set(lerp(from.x, to.x, t), height + 0.35, lerp(from.z, to.z, t));
    m.rotation.y = -angle;
    g.add(m);
  }
  g.userData.kind = 'wall';
  return g;
}

/* =========================================================
   Stadt
   ========================================================= */

export class Town {
  constructor(scene, terrain, point, options = {}) {
    this.scene = scene;
    this.terrain = terrain;
    this.point = point;
    this.name = point.name;
    this.radius = point.radius;
    this.seed = options.seed ?? 9001;
    this.rng = makeRng(this.seed);
    this.group = new THREE.Group();
    this.group.name = 'town_' + point.id;
    scene.add(this.group);

    this.houses = [];
    this.lanterns = [];
    this.wells = [];
    this.stalls = [];
    this.signs = [];
    this.firePoints = [];

    this.build();
  }

  build() {
    const rng = this.rng;
    const { x: cx, z: cz } = this.point;
    const R = this.radius;

    // Stadtmitte: Brunnen
    const well = buildWell();
    well.position.set(cx, this.terrain.heightAt(cx, cz), cz);
    this.group.add(well);
    this.wells.push(well);
    this.firePoints.push({ x: cx + 1, z: cz + 1, kind: 'well' });

    // Marktstände rund um den Brunnen
    const stallCount = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < stallCount; i++) {
      const a = (i / stallCount) * TAU + 0.4;
      const dist = 5.5 + rng() * 2.5;
      const px = cx + Math.cos(a) * dist;
      const pz = cz + Math.sin(a) * dist;
      const stall = buildStall(rng);
      stall.position.set(px, this.terrain.heightAt(px, pz), pz);
      stall.rotation.y = -a + Math.PI;
      this.group.add(stall);
      this.stalls.push({ obj: stall, x: px, z: pz });
    }

    // Häuser in Ringen
    const rings = [
      { count: 8, radius: R * 0.55, style: 'cottage' },
      { count: 10, radius: R * 0.8, style: 'cottage' },
      { count: 6, radius: R * 1.02, style: 'manor' }
    ];
    let idx = 0;
    for (const ring of rings) {
      const jitterA = rng() * TAU;
      for (let i = 0; i < ring.count; i++) {
        const a = jitterA + (i / ring.count) * TAU + (rng() - 0.5) * 0.12;
        const dist = ring.radius + (rng() - 0.5) * 4;
        const px = cx + Math.cos(a) * dist;
        const pz = cz + Math.sin(a) * dist;

        // Straßen freihalten (Wege von der Mitte nach außen)
        const onRoad = Math.abs(((a % (TAU / ring.count)) + TAU / ring.count / 2) % (TAU / ring.count) - TAU / ring.count / 2) < 0.09;
        if (onRoad && rng() < 0.7) continue;

        let style = ring.style;
        idx++;
        if (idx === 3) style = 'smithy';
        else if (idx === 5) style = 'tavern';
        else if (idx === 7) style = 'shop';
        else if (idx === 11) style = 'manor';

        const house = buildHouse(rng, style);
        const y = this.terrain.heightAt(px, pz);
        house.position.set(px, y, pz);
        house.rotation.y = -a + Math.PI / 2 + (rng() - 0.5) * 0.16;
        this.group.add(house);
        this.houses.push({
          obj: house, x: px, z: pz, style,
          w: house.userData.house.width, d: house.userData.house.depth,
          rot: house.rotation.y, y
        });
        if (house.userData.chimney) {
          this.firePoints.push({ x: px, z: pz, kind: 'chimney', y: y + house.userData.house.height });
        }
      }
    }

    // Laternen entlang der Ringe
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + 0.2;
      const dist = R * 0.62;
      const px = cx + Math.cos(a) * dist;
      const pz = cz + Math.sin(a) * dist;
      const lantern = buildLantern();
      lantern.position.set(px, this.terrain.heightAt(px, pz), pz);
      lantern.rotation.y = -a;
      this.group.add(lantern);
      this.lanterns.push(lantern);
      const light = { x: px, z: pz, y: this.terrain.heightAt(px, pz) + 2.85 };
      lantern.userData.lightPos = light;
    }

    // Zäune am Rand
    const fenceSegments = 4;
    for (let i = 0; i < fenceSegments; i++) {
      const a0 = (i / fenceSegments) * TAU;
      const a1 = ((i + 1) / fenceSegments) * TAU;
      if (rng() < 0.35) continue;
      const from = { x: cx + Math.cos(a0) * (R + 2), z: cz + Math.sin(a0) * (R + 2) };
      const to = { x: cx + Math.cos(a1) * (R + 2), z: cz + Math.sin(a1) * (R + 2) };
      const fence = buildFence(from, to, rng);
      fence.position.y = 0;
      this.group.add(fence);
    }

    // Schild am Stadteingang
    const signPos = this.findGatePosition();
    if (signPos) {
      const sign = this.buildTownSign(this.name);
      sign.position.set(signPos.x, this.terrain.heightAt(signPos.x, signPos.z), signPos.z);
      sign.rotation.y = signPos.rot;
      this.group.add(sign);
      this.signs.push(sign);
    }
  }

  findGatePosition() {
    const { x: cx, z: cz } = this.point;
    return { x: cx, z: cz + this.radius + 1.5, rot: 0 };
  }

  buildTownSign(name) {
    const g = new THREE.Group();
    const mats = buildingMaterials();
    for (const sx of [-1, 1]) {
      const post = box(0.16, 2.6, 0.16, mats.woodDark);
      post.position.set(sx * 0.9, 1.3, 0);
      g.add(post);
    }
    const panel = box(2.1, 0.8, 0.1, mats.wood);
    panel.position.y = 2.2;
    g.add(panel);
    const plate = makeNameplate(name, { color: '#f0e0b0' });
    plate.position.set(0, 2.2, 0.1);
    plate.scale.set(1.9, 0.5, 1);
    g.add(plate);
    return g;
  }

  /**
   * Prüft, ob eine Position in einem Haus steht. Verwendet achsenparallele
   * Näherung (Hausrotation wird über Radius berücksichtigt), weil das für
   * Kollision im Spiel ausreicht und billig ist.
   */
  collides(x, z) {
    for (const h of this.houses) {
      const dx = Math.abs(x - h.x);
      const dz = Math.abs(z - h.z);
      const rx = Math.max(h.w, h.d) * 0.55;
      if (dx < rx && dz < rx) return true;
    }
    const well = this.point;
    if (Math.hypot(x - well.x, z - well.z) < 1.6) return true;
    for (const s of this.stalls) {
      if (Math.abs(x - s.x) < 1.4 && Math.abs(z - s.z) < 1.0) return true;
    }
    return false;
  }

  /** Nächstes Haus zu einer Position (für Türen, Schilder, Dialoge). */
  nearestHouse(x, z) {
    let best = null;
    let bestD = Infinity;
    for (const h of this.houses) {
      const d = Math.hypot(h.x - x, h.z - z) - Math.max(h.w, h.d) * 0.5;
      if (d < bestD) { bestD = d; best = h; }
    }
    return { house: best, distance: bestD };
  }

  /** Näheste Laterne (für Licht in der Nacht). */
  nearestLantern(x, z) {
    let best = null;
    let bestD = Infinity;
    for (const l of this.lanterns) {
      const d = Math.hypot(l.position.x - x, l.position.z - z);
      if (d < bestD) { bestD = d; best = l; }
    }
    return { lantern: best, distance: bestD };
  }

  /* ---------------------------------------------------------
     Tageszeit
     --------------------------------------------------------- */

  setNight(nightFactor) {
    this.group.traverse((obj) => {
      if (obj.userData && obj.userData.flame) {
        obj.userData.flame.material.color.setHex(nightFactor > 0.4 ? 0xffd070 : 0xffb050);
        obj.userData.flame.visible = true;
      }
    });
    // Fenster leuchten nachts
    const winMat = buildingMaterials().window;
    if (winMat) {
      winMat.emissiveIntensity = lerp(0.2, 1.6, nightFactor);
    }
  }

  update(dt, time) {
    // Flammen flackern
    for (const l of this.lanterns) {
      if (l.userData.flame) {
        const s = 0.9 + Math.sin(time * 9 + l.position.x) * 0.1 + Math.sin(time * 17) * 0.05;
        l.userData.flame.scale.setScalar(s);
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}

/* =========================================================
   Dorf-/Stadtteile je Zone
   ========================================================= */

/**
 * Erzeugt alle Städte/Lager einer Zone. Lager (camps) bekommen Zelte
 * statt Häuser.
 */
export function buildTownsForZone(scene, terrain, zone, options = {}) {
  const towns = [];
  let seed = 1000;
  for (const point of zone.points) {
    if (point.kind === 'town') {
      towns.push(new Town(scene, terrain, point, { seed: (options.seed || 0) + seed++ }));
    } else if (point.kind === 'camp') {
      towns.push(new Camp(scene, terrain, point, { seed: (options.seed || 0) + seed++ }));
    }
  }
  return towns;
}

/** Kleines Lager aus Zelten, Feuerstelle, Karren. */
export class Camp {
  constructor(scene, terrain, point, options = {}) {
    this.scene = scene;
    this.terrain = terrain;
    this.point = point;
    this.name = point.name;
    this.radius = point.radius;
    this.rng = makeRng(options.seed || 555);
    this.group = new THREE.Group();
    this.group.name = 'camp_' + point.id;
    scene.add(this.group);
    this.houses = [];
    this.lanterns = [];
    this.firePoints = [];
    this.build();
  }

  build() {
    const { x: cx, z: cz } = this.point;
    const rng = this.rng;
    const mats = buildingMaterials();

    // Feuerstelle
    const fire = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), natureMaterials().rock);
      stone.position.set(Math.cos(a) * 0.85, 0.12, Math.sin(a) * 0.85);
      fire.add(stone);
    }
    for (let i = 0; i < 5; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.0, 5), natureMaterials().bark);
      log.rotation.set(Math.PI / 2 + (rng() - 0.5) * 0.5, rng() * TAU, 0);
      log.position.y = 0.14;
      fire.add(log);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.1, 6), new THREE.MeshBasicMaterial({ color: 0xff7020, transparent: true, opacity: 0.85 }));
    flame.position.y = 0.7;
    fire.add(flame);
    fire.userData.flame = flame;
    fire.position.set(cx, this.terrain.heightAt(cx, cz), cz);
    this.group.add(fire);
    this.fire = fire;
    this.firePoints.push({ x: cx, z: cz, kind: 'campfire', y: this.terrain.heightAt(cx, cz) + 0.7 });

    // Zelte
    const tents = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < tents; i++) {
      const a = (i / tents) * TAU + 0.5;
      const dist = 4 + rng() * 2;
      const px = cx + Math.cos(a) * dist;
      const pz = cz + Math.sin(a) * dist;
      const tent = new THREE.Group();
      const cloth = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.0, 6), mats.canvas);
      cloth.position.y = 1.0;
      cloth.castShadow = true;
      tent.add(cloth);
      const entrance = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.3), mats.canvas);
      entrance.position.set(0, 0.65, 1.28);
      entrance.rotation.x = 0.3;
      tent.add(entrance);
      tent.position.set(px, this.terrain.heightAt(px, pz), pz);
      tent.rotation.y = -a + Math.PI;
      this.group.add(tent);
      this.houses.push({ obj: tent, x: px, z: pz, w: 3, d: 3, style: 'tent', rot: tent.rotation.y });
    }

    // Karren
    if (rng() < 0.8) {
      const cart = new THREE.Group();
      const bed = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.4, 1.1), mats.wood);
      bed.position.y = 0.6;
      cart.add(bed);
      for (const sx of [-1, 1]) {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.09, 6, 12), mats.woodDark);
        wheel.rotation.y = Math.PI / 2;
        wheel.position.set(sx * 0.8, 0.42, 0.6);
        cart.add(wheel);
      }
      const px = cx - 5, pz = cz + 3;
      cart.position.set(px, this.terrain.heightAt(px, pz), pz);
      cart.rotation.y = rng() * TAU;
      this.group.add(cart);
    }

    // Laterne
    const lantern = buildLantern();
    const lx = cx + 3, lz = cz - 3;
    lantern.position.set(lx, this.terrain.heightAt(lx, lz), lz);
    this.group.add(lantern);
    this.lanterns.push(lantern);
  }

  collides(x, z) {
    for (const h of this.houses) {
      if (Math.abs(x - h.x) < 1.5 && Math.abs(z - h.z) < 1.5) return true;
    }
    if (Math.hypot(x - this.point.x, z - this.point.z) < 1.2) return true;
    return false;
  }

  nearestHouse(x, z) {
    let best = null;
    let bestD = Infinity;
    for (const h of this.houses) {
      const d = Math.hypot(h.x - x, h.z - z);
      if (d < bestD) { bestD = d; best = h; }
    }
    return { house: best, distance: bestD };
  }

  nearestLantern(x, z) {
    let best = null;
    let bestD = Infinity;
    for (const l of this.lanterns) {
      const d = dist(l.position, { x, z });
      if (d < bestD) { bestD = d; best = l; }
    }
    return { lantern: best, distance: bestD };
  }

  setNight(f) {
    if (this.fire && this.fire.userData.flame) {
      this.fire.userData.flame.material.color.setHex(f > 0.3 ? 0xff8030 : 0xff6010);
    }
  }

  update(dt, time) {
    if (this.fire && this.fire.userData.flame) {
      const s = 0.9 + Math.sin(time * 8) * 0.12;
      this.fire.userData.flame.scale.set(s, 1 + Math.sin(time * 11) * 0.14, s);
    }
    for (const l of this.lanterns) {
      if (l.userData.flame) {
        l.userData.flame.scale.setScalar(0.9 + Math.sin(time * 9 + l.position.x) * 0.1);
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
  }
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
