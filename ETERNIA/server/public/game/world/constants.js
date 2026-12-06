/**
 * ETERNIA · game/world/constants.js
 *
 * Weltnahe Zahlen an einer Stelle. Bewusst klein gehalten: alles, was
 * Spielregeln betrifft (Schaden, Beute, Erfahrung), steht auf dem Server.
 * Hier stehen nur Bewegungs- und Darstellungsgrößen.
 */

/** Laufgeschwindigkeit in Metern pro Sekunde. */
export const PLAYER_SPEED = 5.4;

/** Sprint-Multiplikator (nur Komfort, kein Vorteil im Kampf). */
export const SPRINT_MULTIPLIER = 1.45;

/** Reichweite für automatisches Zielen. */
export const AUTO_TARGET_RANGE = 16;

/** Reichweite, in der NPCs ansprechbar sind. */
export const NPC_INTERACT_RANGE = 3.6;

/** Reichweite zum Aufheben von Beute. */
export const LOOT_RANGE = 2.8;

/** Höhe der Kamera über dem Boden. */
export const CAMERA_HEIGHT = 2.1;

/** Standard-Zoomabstand der Kamera. */
export const CAMERA_DISTANCE = 7.5;

/** Wie viele Meter vorausschauend nach Gegnern gesucht wird. */
export const ENGAGE_RANGE = 9;

/** Zeit in Sekunden, bis ein abgebrochener Kampf zurückgesetzt wird. */
export const COMBAT_RESET = 6;
