/**
 * ETERNIA · game/engine/postfx.js
 *
 * Bildnachbearbeitung ohne externe Abhängigkeiten.
 *
 * Warum eigener Code? `EffectComposer` aus three/examples wäre ein zweiter
 * Importpfad und ein zweites Bundle. Für die Effekte, die ETERNIA braucht
 * (Vignette, Sättigung, Farbstich bei Nacht, Verzerrung bei Treffern,
 * Bildunschärfe beim Menü), reicht ein einzelner Vollbild-Durchgang mit
 * eigenem Shader — das läuft auch auf Handys flüssig.
 *
 * Aufbau:
 *   Szene → Renderziel → Nachbearbeitungs-Shader → Bildschirm
 *
 * Bei ausgeschalteter Nachbearbeitung wird direkt in den Bildschirm
 * gezeichnet (kein Renderziel, kein zusätzlicher Durchgang).
 */
import * as THREE from '../vendor/three.js';

const VERTEX_SHADER = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */`
  precision mediump float;

  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uTime;

  // Farbstimmung
  uniform vec3 uTint;
  uniform float uSaturation;
  uniform float uContrast;
  uniform float uBrightness;

  // Vignette
  uniform float uVignette;
  uniform vec3 uVignetteColor;

  // Treffer / Schaden
  uniform float uDamage;        // 0..1 roter Rand
  uniform float uHeal;          // 0..1 grüner Rand
  uniform float uDistort;       // 0..1 Wellenverzerrung
  uniform vec3 uDistortColor;

  // Menü / Pause
  uniform float uBlur;          // 0..1
  uniform float uDarken;        // 0..1

  // Unterwasser / Gift
  uniform float uUnderwater;    // 0..1 Blauverzerrung

  // Filmkorn
  uniform float uGrain;

  varying vec2 vUv;

  // Kleiner, schneller Zufall (deterministisch über Koordinaten)
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  // 9-Tap-Unschärfe (reicht für Menü und Bewusstlosigkeit)
  vec3 blur9(sampler2D tex, vec2 uv, vec2 dir) {
    vec2 px = dir / uResolution;
    vec3 sum = texture2D(tex, uv).rgb * 0.227;
    sum += texture2D(tex, uv + px * vec2( 1.3846153846,  0.0)).rgb * 0.316;
    sum += texture2D(tex, uv + px * vec2(-1.3846153846,  0.0)).rgb * 0.316;
    sum += texture2D(tex, uv + px * vec2( 3.2307692308,  0.0)).rgb * 0.070;
    sum += texture2D(tex, uv + px * vec2(-3.2307692308,  0.0)).rgb * 0.070;
    sum += texture2D(tex, uv + px * vec2( 0.0,  1.3846153846)).rgb * 0.316;
    sum += texture2D(tex, uv + px * vec2( 0.0, -1.3846153846)).rgb * 0.316;
    sum += texture2D(tex, uv + px * vec2( 0.0,  3.2307692308)).rgb * 0.070;
    sum += texture2D(tex, uv + px * vec2( 0.0, -3.2307692308)).rgb * 0.070;
    return sum / 1.55;
  }

  void main() {
    vec2 uv = vUv;

    // Verzerrung (Treffer, Unterwasser): radiale Welle
    if (uDistort > 0.001) {
      vec2 center = vec2(0.5, 0.5);
      vec2 delta = uv - center;
      float dist = length(delta);
      float wave = sin(dist * 34.0 - uTime * 14.0) * 0.012 * uDistort;
      uv += normalize(delta + 0.0001) * wave;
    }
    if (uUnderwater > 0.001) {
      uv.x += sin(uv.y * 22.0 + uTime * 1.6) * 0.004 * uUnderwater;
      uv.y += cos(uv.x * 18.0 + uTime * 1.2) * 0.004 * uUnderwater;
    }

    vec3 color;
    if (uBlur > 0.001) {
      // Zweistufig: horizontal und vertikal, damit es nicht kostet
      vec3 h = blur9(tDiffuse, uv, vec2(uBlur * 6.0, 0.0));
      color = blur9(tDiffuse, uv + vec2(0.0), vec2(0.0, uBlur * 6.0)) * 0.5 + h * 0.5;
    } else {
      color = texture2D(tDiffuse, uv).rgb;
    }

    // Sättigung über Luminanz
    float lum = dot(color, vec3(0.299, 0.587, 0.114));
    color = mix(vec3(lum), color, uSaturation);

    // Farbstich
    color *= uTint;

    // Kontrast und Helligkeit
    color = (color - 0.5) * uContrast + 0.5;
    color *= uBrightness;

    // Vignette
    if (uVignette > 0.001) {
      vec2 v = vUv - 0.5;
      float r = length(v) * 1.42;
      float vig = smoothstep(0.55, 1.05, r) * uVignette;
      color = mix(color, uVignetteColor, vig);
    }

    // Schaden: roter Rand, der pulsiert
    if (uDamage > 0.001) {
      vec2 v = vUv - 0.5;
      float edge = smoothstep(0.28, 0.72, length(v) * 1.4);
      float pulse = 0.75 + 0.25 * sin(uTime * 9.0);
      color = mix(color, vec3(0.62, 0.05, 0.06), edge * uDamage * pulse);
    }

    // Heilung: grüner Schimmer
    if (uHeal > 0.001) {
      vec2 v = vUv - 0.5;
      float edge = smoothstep(0.3, 0.8, length(v) * 1.4);
      color = mix(color, vec3(0.10, 0.55, 0.18), edge * uHeal * 0.8);
    }

    // Unterwasser: Blauschleier
    if (uUnderwater > 0.001) {
      color = mix(color, vec3(0.05, 0.18, 0.32), uUnderwater * 0.55);
    }

    // Verzerrungsfarbe (Blitz, Magie)
    if (uDistort > 0.001) {
      color += uDistortColor * uDistort * 0.18;
    }

    // Abdunkeln (Menü)
    color *= (1.0 - uDarken * 0.72);

    // Filmkorn
    if (uGrain > 0.001) {
      float g = hash(vUv * uResolution + fract(uTime) * 100.0);
      color += (g - 0.5) * uGrain;
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

/** Voreinstellungen je Umgebung (Tageszeit, Biom). */
export const POSTFX_PRESETS = {
  default: { tint: [1, 1, 1], saturation: 1.05, contrast: 1.03, brightness: 1.0, vignette: 0.28, vignetteColor: [0.02, 0.03, 0.05] },
  day: { tint: [1.02, 1.0, 0.98], saturation: 1.08, contrast: 1.02, brightness: 1.02, vignette: 0.2 },
  dusk: { tint: [1.1, 0.9, 0.78], saturation: 1.12, contrast: 1.05, brightness: 0.98, vignette: 0.32 },
  night: { tint: [0.72, 0.8, 1.08], saturation: 0.88, contrast: 1.06, brightness: 0.9, vignette: 0.42 },
  dungeon: { tint: [0.86, 0.92, 1.06], saturation: 0.82, contrast: 1.12, brightness: 0.88, vignette: 0.55 },
  desert: { tint: [1.1, 1.0, 0.86], saturation: 0.98, contrast: 1.05, brightness: 1.04, vignette: 0.24 },
  snow: { tint: [0.96, 1.0, 1.08], saturation: 0.9, contrast: 1.02, brightness: 1.06, vignette: 0.22 },
  swamp: { tint: [0.92, 1.04, 0.86], saturation: 0.95, contrast: 1.06, brightness: 0.94, vignette: 0.4 },
  volcanic: { tint: [1.12, 0.9, 0.8], saturation: 1.1, contrast: 1.1, brightness: 0.98, vignette: 0.36 },
  underwater: { tint: [0.7, 0.86, 1.1], saturation: 0.9, contrast: 1.02, brightness: 0.95, vignette: 0.45 }
};

export class PostFX {
  constructor(renderer, scene, camera, options = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = options.enabled !== false;
    this.quality = options.quality || 'high';  // high | medium | low | off
    this.time = 0;

    this.target = null;
    this.material = null;
    this.quadScene = null;
    this.quadCamera = null;
    this.quad = null;

    this.values = {
      tint: new THREE.Vector3(1, 1, 1),
      tintTarget: new THREE.Vector3(1, 1, 1),
      saturation: 1.05,
      contrast: 1.03,
      brightness: 1.0,
      vignette: 0.28,
      vignetteColor: new THREE.Vector3(0.02, 0.03, 0.05),
      damage: 0,
      heal: 0,
      distort: 0,
      distortColor: new THREE.Vector3(0.6, 0.7, 1.0),
      blur: 0,
      darken: 0,
      underwater: 0,
      grain: 0.02
    };

    // Dynamische Effekte klingen von selbst ab
    this.decay = { damage: 0.9, heal: 1.2, distort: 2.4 };

    if (this.enabled) this.build();
  }

  build() {
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const ratio = this.renderer.getPixelRatio();

    this.target = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(size.x * ratio)),
      Math.max(1, Math.floor(size.y * ratio)),
      {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false
      }
    );
    this.target.texture.colorSpace = THREE.SRGBColorSpace;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: this.buildUniforms(),
      depthTest: false,
      depthWrite: false,
      transparent: false
    });

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  buildUniforms() {
    return {
      tDiffuse: { value: this.target ? this.target.texture : null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uTint: { value: this.values.tint },
      uSaturation: { value: this.values.saturation },
      uContrast: { value: this.values.contrast },
      uBrightness: { value: this.values.brightness },
      uVignette: { value: this.values.vignette },
      uVignetteColor: { value: this.values.vignetteColor },
      uDamage: { value: 0 },
      uHeal: { value: 0 },
      uDistort: { value: 0 },
      uDistortColor: { value: this.values.distortColor },
      uBlur: { value: 0 },
      uDarken: { value: 0 },
      uUnderwater: { value: 0 },
      uGrain: { value: this.values.grain }
    };
  }

  /* ---------------------------------------------------------
     Steuerung
     --------------------------------------------------------- */

  setEnabled(on) {
    this.enabled = on;
    if (on && !this.target) this.build();
  }

  /** Setzt eine Voreinstellung (weiche Überblendung über `blend` Sekunden). */
  applyPreset(name, blend = 0) {
    const preset = POSTFX_PRESETS[name] || POSTFX_PRESETS.default;
    const to = {
      tint: preset.tint || [1, 1, 1],
      saturation: preset.saturation ?? 1.05,
      contrast: preset.contrast ?? 1.03,
      brightness: preset.brightness ?? 1.0,
      vignette: preset.vignette ?? 0.28
    };
    if (blend <= 0) {
      this.values.tint.set(to.tint[0], to.tint[1], to.tint[2]);
      this.values.saturation = to.saturation;
      this.values.contrast = to.contrast;
      this.values.brightness = to.brightness;
      this.values.vignette = to.vignette;
      return;
    }
    this.blend = { to, time: 0, duration: blend, from: this.snapshot() };
  }

  snapshot() {
    return {
      tint: this.values.tint.clone(),
      saturation: this.values.saturation,
      contrast: this.values.contrast,
      brightness: this.values.brightness,
      vignette: this.values.vignette
    };
  }

  /** Roter Rand bei Schaden. `amount` 0..1. */
  flashDamage(amount = 0.7) {
    this.values.damage = Math.min(1, this.values.damage + amount);
  }

  /** Grüner Rand bei Heilung. */
  flashHeal(amount = 0.6) {
    this.values.heal = Math.min(1, this.values.heal + amount);
  }

  /** Wellenverzerrung (Treffer, Zauber). */
  pulseDistort(amount = 0.6, color = [0.6, 0.7, 1.0]) {
    this.values.distort = Math.min(1, this.values.distort + amount);
    this.values.distortColor.set(color[0], color[1], color[2]);
  }

  /** Menü: unschärfen und abdunkeln. */
  setMenu(on) {
    this.values.blurTarget = on ? 1 : 0;
    this.values.darkenTarget = on ? 1 : 0;
  }

  setUnderwater(on, immediate = false) {
    this.values.underwaterTarget = on ? 1 : 0;
    if (immediate) this.values.underwater = on ? 1 : 0;
  }

  setGrain(value) {
    this.values.grain = Math.max(0, Math.min(0.2, value));
  }

  /**
   * Qualitätsstufe: `off` schaltet die Nachbearbeitung ab, `low` verringert
   * die Auflösung des Zwischenziels (spart Füllrate auf Handys).
   */
  setQuality(quality) {
    this.quality = quality;
    if (quality === 'off') {
      this.setEnabled(false);
      return;
    }
    if (quality === 'low') {
      // Halbe Auflösung des Zwischenziels
      const size = new THREE.Vector2();
      this.renderer.getSize(size);
      const ratio = this.renderer.getPixelRatio() * 0.6;
      if (this.target) {
        this.target.setSize(
          Math.max(1, Math.floor(size.x * ratio)),
          Math.max(1, Math.floor(size.y * ratio))
        );
      }
    }
    this.setEnabled(true);
  }

  resize(width, height, pixelRatio = 1) {
    if (!this.target) return;
    const scale = this.quality === 'low' ? 0.6 : 1;
    this.target.setSize(
      Math.max(1, Math.floor(width * pixelRatio * scale)),
      Math.max(1, Math.floor(height * pixelRatio * scale))
    );
    if (this.material) {
      this.material.uniforms.uResolution.value.set(width, height);
    }
  }

  /* ---------------------------------------------------------
     Frame
     --------------------------------------------------------- */

  update(dt) {
    this.time += dt;
    const v = this.values;

    // Abklingende Effekte
    v.damage = Math.max(0, v.damage - dt * this.decay.damage);
    v.heal = Math.max(0, v.heal - dt * this.decay.heal);
    v.distort = Math.max(0, v.distort - dt * this.decay.distort);

    // Weiche Ziele
    if (v.blurTarget != null) {
      v.blur += (v.blurTarget - v.blur) * Math.min(1, dt * 6);
    }
    if (v.darkenTarget != null) {
      v.darken += (v.darkenTarget - v.darken) * Math.min(1, dt * 6);
    }
    if (v.underwaterTarget != null) {
      v.underwater += (v.underwaterTarget - v.underwater) * Math.min(1, dt * 4);
    }

    // Farbüberblendung
    if (this.blend) {
      this.blend.time += dt;
      const t = Math.min(1, this.blend.time / this.blend.duration);
      const e = t * t * (3 - 2 * t);
      const { from, to } = this.blend;
      v.tint.set(
        from.tint.x + (to.tint[0] - from.tint.x) * e,
        from.tint.y + (to.tint[1] - from.tint.y) * e,
        from.tint.z + (to.tint[2] - from.tint.z) * e
      );
      v.saturation = from.saturation + (to.saturation - from.saturation) * e;
      v.contrast = from.contrast + (to.contrast - from.contrast) * e;
      v.brightness = from.brightness + (to.brightness - from.brightness) * e;
      v.vignette = from.vignette + (to.vignette - from.vignette) * e;
      if (t >= 1) this.blend = null;
    }
  }

  /** Zeichnet die Szene — mit oder ohne Nachbearbeitung. */
  render(dt = 0) {
    if (!this.enabled || !this.target) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const u = this.material.uniforms;
    u.uTime.value = this.time;
    u.uSaturation.value = this.values.saturation;
    u.uContrast.value = this.values.contrast;
    u.uBrightness.value = this.values.brightness;
    u.uVignette.value = this.values.vignette;
    u.uDamage.value = this.values.damage;
    u.uHeal.value = this.values.heal;
    u.uDistort.value = this.values.distort;
    u.uBlur.value = this.values.blur;
    u.uDarken.value = this.values.darken;
    u.uUnderwater.value = this.values.underwater;
    u.uGrain.value = this.values.grain;

    const oldTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(oldTarget);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  dispose() {
    if (this.target) this.target.dispose();
    if (this.material) this.material.dispose();
    if (this.quad) this.quad.geometry.dispose();
    this.target = null;
    this.material = null;
    this.quad = null;
  }
}

/**
 * Bildschirm-Wackler für starke Treffer. Wird auf die Kamera angewendet,
 * nicht auf das Bild — dadurch bleibt das HUD ruhig.
 */
export class CameraShake {
  constructor() {
    this.intensity = 0;
    this.duration = 0;
    this.time = 0;
    this.offset = new THREE.Vector3();
    this.rotOffset = 0;
  }

  add(intensity = 0.3, duration = 0.25) {
    this.intensity = Math.max(this.intensity, intensity);
    this.duration = Math.max(this.duration, duration);
    this.time = this.duration;
  }

  update(dt) {
    if (this.time <= 0) {
      this.offset.set(0, 0, 0);
      this.rotOffset = 0;
      return false;
    }
    this.time = Math.max(0, this.time - dt);
    const falloff = this.duration > 0 ? this.time / this.duration : 0;
    const s = this.intensity * falloff * falloff;
    this.offset.set(
      (Math.random() - 0.5) * s,
      (Math.random() - 0.5) * s,
      (Math.random() - 0.5) * s * 0.5
    );
    this.rotOffset = (Math.random() - 0.5) * s * 0.06;
    return true;
  }

  apply(camera) {
    if (this.time <= 0) return;
    camera.position.add(this.offset);
    if (this.rotOffset) camera.rotation.z += this.rotOffset;
  }

  get active() {
    return this.time > 0;
  }
}
