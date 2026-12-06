/**
 * ETERNIA · game/world/actors.js
 *
 * Verwaltung aller Figuren in der Szene: Spielerfiguren (auch Mitspieler),
 * Gegner, NPCs, Bodenbeute.
 *
 * Kernaufgabe: **Interpolation**. Der Server schickt ~10 Zustände pro
 * Sekunde, der Bildschirm läuft mit 60. Ohne Zwischenrechnung würden sich
 * Figuren ruckartig bewegen. Hier wird jeder Zustand mit Zeitstempel
 * gepuffert und die Figur dazwischen weich gezeichnet — dabei bleibt der
 * Server die Wahrheit, der Client glättet nur.
 */
import * as THREE from '../vendor/three.js';
import {
  buildMobMesh, buildPlayerFigure, animateFigure, flashFigure,
  makeHealthBar, makeNameplate, CLASS_LOOKS
} from './figures.js';
import { MOBS, levelColor, isBoss } from '../data/mobs.js';
import { NPCS } from '../data/npcs.js';
import { ITEMS, RARITIES } from '../data/items.js';
import { damp, clamp, lerp, wrapAngle, TAU } from '../engine/math.js';

/** Wie lange alte Zustände aufbewahrt werden (ms). */
const BUFFER_MS = 400;
/** Ab dieser Entfernung wird die Figur weich eingeblendet. */
const FADE_DISTANCE = 240;

export class Actor {
  constructor(id, kind) {
    this.id = id;
    this.kind = kind;            // player | enemy | npc | loot
    this.root = null;
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.facing = 0;
    this.buffer = [];            // [{ t, x, z, facing }]
    this.hp = 1;
    this.hpMax = 1;
    this.level = 1;
    this.name = '';
    this.def = null;
    this.state = 'idle';
    this.attackT = 0;
    this.hitFlash = 0;
    this.dead = false;
    this.selected = false;
    this.decor = {};
    this.lastUpdate = performance.now();
  }

  pushState(x, z, facing, serverTime = Date.now()) {
    this.buffer.push({ t: serverTime, x, z, facing });
    if (this.buffer.length > 12) this.buffer.shift();
    this.lastUpdate = performance.now();
  }

  /** Interpolierte Position zum aktuellen Zeitpunkt. */
  sample(now, clockOffset = 0) {
    if (!this.buffer.length) return null;
    const t = now + clockOffset;
    // Der Server läuft ~100 ms voraus: wir zeigen die Vergangenheit.
    const renderTime = t - 120;
    const buf = this.buffer;
    if (buf.length === 1) return buf[0];
    if (renderTime <= buf[0].t) return buf[0];
    if (renderTime >= buf[buf.length - 1].t) return buf[buf.length - 1];
    for (let i = 1; i < buf.length; i++) {
      if (buf[i].t >= renderTime) {
        const a = buf[i - 1];
        const b = buf[i];
        const span = Math.max(1, b.t - a.t);
        const f = clamp((renderTime - a.t) / span, 0, 1);
        return {
          x: lerp(a.x, b.x, f),
          z: lerp(a.z, b.z, f),
          facing: a.facing + shortestAngle(a.facing, b.facing) * f
        };
      }
    }
    return buf[buf.length - 1];
  }

  dispose(scene) {
    if (this.root) {
      scene.remove(this.root);
      this.root.traverse((o) => {
        if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      });
    }
  }
}

export class ActorManager {
  constructor(scene, game) {
    this.scene = scene;
    this.game = game;
    this.actors = new Map();
    this.playerId = null;
    this.clockOffset = 0;
    this.nameplateDistance = 34;
    this.selectionRing = this.buildSelectionRing();
    scene.add(this.selectionRing);
    this.corpseTimer = new Map();
  }

