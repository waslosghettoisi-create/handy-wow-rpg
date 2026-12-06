/**
 * ETERNIA · game/world/dungeons.js
 *
 * Verlies-Instanzen: Aufbau, Wellen, Räume, Ausgang.
 *
 * Verliese sind eigene Räume mit demselben Gelände-Grundgerüst, aber mit
 * engeren Gängen und einer klaren Abfolge (Eingangshalle → Gänge → Bossraum).
 * Der Server bestimmt Gegner, Wellen und Beute; der Client baut nur, was ihm
 * als Verliesbeschreibung geschickt wird — hier als lokale Platzhalterszene,
 * falls ein Verlies ohne Serverdaten geladen wird.
 */
import * as THREE from '../vendor/three.js';
import { makeRng, TAU, clamp } from '../engine/math.js';
import { buildZoneTerrain } from './terrain.js';
import { decorateZone } from './props.js';

export const DUNGEON_LAYOUTS = {
  katakomben: {
    id: 'katakomben',
    name: 'Verfluchte Katakomben',
    biome: 'crypt',
    rooms: 5,
    corridors: 4,
    wallHeight: 4.5,
    fog: { color: 0x0e1418, near: 6, far: 46 },
    light: { color: 0x6a7fbf, intensity: 0.35, ambient: 0x1a2030 },
    music: 'dungeon',
    boss: 'necromancer'
  },
  versunkener_tempel: {
    id: 'versunkener_tempel',
    name: 'Versunkener Tempel',
    biome: 'swamp',
    rooms: 6,
    corridors: 5,
    wallHeight: 5,
    fog: { color: 0x0c1612, near: 5, far: 40 },
    light: { color: 0x60bf8a, intensity: 0.3, ambient: 0x14201a },
    music: 'dungeon',
    boss: 'temple_guardian'
  },
  frostgruft: {
    id: 'frostgruft',
    name: 'Frostgruft',
    biome: 'snow',
    rooms: 4,
    corridors: 4,
    wallHeight: 6,
    fog: { color: 0x101a26, near: 8, far: 55 },
    light: { color: 0x9ad0ff, intensity: 0.45, ambient: 0x1a2430 },
    music: 'dungeon',
    boss: 'frost_wyrm'
  },
  glutkammer: {
    id: 'glutkammer',
    name: 'Glutkammer',
    biome: 'volcanic',
    rooms: 5,
    corridors: 4,
    wallHeight: 5.5,
    fog: { color: 0x1a0a06, near: 5, far: 38 },
    light: { color: 0xff7030, intensity: 0.55, ambient: 0x28100a },
    music: 'boss',
    boss: 'molten_lord'
  },
  schattenriss: {
    id: 'schattenriss',
    name: 'Schattenriss',
    biome: 'shadow',
    rooms: 7,
    corridors: 6,
    wallHeight: 7,
    fog: { color: 0x08060e, near: 4, far: 34 },
    light: { color: 0x9a6aff, intensity: 0.4, ambient: 0x140e20 },
    music: 'raid',
    boss: 'shadow_king'
  }
};

/**
 * Erzeugt einen Verliesraum als Platzhalter — drei Räume nebeneinander mit
 * Verbindungsgängen, Wänden und Fackeln.
 */
export class DungeonScene {
  constructor(scene, layoutId, options = {}) {
    this.scene = scene;
    this.layout = DUNGEON_LAYOUTS[layoutId] || DUNGEON_LAYOUTS.katakomben;
    this.seed = options.seed || 4711;
    this.group = new THREE.Group();
    this.group.name = 'dungeon:' + this.layout.id;
    this.fires = [];
    this.doors = [];
    scene.add(this.group);
    this.build();
  }

