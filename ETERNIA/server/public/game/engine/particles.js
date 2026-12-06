/**
 * ETERNIA · game/engine/particles.js
 *
 * Partikelsystem mit fester Puffergröße (kein Allokieren im Frame).
 * Ein einziger InstancedMesh je Effektart statt einzelner Sprites —
 * das ist auf Handys der Unterschied zwischen 60 und 20 fps.
 *
 * Enthaltene Effektarten: Funken, Rauch, Glut, Blätter, Regen, Schnee,
 * Staub, Heilungslicht, Blut, Magieaura, Explosion, Laufstaub.
 */
import * as THREE from '../vendor/three.js';
import { clamp, lerp, TAU, makeRng } from './math.js';

const MAX_PARTICLES = 2400;

/** Vordefinierte Effektvorlagen. Werte pro Sekunde / Lebensdauer. */
export const PARTICLE_PRESETS = {
  hit: { count: 12, life: [0.25, 0.5], speed: [3, 7], size: [0.1, 0.22], color: [0xffd27a, 0xff8a3a], gravity: -9, drag: 2.4, spread: 1.2 },
  crit: { count: 26, life: [0.3, 0.7], speed: [4, 10], size: [0.12, 0.3], color: [0xfff0a0, 0xff5a2a], gravity: -8, drag: 2, spread: 1.6 },
  blood: { count: 10, life: [0.3, 0.6], speed: [2, 5], size: [0.08, 0.18], color: [0x9a1d1d, 0x5a0d0d], gravity: -12, drag: 1.6, spread: 1.0 },
  heal: { count: 16, life: [0.6, 1.2], speed: [0.6, 1.8], size: [0.14, 0.3], color: [0x9dffa8, 0x4fd4a0], gravity: 1.6, drag: 1.2, spread: 0.7, rise: true },
  fire: { count: 18, life: [0.5, 1.1], speed: [0.8, 2.6], size: [0.2, 0.5], color: [0xffb15a, 0xff4a12], gravity: 1.4, drag: 1.4, spread: 0.9, additive: true, glow: true },
  ice: { count: 14, life: [0.6, 1.2], speed: [0.8, 2.2], size: [0.12, 0.28], color: [0xa8e8ff, 0x4aa6dd], gravity: 0.4, drag: 1.6, spread: 1.0, additive: true },
  lightning: { count: 20, life: [0.15, 0.4], speed: [6, 13], size: [0.06, 0.16], color: [0xd7ecff, 0x7aa8ff], gravity: 0, drag: 3.2, spread: 2.4, additive: true },
  holy: { count: 18, life: [0.7, 1.4], speed: [0.4, 1.4], size: [0.16, 0.36], color: [0xfff3c4, 0xffc25a], gravity: 1.2, drag: 1.1, spread: 0.8, additive: true },
  shadow: { count: 16, life: [0.6, 1.2], speed: [0.6, 2], size: [0.2, 0.42], color: [0x5a2a7a, 0x1a0a2a], gravity: -0.6, drag: 1.8, spread: 0.9, additive: true },
  levelUp: { count: 40, life: [1, 2], speed: [1.4, 3.4], size: [0.14, 0.34], color: [0xfff2b0, 0xa8e0ff], gravity: 1.8, drag: 0.8, spread: 1.4, rise: true, additive: true },
  explosion: { count: 46, life: [0.5, 1.1], speed: [5, 13], size: [0.3, 0.8], color: [0xffe08a, 0xff3a08], gravity: -2.5, drag: 1.6, spread: 2.8, additive: true },
  dust: { count: 4, life: [0.3, 0.6], speed: [0.4, 1.2], size: [0.12, 0.26], color: [0x8a7a62, 0x5a5040], gravity: 0.6, drag: 2, spread: 0.5 },
  smoke: { count: 6, life: [1.2, 2.4], speed: [0.3, 0.9], size: [0.5, 1.1], color: [0x6a6a70, 0x3a3a40], gravity: 0.9, drag: 0.7, spread: 0.6, rise: true, opacity: 0.5 },
  death: { count: 24, life: [0.6, 1.2], speed: [1, 3], size: [0.18, 0.4], color: [0x6a5a72, 0x2a2030], gravity: 0.5, drag: 1.2, spread: 1.0 },
  loot: { count: 14, life: [0.7, 1.4], speed: [1, 2.4], size: [0.1, 0.24], color: [0xffe9a0, 0xffffff], gravity: 2.2, drag: 0.9, spread: 0.7, rise: true, additive: true },
  splash: { count: 14, life: [0.3, 0.7], speed: [1.5, 4], size: [0.06, 0.14], color: [0xa8d8f0, 0x4a8ab8], gravity: -10, drag: 1.4, spread: 1.0 }
};

