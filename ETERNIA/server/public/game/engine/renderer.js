/**
 * ETERNIA · game/engine/renderer.js
 *
 * Kapselt WebGLRenderer, Szene, Nebel, Licht und den Tag-/Nacht-Zyklus.
 * Das Spiel fragt nur `renderer.frame(dt)` — alles andere passiert hier.
 *
 * Bewusste Entscheidungen für Handys:
 *  - kein Shadow-Map-Overkill: eine gerichtete Sonne mit 2048er Karte, nur
 *    für den Spielerbereich (Kamera folgt), Schatten optional abschaltbar
 *  - Pixelverhältnis auf max. 2 begrenzt
 *  - Nebel statt Sichtweiten-Culling, damit ferne Objekte weich verschwinden
 *  - PostFX nur als billiger Farb-Grade-Pass (kein teures Bloom in der Basis)
 */
import * as THREE from '../vendor/three.js';
import { clamp, lerp, smoothstep, TAU } from './math.js';

/** Tageszeiten: Farbstimmung von Himmel, Licht und Nebel. */
export const DAY_PHASES = {
  dawn: {
    label: 'Morgendämmerung',
    sky: ['#1e2a4a', '#5b4a72', '#c97a63', '#f0c090'],
    sun: 0xffc79a, sunIntensity: 1.15, ambient: 0x4a5370, ambientIntensity: 0.55,
    fog: 0x8a7f92, fogNear: 45, fogFar: 230, fogDensity: 0.0042
  },
  day: {
    label: 'Tag',
    sky: ['#2f6fb5', '#69a8de', '#a9cfee', '#dcecf8'],
    sun: 0xfff3dc, sunIntensity: 1.85, ambient: 0x8098b8, ambientIntensity: 0.7,
    fog: 0xb6cfe4, fogNear: 70, fogFar: 320, fogDensity: 0.0026
  },
  dusk: {
    label: 'Abendrot',
    sky: ['#1b1c3a', '#4a3560', '#b85f4a', '#e8a86a'],
    sun: 0xff9a5c, sunIntensity: 1.4, ambient: 0x584a68, ambientIntensity: 0.55,
    fog: 0x7d6478, fogNear: 50, fogFar: 250, fogDensity: 0.0038
  },
  night: {
    label: 'Nacht',
    sky: ['#05070f', '#0c1224', '#141c33', '#1d2a44'],
    sun: 0x9fb8e0, sunIntensity: 0.42, ambient: 0x2a3550, ambientIntensity: 0.5,
    fog: 0x141d30, fogNear: 30, fogFar: 190, fogDensity: 0.0062
  }
};

/** Wetterlagen, die Licht und Nebel zusätzlich verändern. */
export const WEATHERS = {
  clear: { label: 'Klar', fogMul: 1.0, lightMul: 1.0, rain: 0, snow: 0, wind: 0.2 },
  cloudy: { label: 'Bewölkt', fogMul: 1.25, lightMul: 0.82, rain: 0, snow: 0, wind: 0.4 },
  rain: { label: 'Regen', fogMul: 1.55, lightMul: 0.62, rain: 1, snow: 0, wind: 0.7 },
  storm: { label: 'Sturm', fogMul: 1.85, lightMul: 0.5, rain: 2, snow: 0, wind: 1.0 },
  snow: { label: 'Schneefall', fogMul: 1.7, lightMul: 0.8, rain: 0, snow: 1, wind: 0.45 },
  ash: { label: 'Ascheregen', fogMul: 1.9, lightMul: 0.55, rain: 0, snow: 0, ash: 1, wind: 0.6 }
};

const MAX_LIGHTS = 6;

