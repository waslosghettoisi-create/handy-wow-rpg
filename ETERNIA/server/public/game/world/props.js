/**
 * ETERNIA · game/world/props.js
 *
 * Vegetation und Landschaftsdekoration: Bäume, Sträucher, Felsen, Gras,
 * Blumen, Pilze, Baumstümpfe, Wegekreuze, Zäune.
 *
 * Wichtig für Geschwindigkeit: Alles wird **instanziert** (`InstancedMesh`).
 * 600 Bäume sind damit ein einziger Zeichenaufruf statt 600. Die Positionen
 * entstehen deterministisch aus dem Zonen-Seed, damit die Welt bei jedem
 * Laden gleich aussieht.
 *
 * Ausnahme: Sammelknoten (Erz, Kräuter, Häute, Essenzen) sind einzelne
 * Objekte, weil sie anklickbar sind und einen Zustand haben (abgebaut / reif).
 */
import * as THREE from '../vendor/three.js';
import { natureMaterials } from '../engine/materials.js';
import { clamp, lerp, smoothstep, makeRng, TAU, noise2d } from '../engine/math.js';
import { ITEMS } from '../data/items.js';

/* =========================================================
   Bäume
   ========================================================= */

function treeGeometry(type, rng) {
  const g = new THREE.Group();

  if (type === 'pine' || type === 'fir') {
    const h = 5 + rng() * 5;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, h * 0.5, 6),
      natureMaterials().bark);
    trunk.position.y = h * 0.25;
    g.add(trunk);
    const layers = 3 + Math.floor(rng() * 2);
    for (let i = 0; i < layers; i++) {
      const t = i / layers;
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(1.6 * (1 - t * 0.6), h * 0.42, 7),
        natureMaterials().pine
      );
      cone.position.y = h * (0.42 + t * 0.32);
      g.add(cone);
    }
  } else if (type === 'willow') {
    const h = 4.5 + rng() * 3;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, h, 6), natureMaterials().bark);
    trunk.position.y = h * 0.5;
    trunk.rotation.z = (rng() - 0.5) * 0.16;
    g.add(trunk);
    for (let i = 0; i < 5; i++) {
      const blob = new THREE.Mesh(new THREE.SphereGeometry(1.3 + rng() * 0.6, 7, 5), natureMaterials().leafDark);
      blob.position.set((rng() - 0.5) * 2.4, h * 0.9 + (rng() - 0.5) * 1.2, (rng() - 0.5) * 2.4);
      blob.scale.y = 1.4;
      g.add(blob);
    }
  } else if (type === 'dead' || type === 'charred') {
    const h = 3.5 + rng() * 3;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.3, h, 5),
      type === 'charred' ? natureMaterials().rock : natureMaterials().stump);
    trunk.position.y = h * 0.5;
    g.add(trunk);
    for (let i = 0; i < 3; i++) {
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.1, 1.4 + rng(), 4),
        type === 'charred' ? natureMaterials().rock : natureMaterials().stump);
      branch.position.set((rng() - 0.5) * 0.4, h * (0.6 + rng() * 0.3), 0);
      branch.rotation.z = (rng() - 0.5) * 1.8;
      branch.rotation.x = (rng() - 0.5) * 1.2;
      g.add(branch);
    }
  } else if (type === 'palm') {
    const h = 5 + rng() * 3;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, h, 6), natureMaterials().bark);
    trunk.position.y = h * 0.5;
    trunk.rotation.z = (rng() - 0.5) * 0.24;
    g.add(trunk);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.6, 4), natureMaterials().leaf);
      leaf.position.set(Math.cos(a) * 1.1, h - 0.2, Math.sin(a) * 1.1);
      leaf.rotation.set(Math.PI / 2.4, a, 0);
      g.add(leaf);
    }
  } else {
    // oak / birch / apple
    const h = 4 + rng() * 4;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, h, 6),
      type === 'birch' ? natureMaterials().snow : natureMaterials().bark);
    trunk.position.y = h * 0.5;
    g.add(trunk);
    const leafMat = type === 'apple' ? natureMaterials().leafAutumn : natureMaterials().leaf;
    const blobs = 3 + Math.floor(rng() * 2);
    for (let i = 0; i < blobs; i++) {
      const r = 1.2 + rng() * 0.9;
      const blob = new THREE.Mesh(new THREE.SphereGeometry(r, 7, 5), i % 2 === 0 ? leafMat : natureMaterials().leafDark);
      blob.position.set((rng() - 0.5) * 2, h * 0.82 + (rng() - 0.4) * 1.6, (rng() - 0.5) * 2);
      g.add(blob);
    }
    if (type === 'apple') {
      for (let i = 0; i < 5; i++) {
        const apple = new THREE.Mesh(new THREE.SphereGeometry(0.1, 5, 4), natureMaterials().mushroom);
        apple.position.set((rng() - 0.5) * 2, h * 0.8 + (rng() - 0.5) * 1.4, (rng() - 0.5) * 2);
        g.add(apple);
      }
    }
  }
  return g;
}

