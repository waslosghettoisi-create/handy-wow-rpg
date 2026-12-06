/**
 * ETERNIA · game/world/terrain.js
 *
 * Gelände als Höhenfeld. Die Startzone (Ashenfall) ist eine 132 × 132 m
 * große Fläche, die in Kacheln von 4 m aufgeteilt wird (33 × 33 Stützpunkte).
 *
 * Wichtig: Das Höhenfeld ist deterministisch (Seed pro Zone), damit
 * Figuren, Bäume und Wege immer auf demselben Boden stehen. Die Höhe wird
 * aus mehreren Rauschschichten gebildet und dann geglättet, damit es keine
 * Nadeln gibt, in denen Figuren stecken bleiben.
 *
 * Zusätzlich:
 *  - Biomfarben pro Vertex (Gras, Erde, Fels, Sand, Schnee, Asche)
 *  - Wege als Farbstreifen und leichte Absenkung
 *  - Wasserflächen als eigene Ebene mit Wellen
 *  - Abfragen: heightAt(x, z), slopeAt(x, z), isWater(x, z)
 */
import * as THREE from '../vendor/three.js';
import { BIOMES, ZONES, biomeOf } from '../data/zones.js';
import { terrainMaterials } from '../engine/materials.js';
import { clamp, lerp, smoothstep, noise2d, fbm2d, makeRng, TAU } from '../engine/math.js';

/** Auflösung: ein Stützpunkt alle 2 m. 132 m → 67 × 67 Punkte. */
export const CELL = 2;

export class Terrain {
  /**
   * @param {THREE.Scene} scene
   * @param {object} zone Eintrag aus data/zones.js
   * @param {object} options
   */
  constructor(scene, zone, options = {}) {
    this.scene = scene;
    this.zone = zone;
    this.biome = biomeOf(zone);
    this.seed = options.seed ?? 1337;
    this.cell = options.cell ?? CELL;
    this.padding = options.padding ?? 40;

    const b = zone.bounds;
    this.minX = b.minX - this.padding;
    this.maxX = b.maxX + this.padding;
    this.minZ = b.minZ - this.padding;
    this.maxZ = b.maxZ + this.padding;
    this.width = this.maxX - this.minX;
    this.depth = this.maxZ - this.minZ;

    this.cols = Math.ceil(this.width / this.cell) + 1;
    this.rows = Math.ceil(this.depth / this.cell) + 1;

    this.heights = new Float32Array(this.cols * this.rows);
    this.normals = new Float32Array(this.cols * this.rows * 3);
    this.waterLevel = this.biome.waterLevel;

    this.paths = options.paths || [];
    this.flattenSpots = options.flattenSpots || [];
    this.bumps = options.bumps || [];

    this.generateHeights();
    this.buildMesh();
    if (options.water !== false) this.buildWater();
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    if (this.water) this.group.add(this.water);
    scene.add(this.group);
  }

  /* ---------------------------------------------------------
     Höhenfeld
     --------------------------------------------------------- */