  buildSelectionRing() {
    const geo = new THREE.RingGeometry(0.85, 1.05, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffd060, transparent: true, opacity: 0.65,
      depthWrite: false, side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.visible = false;
    geo.userData.shared = false;
    return ring;
  }

  /* ---------------------------------------------------------
     Spielerfiguren
     --------------------------------------------------------- */

  ensurePlayer(view, isSelf = false) {
    const id = 'p' + view.id;
    let actor = this.actors.get(id);
    if (!actor) {
      actor = new Actor(id, 'player');
      actor.characterId = view.characterId;
      actor.name = view.name || 'Wanderer';
      actor.level = view.level || 1;
      actor.cls = view.cls || 'warrior';
      actor.isSelf = isSelf;
      actor.root = buildPlayerFigure(actor.cls);
      actor.root.position.set(view.x || 0, this.groundAt(view.x || 0, view.z || 0), view.z || 0);
      this.scene.add(actor.root);
      actor.healthBar = makeHealthBar({ color: isSelf ? '#4a9ae0' : '#6ad86a' });
      actor.healthBar.position.set(0, 2.45, 0);
      actor.root.add(actor.healthBar);
      if (!isSelf) {
        actor.plate = makeNameplate(actor.name, { color: '#cfe8ff', level: actor.level, levelColor: levelColor(actor.level, this.game.player?.level || 1) });
        actor.plate.position.set(0, 2.9, 0);
        actor.root.add(actor.plate);
      }
      this.actors.set(id, actor);
    }
    actor.name = view.name || actor.name;
    actor.level = view.level || actor.level;
    actor.hp = view.hp ?? actor.hp;
    actor.hpMax = view.maxHp ?? actor.hpMax;
    if (view.x != null) actor.pushState(view.x, view.z, view.facing || 0);
    if (isSelf) this.playerId = id;
    return actor;
  }

  removePlayer(id) {
    const actor = this.actors.get('p' + id);
    if (!actor) return;
    actor.dispose(this.scene);
    this.actors.delete('p' + id);
  }

  /* ---------------------------------------------------------
     Gegner
     --------------------------------------------------------- */

  ensureEnemy(view) {
    const id = 'e' + view.id;
    let actor = this.actors.get(id);
    const mobDef = MOBS[view.type];
    if (!actor) {
      actor = new Actor(id, 'enemy');
      actor.def = mobDef || null;
      actor.name = view.name || mobDef?.name || view.type;
      actor.type = view.type;
      actor.level = mobDef?.level?.[0] || 1;
      actor.root = buildMobMesh(view.type);
      if (!actor.root) {
        // Unbekannter Gegnertyp: einfache Ersatzfigur, damit nichts fehlt
        actor.root = buildMobMesh('wolf');
        actor.root.scale.setScalar(0.8);
      }
      actor.root.position.set(view.x || 0, this.groundAt(view.x || 0, view.z || 0), view.z || 0);
      this.scene.add(actor.root);

      actor.healthBar = makeHealthBar({ color: levelColor(actor.level, this.game.player?.level || 1) });
      actor.healthBar.position.set(0, (actor.root.userData.anim?.height || 2) + 0.5, 0);
      actor.root.add(actor.healthBar);

      if (isBoss(mobDef)) {
        actor.plate = makeNameplate(`☠ ${actor.name}`, { color: '#ff9a5a', level: actor.level });
        actor.plate.scale.set(4.2, 1.05, 1);
      } else {
        actor.plate = makeNameplate(actor.name, {
          color: mobDef?.elite ? '#ffc060' : '#e8e0d8',
          level: actor.level,
          levelColor: levelColor(actor.level, this.game.player?.level || 1)
        });
      }
      actor.plate.position.set(0, (actor.root.userData.anim?.height || 2) + 1.0, 0);
      actor.root.add(actor.plate);

      actor.plate.visible = false;
      this.actors.set(id, actor);
    }
    actor.hp = view.hp ?? actor.hp;
    actor.hpMax = view.maxHp ?? actor.hpMax;
    if (view.x != null) actor.pushState(view.x, view.z, view.facing || 0);
    return actor;
  }

  removeEnemy(id, death = false) {
    const actor = this.actors.get('e' + id);
    if (!actor) return;
    if (death && actor.root) {
      // Leiche kurz liegen lassen, dann entfernen
      actor.dead = true;
      actor.root.rotation.z = Math.PI / 2.2 * (Math.random() < 0.5 ? 1 : -1);
      actor.root.position.y = this.groundAt(actor.position.x, actor.position.z) + 0.15;
      if (actor.plate) actor.plate.visible = false;
      if (actor.healthBar) actor.healthBar.visible = false;
      this.corpseTimer.set(actor.id, setTimeout(() => {
        actor.dispose(this.scene);
        this.actors.delete(actor.id);
        this.corpseTimer.delete(actor.id);
      }, 3200));
      return;
    }
    if (this.corpseTimer.has(actor.id)) clearTimeout(this.corpseTimer.get(actor.id));
    actor.dispose(this.scene);
    this.actors.delete('e' + id);
  }

  /* ---------------------------------------------------------
     NPCs
     --------------------------------------------------------- */

  spawnNpcs(list) {
    for (const npc of list) {
      const id = 'n' + npc.id;
      let actor = this.actors.get(id);
      if (actor) continue;
      actor = new Actor(id, 'npc');
      actor.npc = npc;
      actor.name = npc.name;
      actor.root = buildNpcFigure(npc);
      const y = this.groundAt(npc.x, npc.z);
      actor.root.position.set(npc.x, y, npc.z);
      actor.root.rotation.y = npc.rotation ?? Math.PI;
      this.scene.add(actor.root);
      actor.plate = makeNameplate(npc.name, { color: npc.attitude === 'neutral' ? '#e0c060' : '#a8e8a8' });
      actor.plate.position.set(0, 2.5, 0);
      actor.root.add(actor.plate);
      actor.questMark = null;
      if (npc.quests?.length) {
        actor.questMark = makeNameplate('❗', { color: '#ffd060' });
        actor.questMark.scale.set(0.5, 0.5, 1);
        actor.questMark.position.set(0, 3.0, 0);
        actor.root.add(actor.questMark);
      }
      actor.basePosition = new THREE.Vector3(npc.x, y, npc.z);
      actor.wanderPhase = Math.random() * TAU;
      this.actors.set(id, actor);
    }
  }

  /* ---------------------------------------------------------
     Bodenbeute
     --------------------------------------------------------- */

  spawnLoot(x, z, itemId, amount = 1) {
    const item = ITEMS[itemId] || { name: itemId, icon: '◆', rarity: 'common' };
    const rarity = RARITIES[item.rarity] || RARITIES.common;
    const group = new THREE.Group();

    // Leuchtender Strahl
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(rarity.color), transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 2.4, 6, 1, true), beamMat);
    beam.position.y = 1.2;
    group.add(beam);