  build() {
    const rng = makeRng(this.seed);
    const layout = this.layout;
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x2c2a2e, roughness: 0.95 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x33343a, roughness: 0.9 });

    // Raum-Positionen auf einer Linie mit leichtem Versatz
    const rooms = [];
    let x = 0;
    for (let i = 0; i < layout.rooms; i++) {
      const w = 12 + rng() * 6;
      const d = 10 + rng() * 6;
      rooms.push({ x, z: (rng() - 0.5) * 6, w, d, index: i });
      x += w + 6 + rng() * 4;
      if (i === 0) this.entry = rooms[0];
      if (i === layout.rooms - 1) this.exit = rooms[i];
    }
    this.rooms = rooms;

    for (const room of rooms) {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(room.w, 0.4, room.d), floorMat);
      floor.position.set(room.x, -0.2, room.z);
      floor.receiveShadow = true;
      this.group.add(floor);

      // Wände als Kastenrahmen
      const h = layout.wallHeight;
      const walls = [
        { w: room.w + 0.8, d: 0.6, x: 0, z: room.d / 2 },
        { w: room.w + 0.8, d: 0.6, x: 0, z: -room.d / 2 },
        { w: 0.6, d: room.d, x: room.w / 2, z: 0 },
        { w: 0.6, d: room.d, x: -room.w / 2, z: 0 }
      ];
      for (const wall of walls) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(wall.w, h, wall.d), wallMat);
        mesh.position.set(room.x + wall.x, h / 2, room.z + wall.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }

      // Fackeln an den Seitenwänden
      for (const side of [-1, 1]) {
        const torch = new THREE.PointLight(layout.light.color, 5, 14, 2);
        torch.position.set(room.x + side * (room.w / 2 - 0.8), 2.6, room.z);
        this.group.add(torch);
        this.fires.push({ light: torch, base: 5, phase: rng() * TAU });
      }
    }

    // Gänge
    for (let i = 0; i < rooms.length - 1; i++) {
      const a = rooms[i];
      const b = rooms[i + 1];
      const x1 = a.x + a.w / 2;
      const x2 = b.x - b.w / 2;
      const zMid = (a.z + b.z) / 2;
      const length = Math.max(1, x2 - x1);
      const corridor = new THREE.Mesh(
        new THREE.BoxGeometry(length, 0.3, 3),
        floorMat
      );
      corridor.position.set((x1 + x2) / 2, -0.15, zMid);
      corridor.receiveShadow = true;
      this.group.add(corridor);

      // Seitliche Gangwände
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(length, layout.wallHeight, 0.5), wallMat);
        wall.position.set((x1 + x2) / 2, layout.wallHeight / 2, zMid + side * 1.5);
        this.group.add(wall);
      }
    }

    // Bossraum in der Mitte der letzten Kammer
    if (this.exit) {
      const altar = new THREE.Mesh(
        new THREE.CylinderGeometry(2, 2.4, 0.6, 12),
        new THREE.MeshStandardMaterial({ color: 0x1a1a22, roughness: 0.7 })
      );
      altar.position.set(this.exit.x, 0.3, this.exit.z);
      this.group.add(altar);
      const glow = new THREE.PointLight(layout.light.color, 8, 22, 2);
      glow.position.set(this.exit.x, 2.4, this.exit.z);
      this.group.add(glow);
      this.bossLight = glow;
    }
  }

  /** Position des Eingangs (Start für die Spielerfigur). */
  entryPoint() {
    return { x: this.entry.x, z: this.entry.z, y: 0 };
  }

  /** Position vor dem Ausgang (Rückweg). */
  exitPoint() {
    return { x: this.exit.x - this.exit.w / 2 + 1.5, z: this.exit.z, y: 0 };
  }

  /** Bossraum-Mittelpunkt. */
  bossPoint() {
    return { x: this.exit.x, z: this.exit.z, y: 0 };
  }

  update(dt, time) {
    for (const fire of this.fires) {
      fire.light.intensity = fire.base * (0.75 + Math.sin(time * 8 + fire.phase) * 0.2);
    }
    if (this.bossLight) {
      this.bossLight.intensity = 8 * (0.85 + Math.sin(time * 2.2) * 0.12);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !Array.isArray(o.material)) o.material.dispose();
    });
    this.fires = [];
  }
}