  generateHeights() {
    const rng = makeRng(this.seed);
    const hill = this.biome.hilliness;
    const noiseOffset = rng() * 100;

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const x = this.minX + c * this.cell;
        const z = this.minZ + r * this.cell;

        // Große Form (Hügel / Berge)
        const big = fbm2d(x / 90 + noiseOffset, z / 90, { octaves: 3, seed: this.seed });
        // Mittlere Form
        const mid = fbm2d(x / 34, z / 34, { octaves: 3, seed: this.seed + 7 });
        // Feine Störung
        const fine = noise2d(x / 9, z / 9, this.seed + 13) * 0.5;

        let h = (big * 0.62 + mid * 0.3 + fine * 0.08) * hill;

        // Randabfall: außerhalb der Zone absenken, damit die Kante nicht
        // als Wand in der Landschaft steht.
        const edge = Math.min(x - this.minX, this.maxX - x, z - this.minZ, this.maxZ - z);
        const edgeFade = smoothstep(0, this.padding * 0.9, edge);
        h *= 0.35 + edgeFade * 0.65;

        this.heights[r * this.cols + c] = h;
      }
    }

    // Flache Stellen (Städte, Arenen)
    for (const spot of this.flattenSpots) {
      this.flatten(spot.x, spot.z, spot.radius, spot.height ?? 0);
    }

    // Wege: leicht absenken und glätten
    for (const path of this.paths) {
      this.carvePath(path);
    }

    // Aufgeschüttete Hügel (Ruinen, Grabhügel)
    for (const bump of this.bumps) {
      this.raise(bump.x, bump.z, bump.radius, bump.height);
    }

    // Glättung (3 Durchläufe, 3×3-Kern) — verhindert Nadeln
    this.smooth(3);
    this.computeNormals();
  }

  flatten(cx, cz, radius, target) {
    const r0 = Math.max(0, Math.floor((cz - radius - this.minZ) / this.cell));
    const r1 = Math.min(this.rows - 1, Math.ceil((cz + radius - this.minZ) / this.cell));
    const c0 = Math.max(0, Math.floor((cx - radius - this.minX) / this.cell));
    const c1 = Math.min(this.cols - 1, Math.ceil((cx + radius - this.minX) / this.cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = this.minX + c * this.cell;
        const z = this.minZ + r * this.cell;
        const d = Math.hypot(x - cx, z - cz);
        if (d > radius) continue;
        const w = 1 - smoothstep(radius * 0.6, radius, d);
        const idx = r * this.cols + c;
        this.heights[idx] = lerp(this.heights[idx], target, w);
      }
    }
  }

  raise(cx, cz, radius, height) {
    const r0 = Math.max(0, Math.floor((cz - radius - this.minZ) / this.cell));
    const r1 = Math.min(this.rows - 1, Math.ceil((cz + radius - this.minZ) / this.cell));
    const c0 = Math.max(0, Math.floor((cx - radius - this.minX) / this.cell));
    const c1 = Math.min(this.cols - 1, Math.ceil((cx + radius - this.minX) / this.cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = this.minX + c * this.cell;
        const z = this.minZ + r * this.cell;
        const d = Math.hypot(x - cx, z - cz);
        if (d > radius) continue;
        const w = Math.pow(1 - d / radius, 1.6);
        this.heights[r * this.cols + c] += height * w;
      }
    }
  }

  carvePath(points) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.ceil(segLen / (this.cell * 0.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = lerp(a.x, b.x, t);
        const z = lerp(a.z, b.z, t);
        this.flatten(x, z, 3.4, this.heightRaw(x, z) - 0.12);
      }
    }
  }

  heightRaw(x, z) {
    const c = (x - this.minX) / this.cell;
    const r = (z - this.minZ) / this.cell;
    const c0 = Math.floor(c);
    const r0 = Math.floor(r);
    const fx = c - c0;
    const fz = r - r0;
    const h = (cc, rr) => {
      const ci = clamp(cc, 0, this.cols - 1);
      const ri = clamp(rr, 0, this.rows - 1);
      return this.heights[ri * this.cols + ci];
    };
    const h00 = h(c0, r0);
    const h10 = h(c0 + 1, r0);
    const h01 = h(c0, r0 + 1);
    const h11 = h(c0 + 1, r0 + 1);
    return lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz);
  }

  smooth(iterations = 2) {
    const tmp = new Float32Array(this.heights.length);
    for (let it = 0; it < iterations; it++) {
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          let sum = 0;
          let n = 0;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const rr = r + dr;
              const cc = c + dc;
              if (rr < 0 || rr >= this.rows || cc < 0 || cc >= this.cols) continue;
              sum += this.heights[rr * this.cols + cc];
              n++;
            }
          }
          tmp[r * this.cols + c] = sum / n;
        }
      }
      this.heights.set(tmp);
    }
  }

  computeNormals() {
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        const hL = this.heights[r * this.cols + Math.max(0, c - 1)];
        const hR = this.heights[r * this.cols + Math.min(this.cols - 1, c + 1)];
        const hD = this.heights[Math.max(0, r - 1) * this.cols + c];
        const hU = this.heights[Math.min(this.rows - 1, r + 1) * this.cols + c];
        const n = new THREE.Vector3(hL - hR, 2 * this.cell, hD - hU).normalize();
        this.normals[i * 3] = n.x;
        this.normals[i * 3 + 1] = n.y;
        this.normals[i * 3 + 2] = n.z;
      }
    }
  }

  /* ---------------------------------------------------------
     Netz aufbauen
     --------------------------------------------------------- */

  buildMesh() {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(this.cols * this.rows * 3);
    const uvs = new Float32Array(this.cols * this.rows * 2);
    const colors = new Float32Array(this.cols * this.rows * 3);

    const groundColors = this.biome.ground.map(h => new THREE.Color(h));
    const accent = new THREE.Color(this.biome.accent);
    const tmpColor = new THREE.Color();

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        const x = this.minX + c * this.cell;
        const z = this.minZ + r * this.cell;
        const y = this.heights[i];

        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;

        uvs[i * 2] = (x - this.minX) / 8;
        uvs[i * 2 + 1] = (z - this.minZ) / 8;

        // Farbe: Höhe und Rauschen mischen, Wege und Ufer hervorheben
        const n = fbm2d(x / 22, z / 22, { octaves: 2, seed: this.seed + 3 });
        const t = clamp(n * 0.5 + 0.5, 0, 1);
        tmpColor.copy(groundColors[0]).lerp(groundColors[1], t);
        tmpColor.lerp(groundColors[2], clamp((y - 1) / 10, 0, 1) * 0.6);

        // Steilheit → Fels
        const nIdx = i * 3;
        const slope = 1 - this.normals[nIdx + 1];
        if (slope > 0.32) tmpColor.lerp(accent, clamp((slope - 0.32) * 2.2, 0, 0.7));

        // Wege (Nähe zu Wegpunkten) färben sandig
        const pathDist = this.pathDistance(x, z);
        if (pathDist < 3.0) {
          const w = 1 - smoothstep(1.2, 3.0, pathDist);
          tmpColor.lerp(new THREE.Color('#7a6a52'), w * 0.85);
        }

        // Ufer
        if (y < this.waterLevel + 1.2) {
          tmpColor.lerp(new THREE.Color('#5a5240'), 0.35);
        }

        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
    }

    const indices = [];
    for (let r = 0; r < this.rows - 1; r++) {
      for (let c = 0; c < this.cols - 1; c++) {
        const a = r * this.cols + c;
        const b = a + 1;
        const cc = a + this.cols;
        const d = cc + 1;
        indices.push(a, cc, b);
        indices.push(b, cc, d);
      }
    }

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();

    const mats = terrainMaterials();
    const baseMat = mats.grass.clone();
    baseMat.vertexColors = true;
    baseMat.normalMap = null;
    baseMat.roughness = 1;
    this.material = baseMat;

    this.mesh = new THREE.Mesh(geo, baseMat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.name = 'terrain';
    this.geometry = geo;
  }

  buildWater() {
    const geo = new THREE.PlaneGeometry(this.width, this.depth, 40, 40);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x4a7ea8, transparent: true, opacity: 0.72,
      roughness: 0.15, metalness: 0.4, side: THREE.DoubleSide
    });
    this.water = new THREE.Mesh(geo, mat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set((this.minX + this.maxX) / 2, this.waterLevel, (this.minZ + this.maxZ) / 2);
    this.water.receiveShadow = false;
    this.waterBase = geo.attributes.position.array.slice();
    this.waterMat = mat;
  }

  /* ---------------------------------------------------------
     Abfragen
     --------------------------------------------------------- */

  heightAt(x, z) {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) {
      return this.heightClamped(x, z);
    }
    return this.heightRaw(x, z);
  }

  heightClamped(x, z) {
    const cx = clamp(x, this.minX, this.maxX - 0.01);
    const cz = clamp(z, this.minZ, this.maxZ - 0.01);
    return this.heightRaw(cx, cz);
  }

  /** Steigung 0..1 (1 = senkrechte Wand). */
  slopeAt(x, z) {
    const d = 1.2;
    const hL = this.heightAt(x - d, z);
    const hR = this.heightAt(x + d, z);
    const hD = this.heightAt(x, z - d);
    const hU = this.heightAt(x, z + d);
    const dx = (hR - hL) / (2 * d);
    const dz = (hU - hD) / (2 * d);
    return Math.sqrt(dx * dx + dz * dz);
  }

  isWater(x, z) {
    return this.heightAt(x, z) < this.waterLevel;
  }

  isSteep(x, z, threshold = 0.85) {
    return this.slopeAt(x, z) > threshold;
  }

  /** Kürzeste Entfernung zu einem Weg (für Färbung und Deko-Verzicht). */
  pathDistance(x, z) {
    let best = Infinity;
    for (const path of this.paths) {
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const d = distToSeg(x, z, a.x, a.z, b.x, b.z);
        if (d < best) best = d;
      }
    }
    return best;
  }

  /** Senkrechte Ausrichtung an die Fläche (für Figuren auf Hängen). */
  alignToGround(obj, x, z, factor = 1) {
    const d = 1.0;
    const hL = this.heightAt(x - d, z);
    const hR = this.heightAt(x + d, z);
    const hD = this.heightAt(x, z - d);
    const hU = this.heightAt(x, z + d);
    obj.rotation.x = Math.atan2(hU - hD, 2 * d) * factor;
    obj.rotation.z = -Math.atan2(hR - hL, 2 * d) * factor;
  }

  /* ---------------------------------------------------------
     Animation (Wasser)
     --------------------------------------------------------- */

  update(dt, time) {
    if (!this.water) return;
    const pos = this.water.geometry.attributes.position;
    const arr = pos.array;
    const base = this.waterBase;
    for (let i = 0; i < arr.length; i += 3) {
      const x = base[i];
      const y = base[i + 1];
      arr[i + 2] = Math.sin(x * 0.22 + time * 1.1) * 0.14 + Math.cos(y * 0.18 + time * 0.8) * 0.11;
    }
    pos.needsUpdate = true;
    this.water.geometry.computeVertexNormals();
  }

  dispose() {
    this.scene.remove(this.group);
    this.geometry.dispose();
    this.material.dispose();
    if (this.water) {
      this.water.geometry.dispose();
      this.water.material.dispose();
    }
  }
}