    // Gegenstand (vereinfacht)
    const token = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(rarity.color), emissive: new THREE.Color(rarity.color), emissiveIntensity: 0.5, roughness: 0.3 })
    );
    token.position.y = 0.45;
    group.add(token);

    const plate = makeNameplate(`${item.name}${amount > 1 ? ' ×' + amount : ''}`, { color: rarity.color });
    plate.scale.set(2.0, 0.5, 1);
    plate.position.y = 1.4;
    group.add(plate);

    group.position.set(x, this.groundAt(x, z), z);
    group.userData = { kind: 'loot', itemId, amount };
    group.traverse(o => { o.userData.lootRoot = group; });
    this.scene.add(group);

    const actor = new Actor('loot' + (++this._lootSeq || (this._lootSeq = 1)), 'loot');
    actor.root = group;
    actor.position.set(x, group.position.y, z);
    actor.itemId = itemId;
    actor.name = item.name;
    this.actors.set(actor.id, actor);
    setTimeout(() => {
      if (this.actors.get(actor.id) === actor) {
        this.actors.delete(actor.id);
        this.scene.remove(group);
        group.traverse(o => { if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } if (o.geometry) o.geometry.dispose(); });
      }
    }, 60000);
    return actor;
  }

  /* ---------------------------------------------------------
     Abfragen
     --------------------------------------------------------- */

  get(id) {
    return this.actors.get(id);
  }

  getPlayerActor() {
    return this.playerId ? this.actors.get(this.playerId) : null;
  }

  enemies() {
    return [...this.actors.values()].filter(a => a.kind === 'enemy' && !a.dead);
  }

  npcs() {
    return [...this.actors.values()].filter(a => a.kind === 'npc');
  }

  loot() {
    return [...this.actors.values()].filter(a => a.kind === 'loot');
  }

  /** Nächster Gegner zu einer Position (für automatisches Zielen). */
  nearestEnemy(x, z, maxDistance = 16) {
    let best = null;
    let bestD = maxDistance;
    for (const enemy of this.enemies()) {
      const d = Math.hypot(enemy.position.x - x, enemy.position.z - z);
      if (d < bestD) { bestD = d; best = enemy; }
    }
    return best;
  }

  /** Gegner im Blickkegel (vor dem Spieler). */
  enemyInFront(x, z, facing, maxDistance = 18, arc = Math.PI / 2.2) {
    let best = null;
    let bestScore = Infinity;
    for (const enemy of this.enemies()) {
      const dx = enemy.position.x - x;
      const dz = enemy.position.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDistance || dist < 0.01) continue;
      const angle = Math.abs(wrapAngle(Math.atan2(dx, dz) - facing));
      if (angle > arc) continue;
      const score = dist * (1 + angle);
      if (score < bestScore) { bestScore = score; best = enemy; }
    }
    return best;
  }

  /** NPC in Reichweite. */
  nearestNpc(x, z, maxDistance = 3.5) {
    let best = null;
    let bestD = maxDistance;
    for (const npc of this.npcs()) {
      const d = Math.hypot(npc.root.position.x - x, npc.root.position.z - z);
      if (d < bestD) { bestD = d; best = npc; }
    }
    return best;
  }

  nearestLoot(x, z, maxDistance = 3.0) {
    let best = null;
    let bestD = maxDistance;
    for (const l of this.loot()) {
      const d = Math.hypot(l.root.position.x - x, l.root.position.z - z);
      if (d < bestD) { bestD = d; best = l; }
    }
    return best;
  }

  groundAt(x, z) {
    return this.game.world?.terrain?.heightAt(x, z) ?? 0;
  }

  /* ---------------------------------------------------------
     Auswahl
     --------------------------------------------------------- */

  select(actor) {
    this.selected = actor || null;
    if (actor) {
      this.selectionRing.visible = true;
      const scale = actor.kind === 'enemy' && isBoss(actor.def) ? 2.4 : actor.kind === 'npc' ? 1.1 : 1.2;
      this.selectionRing.scale.setScalar(scale);
    } else {
      this.selectionRing.visible = false;
    }
  }

  /* ---------------------------------------------------------
     Frame
     --------------------------------------------------------- */

  update(dt, time) {
    const now = Date.now();
    const camPos = this.game.renderer?.camera.position;
    const playerLevel = this.game.player?.level || 1;
    const self = this.getPlayerActor();

    for (const actor of this.actors.values()) {
      if (actor.kind === 'loot') {
        // Beute dreht sich und schwebt
        if (actor.root) {
          actor.root.rotation.y += dt * 1.4;
          const token = actor.root.children[1];
          if (token) token.position.y = 0.45 + Math.sin(time * 2.4 + actor.root.position.x) * 0.08;
        }
        continue;
      }

      if (actor.kind === 'npc') {
        // NPCs schlendern langsam um ihren Standplatz
        if (actor.basePosition) {
          actor.wanderPhase = (actor.wanderPhase || 0) + dt * 0.35;
          const bx = actor.basePosition.x + Math.cos(actor.wanderPhase) * 1.2;
          const bz = actor.basePosition.z + Math.sin(actor.wanderPhase * 0.7) * 1.0;
          actor.root.position.x = damp(actor.root.position.x, bx, 0.6, dt);
          actor.root.position.z = damp(actor.root.position.z, bz, 0.6, dt);
          actor.root.position.y = this.groundAt(actor.root.position.x, actor.root.position.z);
          // Blickrichtung = Bewegungsrichtung. Die Figuren schauen nach +Z
          // (Augen bei z > 0), deshalb **ohne** Drehung um π.
          actor.root.rotation.y = damp(actor.root.rotation.y, Math.atan2(
            bx - actor.root.position.x, bz - actor.root.position.z), 2, dt);
        }
        animateFigure(actor.root, dt, { speed: 0.4, state: 'idle', attackT: 0 });
        if (actor.plate && camPos) {
          actor.plate.visible = actor.root.position.distanceTo(camPos) < this.nameplateDistance;
        }
        continue;
      }

      // Spieler/Gegner: interpolieren
      const sample = actor.sample(now, 0);
      if (sample) {
        const prevX = actor.position.x;
        const prevZ = actor.position.z;
        actor.target.set(sample.x, 0, sample.z);
        const dist = Math.hypot(sample.x - actor.position.x, sample.z - actor.position.z);
        // Weiche Bewegung; bei großen Sprüngen (Teleport) direkt setzen
        if (dist > 12) {
          actor.position.set(sample.x, 0, sample.z);
        } else {
          const k = 1 - Math.exp(-18 * dt);
          actor.position.x += (sample.x - actor.position.x) * k;
          actor.position.z += (sample.z - actor.position.z) * k;
        }
        const vx = (actor.position.x - prevX) / Math.max(0.001, dt);
        const vz = (actor.position.z - prevZ) / Math.max(0.001, dt);
        actor.velocity.set(vx, 0, vz);
        actor.speed = Math.hypot(vx, vz);
        actor.facing = sample.facing;
      }

      if (actor.root) {
        const groundY = this.groundAt(actor.position.x, actor.position.z);
        const hovering = actor.root.userData.anim?.kind === 'floating' || actor.root.userData.anim?.kind === 'bird';
        actor.root.position.set(
          actor.position.x,
          hovering ? groundY + 1.2 : groundY,
          actor.position.z
        );
        if (actor.isSelf && actor.velocity.lengthSq() > 0.1) {
          // Wie bei den anderen Figuren: +Z ist vorn. `PlayerController`
          // setzt die Drehung zusätzlich jeden Frame (`syncCameraYaw`); beide
          // Stellen müssen dieselbe Formel nutzen, sonst zappelt die Figur.
          actor.root.rotation.y = damp(actor.root.rotation.y, Math.atan2(actor.velocity.x, actor.velocity.z), 14, dt);
        } else {
          actor.root.rotation.y = actor.facing;
        }
        if (actor.attackT > 0) actor.attackT = Math.max(0, actor.attackT - dt * 2.6);

        animateFigure(actor.root, dt, {
          speed: actor.speed || 0,
          state: actor.dead ? 'dead' : 'idle',
          attackT: actor.attackT
        });

        // Trefferblitz zurücknehmen
        if (actor.hitFlash > 0) {
          actor.hitFlash = Math.max(0, actor.hitFlash - dt);
          if (actor.hitFlash === 0 && actor.root) {
            actor.root.traverse(o => {
              if (o.isMesh && o.material && o.material.emissive && o.material.userData.baseColor) {
                o.material.emissive.setRGB(0, 0, 0);
              }
            });
          }
        }

        // Lebensbalken
        if (actor.healthBar && actor.hpMax > 0) {
          const pct = clamp(actor.hp / actor.hpMax, 0, 1);
          actor.healthBar.userData.setValue(pct, actor.kind === 'enemy'
            ? levelColor(actor.level, playerLevel)
            : (actor.isSelf ? '#4a9ae0' : '#6ad86a'));
          actor.healthBar.visible = pct < 0.999 && !actor.dead;
        }

        // Namensschilder nur in der Nähe
        if (actor.plate && camPos) {
          const d = actor.root.position.distanceTo(camPos);
          const near = d < this.nameplateDistance;
          actor.plate.visible = near && !actor.dead;
          if (actor.hp < actor.hpMax && d < this.nameplateDistance) actor.plate.visible = true;
        }

        // Ausblenden ganz ferner Figuren (spart Zeichenaufrufe)
        if (camPos) {
          const d = actor.root.position.distanceTo(camPos);
          if (d > FADE_DISTANCE) actor.root.visible = false;
          else if (!actor.root.visible) actor.root.visible = true;
        }
        actor.root.visible = !(actor.farHidden);
      }
    }

    // Auswahlring nachführen
    if (this.selected && this.selected.root && !this.selected.dead) {
      this.selectionRing.position.set(
        this.selected.root.position.x,
        this.selectionRing.position.y = this.groundAt(this.selected.root.position.x, this.selected.root.position.z) + 0.05,
        this.selected.root.position.z
      );
      this.selectionRing.position.y = this.groundAt(this.selected.root.position.x, this.selected.root.position.z) + 0.05;
      this.selectionRing.rotation.z += dt * 0.8;
    } else if (this.selected) {
      this.selectionRing.visible = false;
    }
  }

  dispose() {
    for (const actor of this.actors.values()) actor.dispose(this.scene);
    this.actors.clear();
    this.scene.remove(this.selectionRing);
    this.selectionRing.geometry.dispose();
    this.selectionRing.material.dispose();
    for (const timer of this.corpseTimer.values()) clearTimeout(timer);
    this.corpseTimer.clear();
  }
}