export class GameRenderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = {
      shadows: options.shadows !== false,
      shadowSize: options.shadowSize || 2048,
      maxPixelRatio: options.maxPixelRatio || 2,
      fov: options.fov || 58,
      ...options
    };

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: options.antialias !== false,
      powerPreference: 'high-performance',
      stencil: false
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.options.maxPixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = this.options.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.options.fov, 1, 0.1, 900);
    this.camera.position.set(0, 14, 22);

    this.clock = { time: 9 * 3600, dayLength: 24 * 60, paused: false, scale: 1 };
    this.phase = 'day';
    this.weather = 'clear';
    this.lightning = { flash: 0, next: 6 };
    this.frameCount = 0;
    this.stats = { fps: 60, ms: 0, drawCalls: 0, triangles: 0 };

    this._extraLights = new Map();
    this._buildSky();
    this._buildLights();
    this.applyTimeOfDay(9.5, true);
  }

  /* ---------------------------------------------------------
     Aufbau
     --------------------------------------------------------- */

  _buildSky() {
    const geo = new THREE.SphereGeometry(700, 32, 20);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    // Gradient als Shader, damit kein Texturwechsel bei Tageszeit nötig ist
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.topColor = { value: new THREE.Color(0x2f6fb5) };
      shader.uniforms.midColor = { value: new THREE.Color(0x8fbfe4) };
      shader.uniforms.botColor = { value: new THREE.Color(0xdcecf8) };
      shader.uniforms.sunDir = { value: new THREE.Vector3(0, 1, 0) };
      shader.uniforms.sunColor = { value: new THREE.Color(0xfff0d0) };
      shader.fragmentShader = `
        uniform vec3 topColor; uniform vec3 midColor; uniform vec3 botColor;
        uniform vec3 sunDir; uniform vec3 sunColor;
      ` + shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        float h = clamp(vWorldPosition.y / 700.0, -0.2, 1.0);
        vec3 col = mix(botColor, midColor, smoothstep(0.0, 0.35, h));
        col = mix(col, topColor, smoothstep(0.3, 0.95, h));
        float sun = max(dot(normalize(vWorldPosition), sunDir), 0.0);
        col += sunColor * pow(sun, 220.0) * 1.6;
        col += sunColor * pow(sun, 8.0) * 0.12;
        gl_FragColor = vec4(col, 1.0);
        #include <dithering_fragment>
        `
      );
      this.skyUniforms = shader.uniforms;
    };
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Sternenfeld (nur nachts sichtbar)
    const starGeo = new THREE.BufferGeometry();
    const positions = [];
    for (let i = 0; i < 1400; i++) {
      const u = Math.random();
      const v = Math.random() * 0.9 + 0.05;
      const theta = u * TAU;
      const phi = Math.acos(1 - v * 0.9);
      const r = 660;
      positions.push(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta)
      );
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: 0xffffff, size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false
    }));
    this.scene.add(this.stars);

    // Nebel
    this.scene.fog = new THREE.FogExp2(0xb6cfe4, 0.0026);
  }

  _buildLights() {
    this.ambient = new THREE.HemisphereLight(0x8098b8, 0x3a3428, 0.7);
    this.scene.add(this.ambient);

    this.sun = new THREE.DirectionalLight(0xfff3dc, 1.85);
    this.sun.position.set(60, 120, 40);
    if (this.options.shadows) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(this.options.shadowSize, this.options.shadowSize);
      const d = 60;
      this.sun.shadow.camera.left = -d;
      this.sun.shadow.camera.right = d;
      this.sun.shadow.camera.top = d;
      this.sun.shadow.camera.bottom = -d;
      this.sun.shadow.camera.near = 1;
      this.sun.shadow.camera.far = 320;
      this.sun.shadow.bias = -0.0008;
      this.sun.shadow.normalBias = 0.035;
    }
    this.scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;

    // Mondlicht (füllt die Nacht leicht blau auf)
    this.moon = new THREE.DirectionalLight(0x7f9ad0, 0);
    this.moon.position.set(-50, 90, -40);
    this.scene.add(this.moon);

    // Spielerlicht (laterne), folgt der Kamera
    this.playerLight = new THREE.PointLight(0xffc27a, 0, 26, 2);
    this.scene.add(this.playerLight);
  }

  /* ---------------------------------------------------------
     Tageszeit & Wetter
     --------------------------------------------------------- */

  /** Setzt die Uhrzeit in Stunden (0..24) und blendet Licht/Himmel über. */
  applyTimeOfDay(hour, immediate = false) {
    const target = this._phaseForHour(hour);
    const phaseDef = DAY_PHASES[target];
    this.phase = target;

    const sky = phaseDef.sky;
    if (this.skyUniforms) {
      this.skyUniforms.topColor.value.set(sky[0]);
      this.skyUniforms.midColor.value.set(sky[2]);
      this.skyUniforms.botColor.value.set(sky[3]);
      this.skyUniforms.sunColor.value.set(phaseDef.sun);
      const azimuth = ((hour - 6) / 24) * TAU;
      const elev = Math.sin(((hour - 6) / 12) * Math.PI);
      this.skyUniforms.sunDir.value.set(Math.cos(azimuth) * 0.8, Math.max(0.08, elev), Math.sin(azimuth) * 0.8).normalize();
    }

    const w = WEATHERS[this.weather] || WEATHERS.clear;

    this.sun.color.set(phaseDef.sun);
    this.sun.intensity = phaseDef.sunIntensity * w.lightMul;
    this.ambient.color.set(phaseDef.ambient);
    this.ambient.intensity = phaseDef.ambientIntensity * (0.6 + 0.4 * w.lightMul);
    this.moon.intensity = target === 'night' ? 0.35 : 0.06;

    const fogColor = new THREE.Color(phaseDef.fog).lerp(new THREE.Color(phaseDef.sky[2]), 0.25);
    this.scene.fog.color.copy(fogColor);
    this.scene.fog.density = phaseDef.fogDensity * w.fogMul;
    this.renderer.setClearColor(fogColor);

    this.stars.material.opacity = target === 'night' ? 0.85 : target === 'dawn' || target === 'dusk' ? 0.2 : 0;

    this.playerLight.intensity = target === 'night' ? 14 : target === 'dawn' || target === 'dusk' ? 5 : 0;

    if (immediate) this.currentSky = sky;
    else this.currentSky = this.currentSky || sky;
  }

  _phaseForHour(hour) {
    const h = ((hour % 24) + 24) % 24;
    if (h >= 5.5 && h < 8) return 'dawn';
    if (h >= 8 && h < 18.5) return 'day';
    if (h >= 18.5 && h < 21) return 'dusk';
    return 'night';
  }

  setWeather(name) {
    if (!WEATHERS[name]) return;
    this.weather = name;
    this.applyTimeOfDay(this.currentHour(), true);
  }

  currentHour() {
    return (this.clock.time / 3600) % 24;
  }

  /** Setzt die Spielzeit (Sekunden). Skaliert, wie schnell ein Tag vergeht. */
  setClock(seconds, dayLength = this.clock.dayLength) {
    this.clock.time = seconds;
    this.clock.dayLength = dayLength;
  }

  advanceClock(dt) {
    if (this.clock.paused) return;
    this.clock.time = (this.clock.time + dt * this.clock.scale) % (this.clock.dayLength * 60);
  }

  /* ---------------------------------------------------------
     Dynamische Lichter
     --------------------------------------------------------- */

  /**
   * Lagert ein temporäres Licht (Lagerfeuer, Zauber, Fackel).
   * @returns {THREE.PointLight}
   */
  addPointLight(color = 0xffaa55, intensity = 8, distance = 18, position = [0, 2, 0]) {
    if (this._extraLights.size >= MAX_LIGHTS) {
      // ältestes Licht recyceln statt Material neu zu erzeugen
      const [firstKey, firstLight] = this._extraLights.entries().next().value;
      this._extraLights.delete(firstKey);
      this.scene.remove(firstLight);
      firstLight.color.set(color);
      firstLight.intensity = intensity;
      firstLight.distance = distance;
      firstLight.position.set(...position);
      this.scene.add(firstLight);
      this._extraLights.set(firstKey, firstLight);
      return firstLight;
    }
    const light = new THREE.PointLight(color, intensity, distance, 2);
    light.position.set(...position);
    this.scene.add(light);
    this._extraLights.set('l' + Math.random().toString(36).slice(2), light);
    return light;
  }

  removePointLight(light) {
    for (const [key, value] of this._extraLights) {
      if (value === light) {
        this._extraLights.delete(key);
        this.scene.remove(light);
        light.dispose && light.dispose();
        return;
      }
    }
  }

  /* ---------------------------------------------------------
     Kamera-Anpassung & Fenstergröße
     --------------------------------------------------------- */

  resize(width, height) {
    if (width <= 0 || height <= 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.options.maxPixelRatio));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Bei Hochformat (Handy) sehen wir weniger Breite — Blickwinkel weiten
    this.camera.fov = this.camera.aspect < 0.75 ? this.options.fov + 14 : this.options.fov;
    this.camera.updateProjectionMatrix();
  }

  /* ---------------------------------------------------------
     Frame
     --------------------------------------------------------- */

  /**
   * Führt einen Renderdurchgang aus.
   * @param {number} dt Sekunden seit dem letzten Frame
   * @param {{target?: THREE.Vector3}} ctx
   */
  /**
   * @param {number} dt
   * @param {{target?: THREE.Vector3, skipRender?: boolean}} ctx
   *   `skipRender` aktualisiert nur Uhr, Sonne, Schatten und Kennzahlen,
   *   ohne zu zeichnen. Die Nachbearbeitung (`postfx`) übernimmt das Zeichnen
   *   dann selbst — sonst würde die Szene zweimal gerendert.
   */
  frame(dt, ctx = {}) {
    const t0 = performance.now();
    this.advanceClock(dt);

    const hour = this.currentHour();
    const phase = this._phaseForHour(hour);
    if (phase !== this.phase) this.applyTimeOfDay(hour, false);

    // Sonnenstand sanft nachführen (Schattenwurf)
    const azimuth = ((hour - 6) / 24) * TAU;
    const elev = Math.sin(((hour - 6) / 12) * Math.PI);
    const sunDist = 150;
    this.sun.position.set(
      Math.cos(azimuth) * sunDist * 0.7,
      Math.max(12, elev * sunDist),
      Math.sin(azimuth) * sunDist * 0.7
    );

    const target = ctx.target || this.camera.position;
    this.sunTarget.position.copy(target);
    if (this.options.shadows) {
      this.sun.position.add(target);
      this.sun.shadow.camera.updateProjectionMatrix();
    }
    this.moon.position.set(-this.sun.position.x, 90, -this.sun.position.z).add(target);

    this.sky.position.copy(this.camera.position);
    this.stars.position.copy(this.camera.position);
    this.playerLight.position.copy(this.camera.position);

    this._updateLightning(dt);

    if (!ctx.skipRender) this.renderer.render(this.scene, this.camera);

    this.frameCount++;
    const ms = performance.now() - t0;
    this.stats.ms = this.stats.ms * 0.9 + ms * 0.1;
    this.stats.fps = this.stats.fps * 0.9 + (1 / Math.max(dt, 0.0001)) * 0.1;
    this.stats.drawCalls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
  }

  _updateLightning(dt) {
    if (this.weather !== 'storm') {
      if (this.lightning.flash > 0) this.lightning.flash = Math.max(0, this.lightning.flash - dt * 6);
      return;
    }
    this.lightning.next -= dt;
    if (this.lightning.next <= 0) {
      this.lightning.flash = 1;
      this.lightning.next = 4 + Math.random() * 9;
    }
    if (this.lightning.flash > 0) {
      this.lightning.flash = Math.max(0, this.lightning.flash - dt * 4.5);
      const f = this.lightning.flash;
      this.ambient.intensity += f * 2.4;
      this.renderer.toneMappingExposure = 1.05 + f * 0.6;
    } else {
      this.renderer.toneMappingExposure = 1.05;
    }
  }

  /** Projektionsstrahl für Klicks auf Figuren (Raycasting). */
  raycasterFromScreen(x, y) {
    const ndc = new THREE.Vector2(
      (x / window.innerWidth) * 2 - 1,
      -(y / window.innerHeight) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    return ray;
  }

  dispose() {
    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      }
    });
    this.renderer.dispose();
  }
}