/* =========================================================
   Instanzen-Hilfe
   ========================================================= */

/**
 * Baut aus einer Gruppe ein einziges InstancedMesh je Material.
 * Rückgabe: Array von InstancedMesh, die zusammengehören.
 */
function groupToInstances(group, transforms, castShadow = true) {
  const byMaterial = new Map();
  group.traverse((obj) => {
    if (!obj.isMesh) return;
    // Welten-Transformation innerhalb der Vorlage festhalten
    obj.updateMatrixWorld(true);
    const key = obj.material.uuid;
    if (!byMaterial.has(key)) byMaterial.set(key, { material: obj.material, parts: [] });
    byMaterial.get(key).parts.push({
      geometry: obj.geometry,
      matrix: obj.matrixWorld.clone()
    });
  });

  const meshes = [];
  for (const { material, parts } of byMaterial.values()) {
    for (const part of parts) {
      const inst = new THREE.InstancedMesh(part.geometry, material, transforms.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = false;
      inst.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const m = new THREE.Matrix4();
      const local = new THREE.Matrix4();
      transforms.forEach((t, i) => {
        local.makeRotationY(t.rot || 0);
        local.setPosition(t.x, t.y ?? 0, t.z);
        m.multiplyMatrices(local, part.matrix);
        if (t.scale !== 1 && t.scale !== undefined) {
          const s = new THREE.Matrix4().makeScale(t.scale, t.scale, t.scale);
          m.multiply(s);
        }
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.frustumCulled = false;
      meshes.push(inst);
    }
  }
  return meshes;
}

/* =========================================================
   Prop-Bauer
   ========================================================= */

export class PropField {
  constructor(scene, terrain, zone, options = {}) {
    this.scene = scene;
    this.terrain = terrain;
    this.zone = zone;
    this.biome = options.biome || null;
    this.seed = options.seed ?? 4711;
    this.group = new THREE.Group();
    this.group.name = 'props';
    scene.add(this.group);
    this.meshes = [];
    this.animatedTrees = [];
    this.nodeObjects = new Map();
  }

  /**
   * Streut Objekte über die Zone nach Zufallsregeln. Hindernisse:
   *  - zu steil
   *  - im Wasser
   *  - auf einem Weg
   *  - in einer Stadt
   *  - zu nah an einem anderen Objekt (Mindestabstand)
   */
  scatter({ count, types, minScale = 0.8, maxScale = 1.3, minSpacing = 2.4, avoidPaths = true, avoidTowns = true, maxSlope = 0.9, seedOffset = 0 }) {
    const rng = makeRng(this.seed + seedOffset);
    const transforms = [];
    const placed = [];
    const biome = this.biome;
    const b = this.zone.bounds;
    let attempts = 0;
    const maxAttempts = count * 30;

    while (transforms.length < count && attempts < maxAttempts) {
      attempts++;
      const x = lerp(b.minX, b.maxX, rng());
      const z = lerp(b.minZ, b.maxZ, rng());
      if (this._blocked(x, z, { avoidPaths, avoidTowns, maxSlope })) continue;
      let tooClose = false;
      for (const p of placed) {
        if (Math.hypot(p.x - x, p.z - z) < minSpacing) { tooClose = true; break; }
      }
      if (tooClose) continue;
      const y = this.terrain.heightAt(x, z);
      const scale = lerp(minScale, maxScale, rng());
      transforms.push({ x, y, z, rot: rng() * TAU, scale });
      placed.push({ x, z });
    }

    if (!transforms.length) return 0;
    const type = types[Math.floor(rng() * types.length)];
    const template = treeGeometry(type, rng);
    const instanced = groupToInstances(template, transforms);
    for (const m of instanced) {
      this.group.add(m);
      this.meshes.push(m);
    }
    this.animatedTrees.push({ type, transforms });
    return transforms.length;
  }

  _blocked(x, z, opts = {}) {
    if (this.terrain.isWater(x, z)) return true;
    if (this.terrain.slopeAt(x, z) > (opts.maxSlope ?? 0.9)) return true;
    if (opts.avoidPaths !== false && this.terrain.pathDistance(x, z) < 3.6) return true;
    if (opts.avoidTowns !== false) {
      for (const p of this.zone.points) {
        if (p.kind === 'town' && Math.hypot(p.x - x, p.z - z) < p.radius + 4) return true;
      }
    }
    return false;
  }

  /** Grasbüschel als gekreuzte Ebenen (zwei Quads je Büschel). */
  scatterGrass({ count = 3000, height = 0.42 } = {}) {
    const rng = makeRng(this.seed + 99);
    const b = this.zone.bounds;
    const bladeGeo = new THREE.PlaneGeometry(0.9, height);
    bladeGeo.translate(0, height / 2, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5f7a3c, roughness: 1, side: THREE.DoubleSide,
      transparent: true, alphaTest: 0.35, depthWrite: true
    });
    // Einfache Grasdrawing über Vertexfarben statt Textur spart Texturen
    const inst = new THREE.InstancedMesh(bladeGeo, mat, count * 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    let n = 0;
    let attempts = 0;
    while (n < count * 2 && attempts < count * 12) {
      attempts++;
      const x = lerp(b.minX, b.maxX, rng());
      const z = lerp(b.minZ, b.maxZ, rng());
      if (this._blocked(x, z, { avoidPaths: true, avoidTowns: true, maxSlope: 0.6 })) continue;
      const y = this.terrain.heightAt(x, z);
      const s = 0.6 + rng() * 0.9;
      for (let k = 0; k < 2; k++) {
        pos.set(x + (rng() - 0.5) * 0.4, y, z + (rng() - 0.5) * 0.4);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI);
        scl.set(s, s * (0.7 + rng() * 0.6), s);
        m.compose(pos, q, scl);
        inst.setMatrixAt(n++, m);
        if (n >= count * 2) break;
      }
    }
    inst.count = n;
    inst.instanceMatrix.needsUpdate = true;
    inst.frustumCulled = false;
    inst.receiveShadow = false;
    this.group.add(inst);
    this.meshes.push(inst);
    this.grass = inst;
    return n;
  }

  /** Felsen: unregelmäßige Polyeder, teils mit Moos. */
  scatterRocks({ count = 60, sizeRange = [0.6, 2.4], withMoss = 0.4 } = {}) {
    const rng = makeRng(this.seed + 55);
    const b = this.zone.bounds;
    const geoBase = new THREE.DodecahedronGeometry(1, 0);
    const transforms = [];
    let attempts = 0;
    while (transforms.length < count && attempts < count * 25) {
      attempts++;
      const x = lerp(b.minX, b.maxX, rng());
      const z = lerp(b.minZ, b.maxZ, rng());
      if (this.terrain.isWater(x, z)) continue;
      const y = this.terrain.heightAt(x, z);
      transforms.push({ x, y: y + 0.2, z, rot: rng() * TAU, scale: lerp(sizeRange[0], sizeRange[1], rng()) });
    }
    if (!transforms.length) return 0;
    const mat = rng() < withMoss ? natureMaterials().rockMoss : natureMaterials().rock;
    const inst = new THREE.InstancedMesh(geoBase, mat, transforms.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    transforms.forEach((t, i) => {
      e.set(rng() * 0.4, t.rot, rng() * 0.4);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.scale, t.scale * (0.6 + rng() * 0.5), t.scale));
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
    this.meshes.push(inst);
    return transforms.length;
  }

  /** Blumen und Pilze als farbige Punkte (billig, aber wirkt). */
  scatterFlowers({ count = 400, colors = [0xc8a2d8, 0xe0d060, 0xe07070, 0xa0d0f0] } = {}) {
    const rng = makeRng(this.seed + 77);
    const b = this.zone.bounds;
    const geo = new THREE.SphereGeometry(0.09, 4, 3);
    const mats = colors.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
    const groups = colors.map(() => []);
    let attempts = 0;
    let total = 0;
    while (total < count && attempts < count * 20) {
      attempts++;
      const x = lerp(b.minX, b.maxX, rng());
      const z = lerp(b.minZ, b.maxZ, rng());
      if (this._blocked(x, z, { maxSlope: 0.6 })) continue;
      const y = this.terrain.heightAt(x, z);
      const ci = Math.floor(rng() * colors.length);
      groups[ci].push({ x, y: y + 0.12, z, scale: 0.8 + rng() * 0.8 });
      total++;
    }
    groups.forEach((items, i) => {
      if (!items.length) return;
      const inst = new THREE.InstancedMesh(geo, mats[i], items.length);
      const m = new THREE.Matrix4();
      items.forEach((t, k) => {
        m.makeTranslation(t.x, t.y, t.z);
        m.scale(new THREE.Vector3(t.scale, t.scale, t.scale));
        inst.setMatrixAt(k, m);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.frustumCulled = false;
      this.group.add(inst);
      this.meshes.push(inst);
    });
    return total;
  }

  /** Baumstümpfe als Wegmarken (nach Rodung). */
  scatterStumps({ count = 18 } = {}) {
    const rng = makeRng(this.seed + 21);
    const b = this.zone.bounds;
    const geo = new THREE.CylinderGeometry(0.34, 0.44, 0.5, 7);
    const transforms = [];
    let attempts = 0;
    while (transforms.length < count && attempts < count * 25) {
      attempts++;
      const x = lerp(b.minX, b.maxX, rng());
      const z = lerp(b.minZ, b.maxZ, rng());
      if (this._blocked(x, z, { maxSlope: 0.5 })) continue;
      transforms.push({ x, y: this.terrain.heightAt(x, z) + 0.2, z, rot: rng() * TAU, scale: 0.8 + rng() * 0.6 });
    }
    if (!transforms.length) return 0;
    const inst = new THREE.InstancedMesh(geo, natureMaterials().stump, transforms.length);
    const m = new THREE.Matrix4();
    transforms.forEach((t, i) => {
      m.makeRotationY(t.rot);
      m.setPosition(t.x, t.y, t.z);
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = true;
    inst.instanceMatrix.needsUpdate = true;
    inst.frustumCulled = false;
    this.group.add(inst);
    this.meshes.push(inst);
    return transforms.length;
  }

  /* ---------------------------------------------------------
     Sammelknoten
     --------------------------------------------------------- */

  /**
   * Erzeugt sichtbare Sammelknoten (Erzadern, Kräuter, Häute, Essenzen) aus
   * den Zonendaten. Jeder Knoten ist anklickbar und hat einen Zustand.
   */
  buildResourceNodes(resources, onInteract) {
    const group = new THREE.Group();
    group.name = 'resources';
    this.group.add(group);

    for (const node of resources) {
      const obj = buildResourceNode(node);
      if (!obj) continue;
      const y = this.terrain.heightAt(node.x, node.z);
      obj.position.set(node.x, y, node.z);
      obj.userData = { kind: 'resource', nodeId: node.id, type: node.type, tier: node.tier };
      obj.traverse(o => { o.userData.clickTarget = obj; });
      group.add(obj);
      this.nodeObjects.set(node.id, obj);
    }
    this.resourceGroup = group;
    return group;
  }

  setNodeState(nodeId, state) {
    const obj = this.nodeObjects.get(nodeId);
    if (!obj) return;
    const depleted = state === 'depleted';
    obj.visible = !depleted;
    if (depleted && obj.userData.glow) obj.userData.glow.visible = false;
  }

  /* ---------------------------------------------------------
     Atmosphäre / Animation
     --------------------------------------------------------- */

  update(dt, time) {
    // Bäume wiegen sich: Instanzmatrizen neu schreiben wäre teuer, deshalb
    // nur bei wenigen Bäumen in Kameranähe — hier als günstige Alternative
    // über eine gemeinsame Rotationswelle auf den Grasinstanzen.
    if (this.grass) {
      this.grass.rotation.y = Math.sin(time * 0.1) * 0.001;
    }
    // Glut der Knoten pulsieren
    if (this.resourceGroup) {
      const pulse = 0.8 + Math.sin(time * 2.4) * 0.2;
      this.resourceGroup.traverse((o) => {
        if (o.userData && o.userData.glow && o.userData.glow.material) {
          o.userData.glow.material.opacity = pulse * 0.6;
        }
      });
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const m of this.meshes) {
      m.geometry.dispose();
      if (Array.isArray(m.material)) m.material.forEach(x => x.dispose());
      else m.material.dispose();
    }
    this.meshes = [];
  }
}

/* =========================================================
   Einzelne Sammelknoten
   ========================================================= */

const NODE_LOOKS = {
  ore_copper: { color: 0xa06a3a, shape: 'rock', glow: 0xffb060 },
  ore_iron: { color: 0x9aa0a8, shape: 'rock', glow: 0xc8d0e0 },
  ore_mithril: { color: 0x6ab0d8, shape: 'rock', glow: 0xa8e8ff },
  ore_obsidian: { color: 0x2a2a30, shape: 'rock', glow: 0x8a4aff },
  herb_silberblatt: { color: 0xb8d8a0, shape: 'herb', glow: 0xd8ffd0 },
  herb_mondblute: { color: 0xa8b8ff, shape: 'herb', glow: 0xd0e0ff },
  herb_schattendorn: { color: 0x6a4a7a, shape: 'herb', glow: 0xa060d0 },
  herb_sternenwurz: { color: 0xe0d080, shape: 'herb', glow: 0xfff0a0 },
  hide_leicht: { color: 0x8a6a4a, shape: 'hide', glow: 0xc09060 },
  hide_schwer: { color: 0x7a5a3a, shape: 'hide', glow: 0xb08050 },
  hide_phantom: { color: 0x8a7ab0, shape: 'hide', glow: 0xc0a8ff },
  hide_drache: { color: 0xa04a3a, shape: 'hide', glow: 0xff8060 },
  essenz_gering: { color: 0x60a0d8, shape: 'crystal', glow: 0x90d0ff },
  essenz_mächtig: { color: 0x4080d8, shape: 'crystal', glow: 0x60b0ff },
  essenz_ewig: { color: 0x70d0e0, shape: 'crystal', glow: 0xa0f0ff }
};

function buildResourceNode(node) {
  const look = NODE_LOOKS[node.type] || { color: 0x888888, shape: 'rock', glow: 0xffffff };
  const g = new THREE.Group();
  const item = ITEMS[node.type];

  if (look.shape === 'rock') {
    const rockMat = new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.9, flatShading: true });
    for (let i = 0; i < 3; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 + i * 0.1, 0), rockMat);
      rock.position.set((i - 1) * 0.36, 0.2 + i * 0.06, (i % 2) * 0.18);
      rock.rotation.set(Math.random(), Math.random(), Math.random());
      rock.castShadow = true;
      g.add(rock);
    }
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 6, 5),
      new THREE.MeshBasicMaterial({ color: look.glow, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    glow.position.y = 0.5;
    g.add(glow);
    g.userData.glow = glow;
  } else if (look.shape === 'herb') {
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x4a6a3a, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.9, side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.5, 4), stemMat);
      stem.position.set(Math.cos(a) * 0.12, 0.25, Math.sin(a) * 0.12);
      stem.rotation.z = Math.cos(a) * 0.24;
      g.add(stem);
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.34), leafMat);
      leaf.position.set(Math.cos(a) * 0.2, 0.5, Math.sin(a) * 0.2);
      leaf.rotation.set(-0.5, a, 0.3);
      g.add(leaf);
    }
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 6, 5),
      new THREE.MeshBasicMaterial({ color: look.glow, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    glow.position.y = 0.56;
    g.add(glow);
    g.userData.glow = glow;
  } else if (look.shape === 'hide') {
    // Pelzrest / Kadaver eines Kleintiers
    const fur = new THREE.MeshStandardMaterial({ color: look.color, roughness: 1, flatShading: true });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 7, 5), fur);
    body.scale.set(1, 0.45, 1.5);
    body.position.y = 0.14;
    g.add(body);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.07, 0.7, 4), fur);
    tail.position.set(0.1, 0.12, -0.55);
    tail.rotation.x = 1.2;
    g.add(tail);
  } else if (look.shape === 'crystal') {
    const crystalMat = new THREE.MeshStandardMaterial({
      color: look.color, emissive: look.glow, emissiveIntensity: 0.8,
      roughness: 0.2, metalness: 0.3, transparent: true, opacity: 0.9
    });
    for (let i = 0; i < 3; i++) {
      const cry = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7 + i * 0.2, 5), crystalMat);
      cry.position.set((i - 1) * 0.22, 0.32 + i * 0.08, (i % 2) * 0.12);
      cry.rotation.set((Math.random() - 0.5) * 0.4, Math.random() * TAU, (Math.random() - 0.5) * 0.4);
      cry.castShadow = true;
      g.add(cry);
    }
    g.userData.glow = g.children[0];
  }

  g.userData.type = node.type;
  g.userData.tier = node.tier;
  g.userData.itemName = item?.name || node.type;
  return g;
}