/* =========================================================
   NPC-Figuren
   ========================================================= */

function buildNpcFigure(npc) {
  const look = npc.look || { cloth: '#6a6a6a', metal: '#9a9a9a', height: 1.0, prop: null };
  const plan = { height: 1.75 * (look.height || 1), torso: 0.4, head: 0.24, stance: 0.32 };
  // Fürs Aussehen nutzen wir dieselbe Baulogik wie bei Gegnern: ein
  // „Zweibeiner" mit Kleidungsfarbe und Requisite.
  const root = buildNpcFromParts(npc, look, plan);
  root.userData.anim.kind = 'biped';
  root.userData.anim.phase = Math.random() * TAU;
  root.userData.anim.moveSpeed = 0;
  root.userData.anim.legParts = [
    { group: root.userData.anim.legLeft, side: -1 },
    { group: root.userData.anim.legRight, side: 1 }
  ];
  root.userData.anim.arms = [
    { group: root.userData.anim.armLeft, side: -1 },
    { group: root.userData.anim.armRight, side: 1 }
  ];
  return root;
}

function buildNpcFromParts(npc, look, plan) {
  const H = plan.height;
  const root = new THREE.Group();
  const body = new THREE.Group();
  const legs = new THREE.Group();

  const clothMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(look.cloth || '#6a6a6a'), roughness: 0.95
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(look.metal || '#9a9a9a'), metalness: 0.5, roughness: 0.5
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc89870, roughness: 0.85 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(plan.torso, H * 0.42, plan.torso * 0.7), clothMat);
  torso.position.y = H * 0.62;
  torso.castShadow = true;
  body.add(torso);

  if (look.robe) {
    const robe = new THREE.Mesh(new THREE.CylinderGeometry(plan.torso * 0.5, plan.torso * 1.1, H * 0.6, 8), clothMat);
    robe.position.y = H * 0.34;
    robe.castShadow = true;
    body.add(robe);
  }
  if (look.apron) {
    const apron = new THREE.Mesh(new THREE.BoxGeometry(plan.torso * 0.8, H * 0.3, 0.04), new THREE.MeshStandardMaterial({ color: 0x6a5a44, roughness: 1 }));
    apron.position.set(0, H * 0.5, plan.torso * 0.38);
    body.add(apron);
  }

  const headY = H * 0.62 + H * 0.21 + plan.head * 0.6;
  const head = new THREE.Mesh(new THREE.SphereGeometry(plan.head, 10, 8), skinMat);
  head.position.y = headY;
  head.castShadow = true;
  body.add(head);

  // Augen als dunkle Punkte
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(plan.head * 0.12, 5, 4),
      new THREE.MeshBasicMaterial({ color: 0x202830 }));
    eye.position.set(sx * plan.head * 0.35, headY + plan.head * 0.12, plan.head * 0.85);
    body.add(eye);
  }

  if (look.helm) {
    const helm = new THREE.Mesh(new THREE.CylinderGeometry(plan.head * 1.14, plan.head * 1.2, plan.head * 0.7, 8), metalMat);
    helm.position.y = headY + plan.head * 0.4;
    helm.castShadow = true;
    body.add(helm);
  }

  // Arme
  const armLen = H * 0.34;
  const armLeft = new THREE.Group();
  armLeft.position.set(-(plan.torso * 0.62), H * 0.78, 0);
  const armLeftMesh = new THREE.Mesh(new THREE.BoxGeometry(plan.torso * 0.24, armLen, plan.torso * 0.24), look.robe ? clothMat : skinMat);
  armLeftMesh.position.y = -armLen * 0.5;
  armLeftMesh.castShadow = true;
  armLeft.add(armLeftMesh);
  body.add(armLeft);

  const armRight = new THREE.Group();
  armRight.position.set(plan.torso * 0.62, H * 0.78, 0);
  const armRightMesh = armLeftMesh.clone();
  armRight.add(armRightMesh);
  body.add(armRight);

  // Beine
  const legLen = H * 0.42;
  const legLeft = new THREE.Group();
  legLeft.position.set(-plan.stance * 0.5, H * 0.42, 0);
  const legLeftMesh = new THREE.Mesh(new THREE.BoxGeometry(plan.torso * 0.26, legLen, plan.torso * 0.26), clothMat);
  legLeftMesh.position.y = -legLen * 0.5;
  legLeftMesh.castShadow = true;
  legLeft.add(legLeftMesh);
  legs.add(legLeft);

  const legRight = new THREE.Group();
  legRight.position.set(plan.stance * 0.5, H * 0.42, 0);
  legRight.add(legLeftMesh.clone());
  legs.add(legRight);

  // Requisite
  const prop = buildProp(look.prop, metalMat, clothMat, H);
  if (prop) {
    prop.position.set(0, -armLen - 0.05, 0.05);
    armRight.add(prop);
  }

  if (look.cape) {
    const cape = new THREE.Mesh(new THREE.PlaneGeometry(plan.torso * 1.7, H * 0.55),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(look.cloth), side: THREE.DoubleSide, roughness: 1 }));
    cape.position.set(0, H * 0.6, plan.torso * 0.45);
    cape.rotation.x = 0.1;
    body.add(cape);
    body.userData.cape = cape;
  }

  root.add(body);
  root.add(legs);
  root.userData.anim = {
    kind: 'biped', body, legs, head, headY, armLeft, armRight, legLeft, legRight,
    height: H, phase: 0, moveSpeed: 0
  };
  return root;
}

