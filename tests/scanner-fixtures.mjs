// Synthetische Lieferscheine und „Handyfotos“ für die Lieferschein-Erfassung (keine echten Kundendaten).
// Genutzt vom Browser-Durchlauf tests/e2e-scanner.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const ORDER_NO = '2026IW01047';
export const PARTS = [
  [3, 'XIAO ESP32C6', 'Xiao ESP32C6, WiFi 6 / BT5.0, Zigbee, Thread'],
  [4, 'MKDS 1,5 3 5,08', 'Leiterplattenklemme, 3 polig, RM: 5,08 mm'],
  [2, 'ESP32DEVKITC32E', 'Entwicklungsboard ESP32-WROOM-32E'],
  [3, 'DELOCK 83898', 'USB 2.0 Kabel, A Stecker auf Micro B Stecker'],
  [10, 'WAL WR08X1200FTL', 'SMD-Widerstand, 0805, 120 Ohm, 125 mW, 1%'],
  [10, 'KEM X7R0805 100N', 'Vielschicht-Kerko, 100nF, 50V, 125°C'],
  [20, 'X7R-G0603 100N', 'SMD-Vielschicht, 0603, 100 nF, 10 %, 16 V'],
  [2, 'DEBO JT ESP32-C', 'NodeMCU ESP32 WiFi- und Bluetooth-Modul'],
  [3, 'CL10A106KP8NNNC', 'MLCC, 0603, 10µF, 10V, X5R, ±10%'],
  [6, 'CRCW060310K0 EC', 'SMD Widerstand 0603, 10 kOhm, 100mW, 1%'],
  [3, 'CL10B105KB8NQNC', 'MLCC, 0603, 1µF, 50V, X7R, ±10%'],
  [5, 'STAPELLEISTE 10G', 'Stapelleiste, 10-polig, einreihig'],
];

/** Geliefert, aber beim Erfassen der Bestellung vergessen → wird im Scanner nachgetragen. */
export const FORGOTTEN = [2, 'LED 5-4500 RT', 'LED, 5 mm, bedrahtet, rot'];

/** Synthetischer Lieferschein im Layout von Reichelt (keine echten Kundendaten). */
const noteHtml = ({ logo, orderNo, rows }) => `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; width: 1240px; height: 1754px; background: #fff; font-family: Arial, Helvetica, sans-serif; color: #111; }
  .logo { position: absolute; left: 700px; top: 80px; font-size: 96px; font-weight: 900; letter-spacing: -2px; }
  .logo small { display: block; font-size: 48px; margin: -18px 0 0 120px; letter-spacing: 0; }
  .muster { position: absolute; left: 140px; top: 330px; font-size: 26px; line-height: 1.4; }
  .title { position: absolute; left: 720px; top: 520px; font-size: 40px; font-weight: bold; }
  .order { position: absolute; left: 140px; top: 600px; font-size: 22px; line-height: 2; }
  table { position: absolute; left: 90px; top: 790px; border-collapse: collapse; font-size: 22px; }
  th { text-align: left; font-weight: normal; padding: 0 30px 14px 0; }
  td { padding: 4px 30px 4px 0; white-space: nowrap; }
  td.q { text-align: right; padding-right: 70px; }
</style></head><body>
  <div class="logo">${logo}</div>
  <div class="muster">MUSTER-HOCHSCHULE<br>Teststraße 1<br>12345 Musterstadt</div>
  <div class="title">Lieferschein</div>
  <div class="order">Bestellnummer<br>${orderNo}</div>
  <table><tr><th>Menge</th><th>Artikelnummer</th><th>Bezeichnung</th></tr>
  ${rows.map(([q, p, d]) => `<tr><td class="q">${q}</td><td>${p}</td><td>${d}</td></tr>`).join('')}
  </table>
</body></html>`;
export const NOTE_HTML = noteHtml({ logo: 'reichelt<small>elektronik</small>', orderNo: ORDER_NO, rows: [...PARTS, FORGOTTEN] });
/** Lieferschein ohne Bestellung im System (Direktkauf) → Bestellung daraus anlegen. */
export const DIRECT_NO = '2026IW08888';
export const DIRECT_HTML = noteHtml({
  logo: 'reichelt<small>elektronik</small>', orderNo: DIRECT_NO,
  rows: [[1, 'CLI-581 C', 'Tintenpatrone cyan'], [4, 'KEM X7R0805 100N', 'Vielschicht-Kerko, 100nF']],
});
/** Lieferant ohne Profil → Lieferschein in die Ablage. */
export const UNKNOWN_HTML = noteHtml({
  logo: 'Musterteile<small>Versand</small>', orderNo: 'unbekannt',
  rows: [[2, 'MT-4711', 'Beispielteil']],
});

