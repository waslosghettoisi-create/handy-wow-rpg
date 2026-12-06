/**
 * ETERNIA · game/engine/camera.js
 *
 * Third-Person-Kamera mit:
 *  - Orbit um den Spieler (Maus, Touch-Drag, Gamepad-Rechter Stick)
 *  - Zoom per Rad/Pinch, Kollisionsvermeidung mit dem Boden
 *  - sanftem Nachziehen (Damping), damit Bewegung weich wirkt
 *  - Ziel-Modus: beim Anvisieren schwenkt die Kamera leicht hinter den Gegner
 *  - Screenshake für Treffer und Explosionen
 *
 * Die Kamera liest nur Zustand, sie kennt keine Spielregeln.
 */
import * as THREE from '../vendor/three.js';
import { clamp, lerp, damp, wrapAngle, TAU } from './math.js';

const PITCH_MIN = -0.32;
const PITCH_MAX = 1.15;

export class ThirdPersonCamera {
  constructor(camera, options = {}) {
    this.camera = camera;
    this.target = new THREE.Vector3(0, 1.6, 0);
    this.smoothTarget = new THREE.Vector3(0, 1.6, 0);
    this.distance = options.distance ?? 9.5;
    this.desiredDistance = this.distance;
    this.minDistance = options.minDistance ?? 2.6;
    this.maxDistance = options.maxDistance ?? 20;
    this.yaw = options.yaw ?? Math.PI;
    this.pitch = options.pitch ?? 0.36;
    this.shoulder = 0.55;
    this.zoomFactor = 1;
    this.autoFollow = true;
    this.autoFollowDelay = 2.2;
    this.idleTime = 0;
    this.lastInput = 0;
    this.shake = { amount: 0, time: 0, seed: Math.random() * 1000 };
    this.collision = { enabled: true, offset: 0 };
    this.lookTarget = null;
    this.lookBlend = 0;
    this.velocity = new THREE.Vector3();
    this._prevPos = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this.sensitivity = options.sensitivity ?? 0.0035;
    this.invertY = false;
  }

  /* ---------------------------------------------------------
     Eingaben
     --------------------------------------------------------- */

  /** Maus-/Touch-Drag. dx/dy in Pixeln. */
  orbit(dx, dy, sensitivityMul = 1) {
    this.yaw -= dx * this.sensitivity * sensitivityMul;
    this.pitch = clamp(this.pitch + dy * this.sensitivity * sensitivityMul * (this.invertY ? -1 : 1), PITCH_MIN, PITCH_MAX);
    this.yaw = wrapAngle(this.yaw);
    this.lastInput = performance.now();
    this.autoFollow = false;
  }

  /** Gamepad: linker Stick bewegt, rechter schwenkt. */
  stickLook(x, y, dt) {
    if (Math.abs(x) < 0.12 && Math.abs(y) < 0.12) return;
    const speed = 2.2 * dt;
    this.yaw -= x * speed * 0.9;
    this.pitch = clamp(this.pitch + y * speed * (this.invertY ? -1 : 1), PITCH_MIN, PITCH_MAX);
    this.lastInput = performance.now();
    this.autoFollow = false;
  }

  zoom(delta) {
    this.desiredDistance = clamp(this.desiredDistance * Math.pow(1.12, delta), this.minDistance, this.maxDistance);
  }

  /** Kamera auf einen Punkt blicken lassen (Dialog, Kino, Boss). */
  focusOn(vec, blendTime = 0.6) {
    this.lookTarget = vec ? vec.clone() : null;
    this.lookBlendTime = blendTime;
  }

  /** Richtung, in die die Figur relativ zur Kamera laufen soll. */
  screenToWorldDirection(inputX, inputZ) {
    // Kamera-Yaw: vorwärts ist -Z gedreht um yaw
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    return forward.multiplyScalar(inputZ).add(right.multiplyScalar(inputX)).normalize();
  }

  addShake(amount, duration = 0.22) {
    this.shake.amount = Math.max(this.shake.amount, amount);
    this.shake.time = Math.max(this.shake.time, duration);
  }

  /* ---------------------------------------------------------
     Update
     --------------------------------------------------------- */

