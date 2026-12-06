/**
 * ETERNIA · game/vendor/three.js
 *
 * Weiterleitung auf die lokal mitgelieferte Three.js-Datei
 * (`public/vendor/three.module.min.js`, r170, MIT-Lizenz).
 *
 * Warum eine eigene Datei statt einer Import-Map? Der Dev-Server hat keine
 * Import-Map-Unterstützung und kein Bundling. Alle Spielmodule importieren
 * `./vendor/three.js` — so gibt es genau eine Stelle, an der die Version
 * steht, und die Pfade bleiben relativ.
 *
 * Kein CDN: Die Vorschau läuft in einer Umgebung ohne Internetzugang.
 */
export * from '../../vendor/three.module.min.js';