function buildProp(prop, metalMat, clothMat, H) {
  if (!prop) return null;
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3320, roughness: 0.9 });
  switch (prop) {
    case 'spear':
      g.add(mkCyl(0.03, 0.03, H * 1.1, wood, 0, H * 0.2, 0));
      g.add(mkCone(0.06, 0.24, metalMat, 0, H * 0.78, 0));
      break;
    case 'sword':
      g.add(mkCyl(0.04, 0.04, 0.2, wood, 0, 0, 0));
      g.add(mkBox(0.05, 0.05, 0.9, metalMat, 0, -0.05, -0.5));
      break;
    case 'hammer':
      g.add(mkCyl(0.035, 0.035, 0.7, wood, 0, -0.2, 0));
      g.add(mkBox(0.24, 0.16, 0.16, metalMat, 0, -0.05, 0));
      break;
    case 'pickaxe':
      g.add(mkCyl(0.03, 0.03, 0.8, wood, 0, -0.2, 0));
      g.add(mkBox(0.5, 0.06, 0.06, metalMat, 0, 0.18, 0));
      break;
    case 'bag':
      g.add(mkBox(0.34, 0.3, 0.2, clothMat, 0, -0.1, 0.1));
      break;
    case 'basket':
      g.add(mkCyl(0.2, 0.16, 0.22, clothMat, 0, -0.15, 0.1));
      break;
    case 'tankard':
      g.add(mkCyl(0.08, 0.07, 0.16, metalMat, 0, -0.1, 0.08));
      break;
    case 'lute':
      g.add(mkBox(0.26, 0.34, 0.08, wood, 0, -0.1, 0.1));
      g.add(mkCyl(0.03, 0.03, 0.5, wood, 0, 0.22, 0.1));
      break;
    case 'book':
      g.add(mkBox(0.28, 0.06, 0.2, clothMat, 0, -0.06, 0.12));
      break;
    case 'staff':
      g.add(mkCyl(0.03, 0.04, H * 1.2, wood, 0, H * 0.25, 0));
      break;
    case 'flask':
      g.add(mkCyl(0.07, 0.09, 0.16, metalMat, 0, -0.1, 0.1));
      break;
    case 'pitchfork':
      g.add(mkCyl(0.03, 0.03, H * 1.05, wood, 0, H * 0.18, 0));
      break;
    case 'bowl':
      g.add(mkCyl(0.16, 0.12, 0.08, metalMat, 0, -0.12, 0.1));
      break;
    case 'letter':
      g.add(mkBox(0.18, 0.02, 0.12, clothMat, 0, -0.08, 0.1));
      break;
    case 'bow':
      g.add(mkCyl(0.02, 0.02, 0.9, wood, 0, 0, 0));
      break;
    case 'rod':
      g.add(mkCyl(0.015, 0.025, H * 1.1, wood, 0, H * 0.25, 0));
      break;
    case 'ledger':
      g.add(mkBox(0.3, 0.07, 0.22, clothMat, 0, -0.06, 0.12));
      break;
    case 'gavel':
      g.add(mkCyl(0.02, 0.02, 0.24, wood, 0, -0.1, 0.08));
      g.add(mkBox(0.12, 0.08, 0.08, metalMat, 0, 0.02, 0.08));
      break;
    case 'banner':
      g.add(mkCyl(0.02, 0.02, 1.6, wood, 0, 0.2, 0));
      g.add(mkBox(0.3, 0.6, 0.02, clothMat, 0.16, 0.5, 0));
      break;
    case 'greatsword':
      g.add(mkBox(0.07, 0.07, 1.2, metalMat, 0, -0.1, -0.6));
      break;
    default:
      return null;
  }
  return g;
}

function mkBox(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function mkCyl(rt, rb, h, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 6), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function mkCone(r, h, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function shortestAngle(from, to) {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