/* =========================================================
   Standarddekor pro Biom
   ========================================================= */

export function decorateZone(scene, terrain, zone, biome, seed = 4711) {
  const field = new PropField(scene, terrain, zone, { biome, seed });
  const b = zone.bounds;
  const area = (b.maxX - b.minX) * (b.maxZ - b.minZ);
  const density = biome.treeDensity;
  const m2 = Math.min(area, 240 * 240);

  // Bäume nach Typ gruppiert
  const types = biome.treeTypes;
  if (types.length) {
    const treeCount = Math.round((m2 / 1200) * density * 10);
    for (let i = 0; i < types.length; i++) {
      const perType = Math.round(treeCount / types.length);
      if (perType > 0) {
        field.scatter({
          count: perType, types: [types[i]], minSpacing: 4.2,
          minScale: 0.75, maxScale: 1.35, seedOffset: i * 31
        });
      }
    }
  }

  const rockCount = Math.round((m2 / 2600) * (biome.rockDensity * 6 + 0.4));
  if (rockCount > 0) field.scatterRocks({ count: rockCount, sizeRange: [0.5, biome.rockDensity > 0.4 ? 3.2 : 1.6] });

  const grassCount = Math.round((m2 / 60) * biome.grassDensity);
  if (grassCount > 0) field.scatterGrass({ count: Math.min(grassCount, 5200), height: 0.42 });

  if (biome.grassDensity > 0.2) field.scatterFlowers({ count: Math.round(m2 / 120) });

  if (biome.id === 'forest' || biome.id === 'ashland') field.scatterStumps({ count: 16 });

  return field;
}
