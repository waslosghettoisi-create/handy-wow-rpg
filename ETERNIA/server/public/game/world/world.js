/**
 * ETERNIA · game/world/world.js
 *
 * Baut eine Zone vollständig auf und hält sie am Leben:
 *   Gelände → Städte → Vegetation → Sammelknoten → NPCs → Figuren → Licht
 *
 * Zusätzlich:
 *  - Kollisionsabfrage für Spielerbewegung (Häuser, Felsen, Wasser)
 *  - Tag/Nacht-Anbindung (Laternen, Fenster, Feuerstellen)
 *  - Umgebungsgeräusche je Biom und Nähe (Feuer, Wasser)
 *
 * Die Welt kennt keine Regeln. Sie zeigt, was `game` ihr sagt.
 */
import * as THREE from '../vendor/three.js';
import { buildZoneTerrain } from './terrain.js';
import { decorateZone } from './props.js';
import { buildTownsForZone } from './towns.js';
import { ActorManager } from './actors.js';
import { biomeOf, zoneOr, isInSafeZone } from '../data/zones.js';
import { NPCS, npcWorldPosition } from '../data/npcs.js';
import { ITEMS } from '../data/items.js';
import { clamp, makeRng, smoothstep, TAU } from '../engine/math.js';

export class World {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.zone = zoneOr('ashenfall');
    this.biome = biomeOf(this.zone);
    this.terrain = null;
    this.props = null;
    this.towns = [];
    this.actors = new ActorManager(scene, game);
    this.nearWater = false;
    this.nearFire = false;
    this.collisionRadius = 0.45;
    this.time = 0;
  }

  /* ---------------------------------------------------------
     Aufbau
     --------------------------------------------------------- */

  build(zoneId, progress = () => { }) {
    this.zone = zoneOr(zoneId);
    this.biome = biomeOf(this.zone);
    progress(0.05, 'Gelände formen …');

    this.terrain = buildZoneTerrain(this.scene, this.zone, { seed: hash(this.zone.id) });
    progress(0.3, 'Wege und Städte setzen …');

    this.towns = buildTownsForZone(this.scene, this.terrain, this.zone, { seed: hash(this.zone.id) });
    progress(0.55, 'Wald und Felsen streuen …');

    this.props = decorateZone(this.scene, this.terrain, this.zone, this.biome, hash(this.zone.id));
    progress(0.7, 'Sammelknoten aufstellen …');

    const resources = (this.zone.resources || []).map(r => {
      const item = ITEMS[r.type];
      return {
        ...r,
        color: r.type.startsWith('ore') ? '#8ad8ff'
          : r.type.startsWith('herb') ? '#8ad86a'
            : r.type.startsWith('hide') ? '#d8a060' : '#c08aff'
      };
    });
    this.props.buildResourceNodes(resources, (node) => this.game.onResourceClick(node));

    progress(0.82, 'Bewohner wecken …');
    this.spawnZoneNpcs();

    progress(0.92, 'Licht setzen …');
    this.placeAmbientLights();

    this.spawnPoint = this.findSpawnPoint();
    progress(1, 'Fertig');
    return this;
  }

  spawnZoneNpcs() {
    const list = [];
    for (const npc of Object.values(NPCS)) {
      // NPCs gehören zu einer Stadt; wir ordnen sie über den Städtenamen zu
      if (npc.town === this.zone.points.find(p => p.kind === 'town')?.id ||
        npc.town === this.zone.points.find(p => p.kind === 'camp')?.id) {
        const townPoint = this.zone.points.find(p => p.id === npc.town);
        const pos = npcWorldPosition(npc, townPoint);
        list.push({ ...npc, x: pos.x, z: pos.z });
      }
    }
    // Ohne Stadt (z. B. Ashenfall mit Ashenmoor) alle NPCs der Zone nehmen
    if (!list.length) {
      for (const npc of Object.values(NPCS)) {
        const townPoint = this.zone.points.find(p => p.id === npc.town);
        if (!townPoint) continue;
        const pos = npcWorldPosition(npc, townPoint);
        list.push({ ...npc, x: pos.x, z: pos.z });
      }
    }
    // Doppelte vermeiden
    const seen = new Set();
    const unique = list.filter(n => (seen.has(n.id) ? false : (seen.add(n.id), true)));
    // NPCs an die Bodenhöhe und leicht versetzt platzieren, damit sie nicht
    // in Häusern stehen
    for (const npc of unique) {
      if (this.townCollides(npc.x, npc.z)) {
        npc.x += 3;
        npc.z += 3;
      }
    }
    this.actors.spawnNpcs(unique);
    this.zoneNpcs = unique;
  }

  townCollides(x, z) {
    for (const town of this.towns) {
      if (town.collides && town.collides(x, z)) return true;
    }
    return false;
  }

  placeAmbientLights() {
    // Lagerfeuer und Brunnen bekommen je ein Licht
    this.ambientLights = [];
    for (const town of this.towns) {
      for (const fp of town.firePoints || []) {
        if (fp.kind === 'campfire') {
          const light = new THREE.PointLight(0xff8030, 6, 16, 2);
          light.position.set(fp.x, (fp.y || 1) + 0.4, fp.z);
          this.scene.add(light);
          this.ambientLights.push({ light, base: 6 });
        }
      }
    }
  }

  findSpawnPoint() {
    const town = this.zone.points.find(p => p.kind === 'town');
    if (town) {
      const x = town.x + 2;
      const z = town.z - 4;
      return { x, z, y: this.terrain.heightAt(x, z) };
    }
    const c = this.zone.center;
    return { x: c.x, z: c.z, y: this.terrain.heightAt(c.x, c.z) };
  }

  /* ---------------------------------------------------------
     Kollision
     --------------------------------------------------------- */

  /**
   * Prüft, ob eine Position blockiert ist.
   * @returns {{blocked:boolean, reason?:string}}
   */
  collision(x, z) {
    // Zonenrand: nicht hinauslaufen
    const b = this.zone.bounds;
    if (x < b.minX + 1 || x > b.maxX - 1 || z < b.minZ + 1 || z > b.maxZ - 1) {
      return { blocked: true, reason: 'boundary' };
    }
    // Wasser
    if (this.terrain.isWater(x, z)) return { blocked: true, reason: 'water' };
    // Zu steil
    if (this.terrain.slopeAt(x, z) > 1.15) return { blocked: true, reason: 'steep' };
    // Städte
    if (this.townCollides(x, z)) return { blocked: true, reason: 'building' };
    return { blocked: false };
  }

  /**
   * Versucht, von (x,z) nach (nx,nz) zu laufen. Gibt die erlaubte Position
   * zurück (rutscht an Hindernissen entlang).
   */
  moveWithCollision(x, z, nx, nz) {
    const dx = nx - x;
    const dz = nz - z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.0001) return { x, z, blocked: false };
    const steps = Math.ceil(dist / 0.35);
    let cx = x;
    let cz = z;
    let blocked = false;
    for (let i = 0; i < steps; i++) {
      const tx = x + (dx * (i + 1)) / steps;
      const tz = z + (dz * (i + 1)) / steps;
      if (!this.collision(tx, tz).blocked) {
        cx = tx;
        cz = tz;
        continue;
      }
      // Achsweise versuchen (an Wänden entlangrutschen)
      if (!this.collision(tx, cz).blocked) { cx = tx; blocked = true; continue; }
      if (!this.collision(cx, tz).blocked) { cz = tz; blocked = true; continue; }
      blocked = true;
      break;
    }
    return { x: cx, z: cz, blocked };
  }

  heightAt(x, z) {
    return this.terrain ? this.terrain.heightAt(x, z) : 0;
  }

  /* ---------------------------------------------------------
     Zustandsaktualisierung durch den Server
     --------------------------------------------------------- */

  applyPlayers(list, selfId) {
    const seen = new Set();
    for (const view of list || []) {
      seen.add(view.id);
      this.actors.ensurePlayer(view, view.id === selfId);
    }
    for (const [id, actor] of this.actors.actors) {
      if (actor.kind === 'player' && !seen.has(Number(id.slice(1)))) {
        this.actors.removePlayer(Number(id.slice(1)));
      }
    }
  }

  applyEnemies(list) {
    const seen = new Set();
    for (const view of list || []) {
      seen.add(view.id);
      this.actors.ensureEnemy(view);
    }
    for (const [id, actor] of [...this.actors.actors]) {
      if (actor.kind === 'enemy' && !seen.has(Number(id.slice(1))) && !actor.dead) {
        this.actors.removeEnemy(Number(id.slice(1)), false);
      }
    }
  }

  /* ---------------------------------------------------------
     Umgebung (Tag/Nacht, Klang)
     --------------------------------------------------------- */

  update(dt, time) {
    this.time = time;
    if (this.terrain) this.terrain.update(dt, time);
    if (this.props) this.props.update(dt, time);
    for (const town of this.towns) town.update?.(dt, time);

    const nightFactor = this.nightFactor();
    for (const town of this.towns) town.setNight?.(nightFactor);

    // Flackernde Feuer
    for (const entry of this.ambientLights) {
      entry.light.intensity = entry.base * (0.8 + Math.sin(time * 9 + entry.light.position.x) * 0.15 + Math.sin(time * 21) * 0.05);
    }

    // Umgebungsklang: Nähe zu Feuer und Wasser prüfen (1× pro Sekunde reicht)
    this._envTimer = (this._envTimer || 0) + dt;
    if (this._envTimer > 1) {
      this._envTimer = 0;
      const self = this.actors.getPlayerActor();
      if (self) {
        this.nearWater = this.terrain.isWater(self.position.x, self.position.z)
          || this.isNearWater(self.position.x, self.position.z, 8);
        this.nearFire = this.isNearFire(self.position.x, self.position.z, 7);
        this.game.audio?.updateEnvironment(this.biome.id, this.game.weather, false, this.nearWater, this.nearFire);
      }
    }

    this.actors.update(dt, time);
  }

  nightFactor() {
    const hour = this.game.renderer ? this.game.renderer.currentHour() : 12;
    if (hour >= 8 && hour < 18) return 0;
    if (hour >= 18 && hour < 21) return (hour - 18) / 3;
    if (hour >= 21 || hour < 5) return 1;
    return 1 - (hour - 5) / 3;
  }

  isNearWater(x, z, radius) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      if (this.terrain.isWater(x + Math.cos(a) * radius, z + Math.sin(a) * radius)) return true;
    }
    return false;
  }

  isNearFire(x, z, radius) {
    for (const town of this.towns) {
      for (const fp of town.firePoints || []) {
        if (fp.kind !== 'campfire') continue;
        if (Math.hypot(fp.x - x, fp.z - z) < radius) return true;
      }
    }
    return false;
  }

  /** Ist der Spieler in einer sicheren Stadt? */
  safeZoneAt(x, z) {
    return isInSafeZone(this.zone, x, z);
  }

  /** Ortsname für die Anzeige („Ashenmoor", „Kreuzung" …) */
  placeNameAt(x, z) {
    let best = '';
    let bestD = Infinity;
    for (const p of this.zone.points) {
      const d = Math.hypot(p.x - x, p.z - z) - p.radius;
      if (d < bestD) { bestD = d; best = p.name; }
    }
    return bestD < 12 ? best : '';
  }

  dispose() {
    this.actors.dispose();
    if (this.props) this.props.dispose();
    for (const town of this.towns) town.dispose?.();
    if (this.terrain) this.terrain.dispose();
    for (const entry of this.ambientLights || []) this.scene.remove(entry.light);
    this.ambientLights = [];
  }
}

function hash(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h % 90000) + 100;
}