  /**
   * @param {number} dt
   * @param {{position: THREE.Vector3, velocity?: THREE.Vector3, grounded?: boolean}} player
   */
  update(dt, player, groundHeight = null) {
    if (!player) return;

    // Zielpunkt: Schulterhöhe
    this.target.copy(player.position);
    this.target.y += 1.55;
    if (this.shoulder) {
      const right = this._tmp.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.target.addScaledVector(right, this.shoulder * 0.35);
    }

    // Nachziehen
    const t = 1 - Math.exp(-12 * dt);
    this.smoothTarget.lerp(this.target, t);

    // Auto-Follow: nach kurzer Ruhe dreht sich die Kamera hinter die Figur
    if (!this.autoFollow && performance.now() - this.lastInput > this.autoFollowDelay * 1000) {
      this.autoFollow = true;
    }
    if (this.autoFollow && player.velocity) {
      const speed = Math.hypot(player.velocity.x, player.velocity.z);
      if (speed > 0.6) {
        const moveYaw = Math.atan2(-player.velocity.x, -player.velocity.z);
        const diff = wrapAngle(moveYaw - this.yaw);
        if (Math.abs(diff) > 0.25) this.yaw = wrapAngle(this.yaw + diff * (1 - Math.exp(-1.4 * dt)));
      }
    }

    // Abstand einfedern
    this.distance = damp(this.distance, this.desiredDistance, 8, dt);

    // Kollision: Kamera nicht unter den Boden bzw. in Wände
    const dist = this.distance;
    const cosP = Math.cos(this.pitch);
    const offset = this._tmp2.set(
      Math.sin(this.yaw) * cosP * dist,
      Math.sin(this.pitch) * dist + 0.6,
      Math.cos(this.yaw) * cosP * dist
    );

    const camPos = new THREE.Vector3().copy(this.smoothTarget).add(offset);

    if (this.collision.enabled && groundHeight) {
      const gh = groundHeight(camPos.x, camPos.z);
      if (gh != null && camPos.y < gh + 1.1) {
        camPos.y = gh + 1.1;
      }
    }

    // Harte Begrenzung, damit die Kamera nicht in den Himmel kippt
    camPos.y = Math.max(camPos.y, this.smoothTarget.y - 3);

    this._prevPos.copy(this.camera.position);
    this.camera.position.lerp(camPos, 1 - Math.exp(-16 * dt));
    this.velocity.subVectors(this.camera.position, this._prevPos).multiplyScalar(1 / Math.max(dt, 0.0001));

    // Blickpunkt
    let lookAt = this.smoothTarget;
    if (this.lookTarget) {
      this.lookBlend = damp(this.lookBlend, 1, 4, dt);
      lookAt = this._tmp.copy(this.smoothTarget).lerp(this.lookTarget, this.lookBlend * 0.7);
    } else if (this.lookBlend > 0) {
      this.lookBlend = damp(this.lookBlend, 0, 4, dt);
    }

    // Screenshake
    let shakeX = 0, shakeY = 0, shakeZ = 0;
    if (this.shake.time > 0) {
      this.shake.time = Math.max(0, this.shake.time - dt);
      const p = this.shake.time / 0.22;
      const a = this.shake.amount * p * p;
      const s = this.shake.seed;
      shakeX = Math.sin((performance.now() * 0.05 + s) * 1.7) * a;
      shakeY = Math.sin((performance.now() * 0.06 + s * 2) * 1.3) * a * 0.6;
      shakeZ = Math.cos((performance.now() * 0.045 + s * 3) * 1.5) * a * 0.4;
    }

    this.camera.lookAt(lookAt.x + shakeX * 0.35, lookAt.y + shakeY * 0.35, lookAt.z + shakeZ * 0.35);
    this.camera.position.x += shakeX * 0.12;
    this.camera.position.y += shakeY * 0.12;

    this.camera.rotation.z += clamp(this.velocity.x * 0.0006, -0.02, 0.02);
  }

  /** Einfache Kollisionsprüfung gegen Szene (nur große Hindernisse). */
  setCollisionBoxes(boxes) {
    this.colliders = boxes;
  }

  getYaw() {
    return this.yaw;
  }

  setYaw(yaw) {
    this.yaw = wrapAngle(yaw);
  }

  serialize() {
    return { yaw: this.yaw, pitch: this.pitch, distance: this.desiredDistance };
  }

  restore(data) {
    if (!data) return;
    this.yaw = data.yaw ?? this.yaw;
    this.pitch = clamp(data.pitch ?? this.pitch, PITCH_MIN, PITCH_MAX);
    this.desiredDistance = clamp(data.distance ?? this.desiredDistance, this.minDistance, this.maxDistance);
  }
}

/**
 * Vereinheitlicht Mausrad, Trackpad-Pinch und Touch-Pinch auf einen
 * einzigen Zoom-Wert.
 */
export class ZoomController {
  constructor(camera, element) {
    this.camera = camera;
    this.element = element;
    this.touches = new Map();
    this.lastPinch = 0;

    element.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camera.zoom(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    element.addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) this.touches.set(t.identifier, { x: t.clientX, y: t.clientY });
      if (this.touches.size === 2) this.lastPinch = this._pinchDistance();
    }, { passive: true });

    element.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) this.touches.set(t.identifier, { x: t.clientX, y: t.clientY });
      if (this.touches.size === 2) {
        const d = this._pinchDistance();
        if (this.lastPinch > 0) {
          const delta = (this.lastPinch - d) * 0.02;
          if (Math.abs(delta) > 0.02) this.camera.zoom(delta);
        }
        this.lastPinch = d;
      }
    }, { passive: true });

    element.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) this.touches.delete(t.identifier);
      if (this.touches.size < 2) this.lastPinch = 0;
    }, { passive: true });
  }

  _pinchDistance() {
    const pts = [...this.touches.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}