function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-6) return Math.hypot(px - ax, pz - az);
  let t = ((px - ax) * dx + (pz - az) * dz) / len2;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/* =========================================================
   Zonen-Höhenprofil
   ========================================================= */

/**
 * Erzeugt aus einer Zone ein Terrain einschließlich der flachen Stellen für
 * Orte und der Wege zwischen den Orten. Der Aufrufer muss das Ergebnis
 * nicht weiter konfigurieren.
 */
export function buildZoneTerrain(scene, zone, options = {}) {
  const paths = [];
  const points = zone.points;
  const center = zone.center;

  // Wege: jeder Ort mit Radius ≥ 6 wird sternförmig an den Mittelpunkt
  // angebunden; Orte mit gleicher Art werden zusätzlich verbunden.
  for (const p of points) {
    if (p.radius < 5) continue;
    if (p.kind === 'dungeon' || p.kind === 'landmark' || p.kind === 'shrine') continue;
    paths.push([
      { x: center.x + (p.x - center.x) * 0.18, z: center.z + (p.z - center.z) * 0.18 },
      { x: p.x, z: p.z }
    ]);
  }
  // Hauptwege: Stadt → Dungeon, Stadt → Boss
  const town = points.find(p => p.kind === 'town');
  if (town) {
    for (const p of points) {
      if (p.kind === 'dungeon' || p.kind === 'raid') {
        paths.push([{ x: town.x, z: town.z }, { x: p.x, z: p.z }]);
      }
    }
  }

  const flattenSpots = [];
  for (const p of points) {
    if (p.kind === 'town') flattenSpots.push({ x: p.x, z: p.z, radius: p.radius + 6, height: 0.2 });
    else if (p.kind === 'camp' || p.kind === 'dungeon' || p.kind === 'shrine' || p.kind === 'raid') {
      flattenSpots.push({ x: p.x, z: p.z, radius: Math.max(5, p.radius + 2), height: 0.1 });
    }
  }

  const bumps = [];
  for (const p of points) {
    if (p.kind === 'ruin') bumps.push({ x: p.x, z: p.z, radius: p.radius * 1.4, height: 0.9 });
    if (p.kind === 'boss') bumps.push({ x: p.x, z: p.z, radius: p.radius * 0.8, height: 0.5 });
  }

  return new Terrain(scene, zone, {
    seed: options.seed ?? hashZone(zone.id),
    paths,
    flattenSpots,
    bumps
  });
}

function hashZone(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h % 100000);
}