class ParticleBuffer {
  constructor(max, additive) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.color = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.color, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.life, 1));
    geo.setAttribute('lifeRatio', new THREE.BufferAttribute(new Float32Array(max), 1));
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTexture: { value: particleTexture() },
        uTime: { value: 0 }
      },
      vertexShader: `
        attribute float size;
        attribute float alpha;
        attribute float lifeRatio;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float s = size * (1.0 - lifeRatio * 0.55);
          gl_PointSize = s * 420.0 / -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uTexture;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uTexture, gl_PointCoord);
          if (tex.a < 0.01) discard;
          gl_FragColor = vec4(vColor, tex.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexColors: true
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.geo = geo;
  }

  spawn(x, y, z, vx, vy, vz, r, g, b, life, size, gravity, drag) {
    let i;
    if (this.count < this.max) {
      i = this.count++;
    } else {
      // ältestes Partikel überschreiben
      i = Math.floor(Math.random() * this.max);
    }
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.color[i3] = r; this.color[i3 + 1] = g; this.color[i3 + 2] = b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.gravity[i] = gravity;
    this.drag[i] = drag;
  }

  update(dt) {
    const lifeRatio = this.geo.attributes.lifeRatio.array;
    let write = 0;
    for (let read = 0; read < this.count; read++) {
      this.life[read] -= dt;
      if (this.life[read] <= 0) continue;

      const r3 = read * 3;
      const w3 = write * 3;
      const dragFactor = Math.max(0, 1 - this.drag[read] * dt);
      this.vel[r3] *= dragFactor;
      this.vel[r3 + 1] = this.vel[r3 + 1] * dragFactor + this.gravity[read] * dt;
      this.vel[r3 + 2] *= dragFactor;

      this.pos[w3] = this.pos[r3] + this.vel[r3] * dt;
      this.pos[w3 + 1] = this.pos[r3 + 1] + this.vel[r3 + 1] * dt;
      this.pos[w3 + 2] = this.pos[r3 + 2] + this.vel[r3 + 2] * dt;

      this.vel[w3] = this.vel[r3];
      this.vel[w3 + 1] = this.vel[r3 + 1];
      this.vel[w3 + 2] = this.vel[r3 + 2];

      this.color[w3] = this.color[r3];
      this.color[w3 + 1] = this.color[r3 + 1];
      this.color[w3 + 2] = this.color[r3 + 2];

      this.life[write] = this.life[read];
      this.maxLife[write] = this.maxLife[read];
      this.size[write] = this.size[read];
      this.gravity[write] = this.gravity[read];
      this.drag[write] = this.drag[read];

      const ratio = 1 - this.life[write] / this.maxLife[write];
      lifeRatio[write] = ratio;
      // Ausblenden am Ende
      this.life[write] = this.life[read];
      write++;
    }
    this.count = write;

    // Alpha = Lebensanteil
    const alpha = this.geo.attributes.alpha.array;
    for (let i = 0; i < this.count; i++) {
      alpha[i] = clamp(this.life[i] / Math.max(this.maxLife[i], 0.001), 0, 1);
    }

    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
    this.geo.attributes.lifeRatio.needsUpdate = true;
    this.geo.setDrawRange(0, this.count);
  }
}

let sharedParticleTexture = null;
function particleTexture() {
  if (sharedParticleTexture) return sharedParticleTexture;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.8)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  sharedParticleTexture = new THREE.CanvasTexture(c);
  sharedParticleTexture.colorSpace = THREE.SRGBColorSpace;
  return sharedParticleTexture;
}

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;
    this.normal = new ParticleBuffer(MAX_PARTICLES * 0.6 | 0, false);
    this.additive = new ParticleBuffer(MAX_PARTICLES * 0.4 | 0, true);
    scene.add(this.normal.points);
    scene.add(this.additive.points);

    this.emitters = [];
    this.weather = 'clear';
    this.rng = makeRng(1234);
    this._buildWeather();
  }

  _buildWeather() {
    // Wetterpartikel laufen getrennt (immer um die Kamera, hohe Dichte)
    const count = 1400;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 90;
      pos[i * 3 + 1] = Math.random() * 45;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 90;
      vel[i] = 12 + Math.random() * 10;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xbcd4e8, size: 0.14, transparent: true, opacity: 0.55,
      depthWrite: false, sizeAttenuation: true
    });
    this.rain = new THREE.Points(geo, mat);
    this.rainVel = vel;
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);

    // Schnee (langsamer, größer, driftend)
    const snowGeo = new THREE.BufferGeometry();
    const spar = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      spar[i * 3] = (Math.random() - 0.5) * 90;
      spar[i * 3 + 1] = Math.random() * 45;
      spar[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(spar, 3));
    this.snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
      color: 0xffffff, size: 0.22, transparent: true, opacity: 0.75, depthWrite: false
    }));
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    this.scene.add(this.snow);
  }

  setWeather(kind) {
    this.weather = kind;
    this.rain.visible = kind === 'rain' || kind === 'storm';
    this.rain.material.opacity = kind === 'storm' ? 0.75 : 0.5;
    this.snow.visible = kind === 'snow';
  }

  /* ---------------------------------------------------------
     Effekte
     --------------------------------------------------------- */

  /**
   * Spielt eine Vorlage an einer Weltposition ab.
   * @param {string} preset Schlüssel aus PARTICLE_PRESETS
   */
  burst(preset, position, options = {}) {
    const def = PARTICLE_PRESETS[preset];
    if (!def) return;
    const buf = def.additive ? this.additive : this.normal;
    const count = Math.round(def.count * (options.scale || 1));
    const c1 = new THREE.Color(def.color[0]);
    const c2 = new THREE.Color(def.color[1]);
    const spread = def.spread || 1;

    for (let i = 0; i < count; i++) {
      const dir = randomUnitVector(this.rng);
      const speed = lerp(def.speed[0], def.speed[1], this.rng());
      const t = this.rng();
      const col = c1.clone().lerp(c2, t);
      const life = lerp(def.life[0], def.life[1], this.rng());

      let vy = dir.y * speed * (options.vertical || 1);
      if (def.rise) vy = Math.abs(vy) * 0.8 + 0.4;

      buf.spawn(
        position.x + dir.x * spread * 0.4 + (options.offset?.x || 0),
        position.y + dir.y * spread * 0.4 + (options.offset?.y || 0),
        position.z + dir.z * spread * 0.4 + (options.offset?.z || 0),
        dir.x * speed * spread,
        vy,
        dir.z * speed * spread,
        col.r, col.g, col.b,
        life,
        lerp(def.size[0], def.size[1], this.rng()) * (options.sizeScale || 1),
        def.gravity,
        def.drag
      );
    }
  }

  /** Dauerhafter Emitter (Lagerfeuer, Wasserfall, Portal). */
  addEmitter(config) {
    const emitter = {
      position: config.position.clone(),
      preset: config.preset || 'fire',
      rate: config.rate || 12,
      radius: config.radius || 0.4,
      active: true,
      accumulator: 0,
      scale: config.scale || 1,
      vertical: config.vertical || 1,
      sizeScale: config.sizeScale || 1
    };
    this.emitters.push(emitter);
    return emitter;
  }

  removeEmitter(emitter) {
    const i = this.emitters.indexOf(emitter);
    if (i >= 0) this.emitters.splice(i, 1);
  }

  /* ---------------------------------------------------------
     Update
     --------------------------------------------------------- */

  update(dt, cameraPosition) {
    // Emitter
    for (const em of this.emitters) {
      if (!em.active) continue;
      em.accumulator += dt * em.rate;
      const spawnCount = Math.floor(em.accumulator);
      em.accumulator -= spawnCount;
      for (let i = 0; i < spawnCount; i++) {
        const p = new THREE.Vector3(
          em.position.x + (this.rng() - 0.5) * em.radius * 2,
          em.position.y + (this.rng() - 0.5) * em.radius,
          em.position.z + (this.rng() - 0.5) * em.radius * 2
        );
        this.burst(em.preset, p, { scale: em.scale / 6, vertical: em.vertical, sizeScale: em.sizeScale });
      }
    }

    this.normal.update(dt);
    this.additive.update(dt);
    this._updateWeather(dt, cameraPosition);
  }

  _updateWeather(dt, cam) {
    if (!cam) return;
    const wind = this.weather === 'storm' ? 9 : this.weather === 'rain' ? 3.5 : this.weather === 'snow' ? 1.2 : 0.6;

    if (this.rain.visible) {
      const pos = this.rain.geometry.attributes.position;
      const arr = pos.array;
      for (let i = 0; i < this.rainVel.length; i++) {
        const i3 = i * 3;
        arr[i3 + 1] -= this.rainVel[i] * dt;
        arr[i3] += wind * dt;
        if (arr[i3 + 1] < cam.y - 20) {
          arr[i3] = cam.x + (Math.random() - 0.5) * 80;
          arr[i3 + 1] = cam.y + 30 + Math.random() * 12;
          arr[i3 + 2] = cam.z + (Math.random() - 0.5) * 80;
        }
      }
      pos.needsUpdate = true;
      this.rain.position.set(0, 0, 0);
    }

    if (this.snow.visible) {
      const pos = this.snow.geometry.attributes.position;
      const arr = pos.array;
      const t = performance.now() * 0.001;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= (1.2 + (i % 5) * 0.2) * dt;
        arr[i] += Math.sin(t + i) * 0.4 * dt + wind * 0.4 * dt;
        if (arr[i + 1] < cam.y - 20) {
          arr[i] = cam.x + (Math.random() - 0.5) * 80;
          arr[i + 1] = cam.y + 30;
          arr[i + 2] = cam.z + (Math.random() - 0.5) * 80;
        }
      }
      pos.needsUpdate = true;
    }
  }

  /** Anzahl aktiver Partikel (Debug). */
  get activeCount() {
    return this.normal.count + this.additive.count;
  }

  dispose() {
    for (const buf of [this.normal, this.additive]) {
      this.scene.remove(buf.points);
      buf.geo.dispose();
      buf.points.material.dispose();
    }
    this.scene.remove(this.rain);
    this.scene.remove(this.snow);
  }
}

function randomUnitVector(rng) {
  const u = rng() * 2 - 1;
  const theta = rng() * TAU;
  const s = Math.sqrt(1 - u * u);
  return new THREE.Vector3(s * Math.cos(theta), u, s * Math.sin(theta));
}
