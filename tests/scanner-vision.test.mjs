// Reine Geometrie der Lieferschein-Erfassung (vision.js ohne DOM/OpenCV): Eckpunkte beim Drehen (Issue #9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rotateCorners90, defaultCorners } from '../pb_public/modules/delivery-scanner/vision.js';

test('Eckpunkte drehen: Bildecken landen wieder auf den Bildecken, Namen wandern mit', () => {
  // Hochkant-Foto 300 × 400 → nach dem Drehen 400 × 300
  const c = rotateCorners90(defaultCorners(300, 400, 0), 400);
  assert.deepEqual(c, defaultCorners(400, 300, 0));
});

test('Eckpunkte drehen: beliebiges Viereck, viermal gedreht wieder gleich', () => {
  const quad = {
    topLeftCorner: { x: 20, y: 30 }, topRightCorner: { x: 280, y: 10 },
    bottomRightCorner: { x: 290, y: 390 }, bottomLeftCorner: { x: 5, y: 370 },
  };
  const once = rotateCorners90(quad, 400);
  // links unten (5, 370) liegt nach dem Drehen oben links: (400 − 370, 5)
  assert.deepEqual(once.topLeftCorner, { x: 30, y: 5 });
  assert.deepEqual(once.topRightCorner, { x: 370, y: 20 });
  let r = quad;
  for (let i = 0, h = 400; i < 4; i++, h = h === 400 ? 300 : 400) r = rotateCorners90(r, h);
  assert.deepEqual(r, quad);
});

test('Eckpunkte drehen: ohne Ecken (nicht erkannt) bleibt es leer', () => {
  assert.equal(rotateCorners90(null, 400), null);
});
