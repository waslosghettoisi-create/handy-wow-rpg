/**
 * ETERNIA · game/world/player.js
 *
 * Die eigene Spielfigur: Bewegung, Kameraausrichtung, Angriffe, Ausweichen.
 *
 * Wichtig — Autorität: Dieses Modul **entscheidet** nichts über Treffer,
 * Schaden oder Beute. Es bewegt die Figur vorausschauend („Prediction"),
 * damit sich die Steuerung direkt anfühlt, und der Server korrigiert per
 * `correction`-Nachricht, wenn die Bewegung unzulässig war. Alles andere
 * (Angriffe, Zauber) wird nur als Absicht gesendet und die Wirkung vom
 * Server zurückgemeldet.
 */
import * as THREE from '../vendor/three.js';
import { clamp, damp, lerp, TAU, wrapAngle } from '../engine/math.js';
import { PLAYER_SPEED } from './constants.js';

const SPRINT_MULT = 1.45;
const DODGE_DISTANCE = 4.2;
const DODGE_DURATION = 0.32;
const DODGE_COOLDOWN = 1.6;

export class PlayerController {
  constructor(game, world) {
    this.game = game;
    this.world = world;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.facing = Math.PI;
    this.speed = PLAYER_SPEED;
    this.sprinting = false;
    this.grounded = true;
    this.jumpHeight = 0;
    this.jumpVelocity = 0;
    this.dodge = { active: false, time: 0, cooldown: 0, dir: new THREE.Vector3() };
    this.stepTimer = 0;
    this.blockedTimer = 0;
    this.animSpeed = 0;
    this.attackAnim = 0;
    this.lastServerPosition = new THREE.Vector3();
    this.pendingCorrection = null;
    this.moveThrottle = null;
  }

  setServerPosition(x, z) {
    // Der Server ist die Wahrheit. Bei kleiner Abweichung weich nachziehen,
    // bei großer (Teleport, Respawn) hart setzen.
    const dist = Math.hypot(x - this.position.x, z - this.position.z);
    if (dist > 4.0) {
      this.position.set(x, this.world.heightAt(x, z), z);
      this.lastServerPosition.set(x, 0, z);
    } else if (dist > 0.8) {
      this.pendingCorrection = { x, z, t: 0.25 };
    }
  }

  teleport(x, z) {
    this.position.set(x, this.world.heightAt(x, z), z);
    this.velocity.set(0, 0, 0);
  }

  jump() {
    if (!this.grounded || this.jumpHeight > 0.01) return;
    this.jumpVelocity = 4.6;
    this.grounded = false;
    this.game.audio?.sfx('step');
  }

  tryDodge(direction) {
    if (this.dodge.cooldown > 0 || this.dodge.active) return false;
    this.dodge.active = true;
    this.dodge.time = DODGE_DURATION;
    this.dodge.cooldown = DODGE_COOLDOWN;
    this.dodge.dir.copy(direction).normalize();
    this.game.audio?.sfx('swing');
    this.game.particles?.burst('dust', this.position, { scale: 0.6 });
    return true;
  }

  triggerAttack() {
    this.attackAnim = 1;
  }

  /* ---------------------------------------------------------
     Update
     --------------------------------------------------------- */