/**
 * Synthetischer Lieferschein im Layout von Mouser (A4 quer, gerahmte Tabelle, Mengen klein und allein in den Zellen,
 * wie im Original ≈ 6,5 pt). Gerendert mit 300 dpi, damit der Pfad mit voller Auflösung durchlaufen wird.
 */
export const MOUSER_NO = '2026IW09876';
export const MOUSER_ROWS = [ // [Mouser-Nr., bestellt, geliefert, ausstehend]
  ['595-SN74HC595N', 10, 10, 0], ['511-LD1117S33TR', 4, 4, 0], ['81-GRM188R71H104KA3D', 100, 100, 0],
  ['710-885012206046', 25, 20, 5], ['652-3362P-1-103LF', 3, 3, 0], ['621-1N4148W-F', 50, 50, 0],
];
export const MOUSER_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; width: 297mm; height: 210mm; background: #fff; font-family: Arial, Helvetica, sans-serif; color: #000; zoom: 3.125; position: relative; }
  div { position: absolute; }
  .t { left: 0; right: 0; top: 9mm; text-align: center; font-weight: bold; font-size: 11pt; }
  .logo { left: 22mm; top: 20mm; font-size: 30pt; font-weight: 900; }
  .send { left: 22mm; top: 40mm; font-size: 6pt; font-weight: bold; line-height: 1.25; }
  .ship { left: 98mm; top: 33mm; font-size: 8pt; line-height: 1.3; }
  .po { right: 14mm; top: 40mm; width: 72mm; border: .3mm solid #000; text-align: center; font-size: 6.5pt; font-weight: bold; padding: 1mm 0; }
  table { position: absolute; left: 12mm; top: 70mm; width: 273mm; border-collapse: collapse; }
  th, td { border: .3mm solid #000; vertical-align: top; }
  th { background: #bbb; font-size: 7pt; text-align: left; padding: .6mm 1mm; height: 9mm; }
  td { height: 15mm; font-size: 8pt; line-height: 1.12; padding: .5mm 1mm; }
  td.q { width: 18mm; text-align: right; font-size: 6.5pt; padding: .5mm .8mm; }
</style></head><body>
  <div class="t">LIEFERSCHEIN / PACKING LIST</div>
  <div class="logo">MOUSER</div>
  <div class="send">Mouser Electronics Inc<br>1000 N. Main Street<br>Mansfield , TX, 76063<br>Ph. (800) 346-6873</div>
  <div class="ship"><u>Versand an: / SHIP TO:</u><br>MUSTER-HOCHSCHULE<br>TESTSTRASSE 1<br>12345 MUSTERSTADT</div>
  <div class="po">Bestellnummer / Purchase Order Number:<br>${MOUSER_NO}</div>
  <table><tr><th style="width:8mm">Nr.<br>LN</th><th>Mouser-Teilenummer / Mouser Part Number<br>Beschreibung / Description</th><th style="width:26mm">Datecode<br>Lot Code</th>
    <th>Bestellte Menge<br>Quantity Ordered</th><th>Gelieferte Menge<br>Quantity Shipped</th><th>Austehende Menge<br>Quantity Pending</th></tr>
  ${MOUSER_ROWS.map(([part, o, s, p], i) => `<tr><td>${String(i + 1).padStart(3, '0')}</td><td>${part}<br>Taric: 85423990${i}0 &nbsp; ECCN: EAR99<br>RoHS: compliant / RoHS: Konform</td>
    <td>26${10 + i}<br>LOT${4711 + i}X</td><td class="q">${o}</td><td class="q">${s}</td><td class="q">${p}</td></tr>`).join('')}
  </table>
</body></html>`;

/**
 * „Handyfoto“ eines Lieferscheins im Querformat (Mouser): 300-dpi-Rendering, schräg auf dunklem Tisch, 4000 × 3000.
 * portrait: Handy hochkant gehalten (3000 × 4000, Beleg um 90° gegen den Uhrzeigersinn gedreht) → im Scanner drehen.
 */
export async function makeLandscapePhoto(b, dir, html, name, { portrait = false } = {}) {
  const notePath = join(dir, name + '-note.png');
  await b.setViewport({ width: 3508, height: 2480 }, false);
  await b.navigate('about:blank');
  await b.evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close();`);
  await sleep(300);
  await b.screenshotTo(notePath, 'png');
  const dataUrl = 'data:image/png;base64,' + readFileSync(notePath).toString('base64');
  const [W, H] = portrait ? [3000, 4000] : [4000, 3000];
  await b.setViewport({ width: W, height: H }, false);
  await b.evaluate(`document.open(); document.write(${JSON.stringify(`<!doctype html><html><body style="margin:0;height:${H}px;background:#3b2f25;display:flex;align-items:center;justify-content:center;perspective:5000px">
    <img src="${dataUrl}" style="width:3500px;transform:${portrait ? 'rotateZ(-90deg) ' : ''}rotateX(6deg) rotateZ(-2deg);box-shadow:0 20px 40px rgba(0,0,0,.5)">
  </body></html>`)}); document.close();`);
  await b.waitFor(`document.querySelector('img')?.complete`, 'Foto-Seite');
  await sleep(300);
  const photoPath = join(dir, name + '.jpg');
  await b.screenshotTo(photoPath, 'jpeg', 90);
  return photoPath;
}

/** Erzeugt mit dem Browser ein „Handyfoto“ des synthetischen Lieferscheins. */
export async function makePhoto(b, dir, html = NOTE_HTML, name = 'foto') {
  const notePath = join(dir, name + '-note.png');
  await b.setViewport({ width: 1240, height: 1754 }, false);
  await b.navigate('about:blank');
  await b.evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close();`);
  await sleep(300);
  await b.screenshotTo(notePath, 'png');

  const dataUrl = 'data:image/png;base64,' + readFileSync(notePath).toString('base64');
  await b.setViewport({ width: 1500, height: 2000 }, false);
  await b.evaluate(`document.open(); document.write(${JSON.stringify(`<!doctype html><html><body style="margin:0;height:2000px;background:#3b2f25;display:flex;align-items:center;justify-content:center;perspective:2400px">
    <img src="${dataUrl}" style="width:1120px;transform:rotateX(9deg) rotateZ(-5deg) translateY(30px);box-shadow:0 20px 40px rgba(0,0,0,.5)">
  </body></html>`)}); document.close();`);
  await b.waitFor(`document.querySelector('img')?.complete`, 'Foto-Seite');
  await sleep(300);
  const photoPath = join(dir, name + '.jpg');
  await b.screenshotTo(photoPath, 'jpeg', 88);
  return photoPath;
}

/**
 * Dasselbe Foto quer (Handy quer gehalten): pixelgenau um 90° gegen den Uhrzeigersinn gedreht, als PNG.
 * Kein neu gerendertes Foto: geprüft wird das Drehen im Scanner, nicht eine andere Aufnahme.
 */
export async function sidewaysPhoto(b, path) {
  const dataUrl = 'data:image/jpeg;base64,' + readFileSync(path).toString('base64');
  const png = await b.evaluate(`(async () => {
    const img = new Image(); img.src = ${JSON.stringify(dataUrl)}; await img.decode();
    const c = document.createElement('canvas'); c.width = img.height; c.height = img.width;
    const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
    ctx.setTransform(0, -1, 1, 0, 0, img.width); // (x, y) → (y, Breite − x)
    ctx.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  })()`);
  const out = path.replace(/\.jpg$/, '-quer.png');
  writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'));
  return out;
}