  /**
   * @param {number} dt
   * @param {object} input InputManager
   * @param {object} camera ThirdPersonCamera
   */
  update(dt, input, camera) {
    // Korrektur vom Server langsam anwenden
    if (this.pendingCorrection) {
      const c = this.pendingCorrection;
      c.t -= dt;
      this.position.x = lerp(this.position.x, c.x, 1 - Math.exp(-14 * dt));
      this.position.z = lerp(this.position.z, c.z, 1 - Math.exp(-14 * dt));
      if (c.t <= 0) this.pendingCorrection = null;
    }

    this.dodge.cooldown = Math.max(0, this.dodge.cooldown - dt);
    this.attackAnim = Math.max(0, this.attackAnim - dt * 5);

    // Ausweichen hat Vorrang
    if (this.dodge.active) {
      this.dodge.time -= dt;
      const step = (DODGE_DISTANCE / DODGE_DURATION) * dt;
      const move = this.world.moveWithCollision(
        this.position.x, this.position.z,
        this.position.x + this.dodge.dir.x * step,
        this.position.z + this.dodge.dir.z * step
      );
      this.position.x = move.x;
      this.position.z = move.z;
      if (move.blocked) this.dodge.time = 0;
      if (this.dodge.time <= 0) this.dodge.active = false;
      this.position.y = this.world.heightAt(this.position.x, this.position.z);
      this.syncCameraYaw(camera);
      return;
    }

    // Eingaberichtung in Weltrichtung umrechnen
    const move = input.moveVector();
    const worldDir = camera.screenToWorldDirection(move.x, move.z);
    const mag = clamp(move.magnitude, 0, 1);
    this.sprinting = input.isDown('sprint') && mag > 0.3 && this.game.stamina > 20;

    const speed = this.speed * (this.sprinting ? SPRINT_MULT : 1);
    const targetVx = worldDir.x * speed * mag;
    const targetVz = worldDir.z * speed * mag;

    // Beschleunigung: snappy, aber nicht klebrig
    const accel = 1 - Math.exp(-18 * dt);
    this.velocity.x += (targetVx - this.velocity.x) * accel;
    this.velocity.z += (targetVz - this.velocity.z) * accel;

    if (mag < 0.05) {
      this.velocity.x *= Math.exp(-12 * dt);
      this.velocity.z *= Math.exp(-12 * dt);
    }

    // Bewegung mit Kollision
    const nx = this.position.x + this.velocity.x * dt;
    const nz = this.position.z + this.velocity.z * dt;
    const res = this.world.moveWithCollision(this.position.x, this.position.z, nx, nz);
    if (res.blocked) {
      this.blockedTimer += dt;
      // Nicht kleben bleiben: Geschwindigkeit in Wandrichtung dämpfen
      this.velocity.multiplyScalar(0.6);
    } else {
      this.blockedTimer = 0;
    }
    this.position.x = res.x;
    this.position.z = res.z;

    // Springen (rein kosmetisch, keine Spielregel)
    if (!this.grounded) {
      this.jumpVelocity -= 14 * dt;
      this.jumpHeight += this.jumpVelocity * dt;
      if (this.jumpHeight <= 0) {
        this.jumpHeight = 0;
        this.jumpVelocity = 0;
        this.grounded = true;
        this.game.particles?.burst('dust', this.position, { scale: 0.4 });
      }
    }
    this.position.y = this.world.heightAt(this.position.x, this.position.z) + this.jumpHeight;

    // Blickrichtung
    const speed2d = Math.hypot(this.velocity.x, this.velocity.z);
    this.animSpeed = speed2d;
    if (speed2d > 0.4) {
      const target = Math.atan2(this.velocity.x, this.velocity.z);
      this.facing = damp(this.facing, this.facing + wrapAngle(target - this.facing), 16, dt);
    } else if (this.game.targetActor && this.game.targetActor.root) {
      const t = this.game.targetActor.root.position;
      const target = Math.atan2(t.x - this.position.x, t.z - this.position.z);
      this.facing = damp(this.facing, this.facing + wrapAngle(target - this.facing), 8, dt);
    }

    // Schritte und Staub
    if (speed2d > 0.8) {
      this.stepTimer -= dt * speed2d;
      if (this.stepTimer <= 0) {
        this.stepTimer = 1.6;
        this.game.audio?.sfx('step');
        if (this.sprinting) this.game.particles?.burst('dust', this.position, { scale: 0.35 });
      }
    }

    this.syncCameraYaw(camera);

    // Bewegung an den Server melden (gedrosselt)
    if (this.moveThrottle) this.moveThrottle.push(this.position.x, this.position.z);
  }

  syncCameraYaw(camera) {
    if (this.actor && this.actor.root) {
      this.actor.root.rotation.y = this.facing;
    }
  }

  /** Blickrichtung als Einheitsvektor (für Angriffskegel-Anzeige). */
  forwardVector() {
    return { x: Math.sin(this.facing), z: Math.cos(this.facing) };
  }

  /** Aktuelle Position als einfaches Objekt (wird von der Kamera genutzt). */
  asCameraTarget() {
    return {
      position: this.position,
      velocity: this.velocity,
      grounded: this.grounded
    };
  }
}
