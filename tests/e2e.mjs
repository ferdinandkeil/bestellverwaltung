// Browser-Durchlauf (headless Chrome über das DevTools-Protokoll, nur Node-Bordmittel).
// Start über:  tests/run.sh --e2e
// Optional:    CHROME_BIN=/pfad/zu/chrome   E2E_SCREENSHOTS=/verzeichnis (speichert PNGs in Handy-Breite)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PB_URL, setup, resetData, createUser, createGroup, addItem, markOrdered, bookDelivery, listRecords,
  enableRateLimits, disableRateLimits,
} from './helpers.mjs';
import { launchBrowser, otpFromMailpit, sleep } from './browser.mjs';

// ---------------------------------------------------------------------------
// Testdaten
// ---------------------------------------------------------------------------
async function seed() {
  await setup();
  await resetData();
  const owner = await createUser('Seed');
  const a = await createGroup('Gruppe A');
  const b = await createGroup('Gruppe B');
  await addItem(owner.token, { supplier: 'mouser', part_number: '595-SN74HC595N', name: 'Schieberegister 8 Bit, DIP-16', qty: 5, group: a.id, price_unit: 0.62 });
  await addItem(owner.token, { supplier: 'mouser', part_number: '595-sn74hc595n', name: 'x', qty: 3, group: b.id });
  const r = await addItem(owner.token, { supplier: 'reichelt', part_number: 'NE 555 DIP', name: 'Timer NE555', qty: 10, group: b.id, price_unit: 0.25 });
  await markOrdered(owner.token, r.order.id, { supplier_order_no: 'R-4711' });
  await bookDelivery(owner.token, r.order.id, [{ item: r.item.id, qty: 4 }], 'Paket 1');
  return { groupA: a.id, login: await createUser('E2E Tester') };
}

// ---------------------------------------------------------------------------
// Ablauf
// ---------------------------------------------------------------------------
const ORDER_LINKS = `document.querySelectorAll('[data-overview-table] tr[data-order]')`; // Zeilen der Übersicht
const CART_LINKS = `document.querySelectorAll('[data-cart-panel] [data-cart]')`; // Warenkörbe im Warenkorb-Symbol
/** Letzte (neueste) Toast-Aktion mit dieser Beschriftung anklicken. */
const TOAST_ACTION = (label) => `[...document.querySelectorAll('[data-toast-action]')].filter((e) => e.innerText.trim() === ${JSON.stringify(label)}).pop()`;
const TOASTS = `[...document.querySelectorAll('[data-toast-action]')].map((e) => e.closest('[data-toast]').innerText).join(' | ')`;
const BADGE = `document.querySelector('#view [data-status-badge]').innerText.trim()`;

const { groupA, login } = await seed();
await enableRateLimits(); // Browser-Durchlauf unter Produktionsbedingungen
const profile = mkdtempSync(join(tmpdir(), 'bestellverwaltung-e2e-'));
const b = await launchBrowser(profile);
let failed = false;
const ok = (msg) => console.log('✔', msg);

try {
  await b.navigate(PB_URL + '/');
  await b.waitFor(`location.hash === '#/login' && document.querySelector('#login-email')`, 'Login-Maske');
  ok('ohne Session → #/login');
  await b.screenshot('01-login');

  const requestedAt = Date.now();
  // Adresse mit anderer Groß-/Kleinschreibung als im Konto (Handy-Autokorrektur, Gewohnheit)
  await b.fill('#login-email', ' ' + login.email[0].toUpperCase() + login.email.slice(1).replace('example.com', 'Example.COM'));
  await b.clickText('button', 'Code anfordern');
  await b.waitFor(`document.querySelector('#login-code')?.offsetParent`, 'Code-Feld');
  const code = await otpFromMailpit(login.email, requestedAt);
  ok('Code angefordert (andere Groß-/Kleinschreibung), OTP-Mail erhalten');

  await b.fill('#login-code', '00000000');
  await b.clickText('button', 'Anmelden');
  await b.waitFor(`document.body.innerText.includes('falsch oder abgelaufen')`, 'Meldung falscher Code');
  ok('falscher Code → Fehlermeldung');

  await sleep(3500); // PocketBase-Ratenbegrenzung für Auth-Anfragen
  await b.fill('#login-code', code);
  await b.clickText('button', 'Anmelden');
  await b.waitFor(`location.hash === '#/' && ${ORDER_LINKS}.length === 1 && ${CART_LINKS}.length === 1 && Number(document.querySelector('[data-cart-count]').innerText) === Alpine.store('carts').count && Alpine.store('carts').count > 0`, 'Startseite: 1 Bestellung, 1 Warenkorb mit Zahl am Symbol');
  if (!(await b.evaluate(`document.querySelector('[data-bottom-action=delivery-scanner-mobile]')?.getClientRects().length && document.querySelector('[data-bottom-nav=orders]').getAttribute('aria-current') === 'page'`))) {
    throw new Error('Smartphone: Leiste unten ohne Scanner-Knopf oder ohne hervorgehobene Bestellübersicht');
  }
  if (await b.evaluate(`[...document.querySelectorAll('#view button')].some((e) => e.offsetParent && e.innerText.includes('Lieferschein scannen')) || !!document.querySelector('[data-footer]').offsetParent`)) {
    throw new Error('Smartphone: „Lieferschein scannen“ noch auf der Startseite oder Fußzeile sichtbar');
  }
  ok('Login → Startseite: Leiste unten mit Warenkorb-Zahl und Scanner, 1 Bestellung in der kompakten Tabelle, keine Fußzeile');
  await b.screenshot('02-dashboard');

  if (await b.evaluate(`!!document.querySelector('[data-new-order-button]').getClientRects().length`)) throw new Error('Smartphone: „+ Bestellung erfassen“ sichtbar (dort steht die Leiste unten)');
  if (await b.evaluate(`!!document.querySelector('#view select')?.offsetParent`)) throw new Error('Filter sollten mobil eingeklappt sein');
  await b.clickText('#view button', 'Filter');
  await b.waitFor(`document.querySelector('#view select')?.offsetParent`, 'Filter aufgeklappt');
  const groupSelect = `[...document.querySelectorAll('#view select')][2]`;
  await b.evaluate(`(() => { const s = ${groupSelect}; s.value = ${JSON.stringify(groupA)}; s.dispatchEvent(new Event('change')); })()`);
  await b.waitFor(`${ORDER_LINKS}.length === 0 && document.body.innerText.includes('Keine Bestellungen gefunden')`, 'Gruppenfilter');
  await b.waitFor(`[...document.querySelectorAll('#view button')].some((e) => e.innerText.includes('Gruppe A') && e.innerText.includes('✕'))`, 'Filter-Chip');
  await b.screenshot('02b-filter');
  await b.evaluate(`(() => { const s = ${groupSelect}; s.value = ''; s.dispatchEvent(new Event('change')); })()`);
  await b.waitFor(`${ORDER_LINKS}.length === 1`, 'Filter zurücksetzen');
  ok('Filter mobil eingeklappt, Gruppenfilter mit Chip');

  // Smartphone: Leiste unten (Bestellungen, Favoriten, Warenkorb; Scanner), Hamburger-Menü mit Gruppen, Logout und Version
  if (await b.evaluate(`!!document.querySelector('[data-cart-button]').offsetParent || !document.querySelector('[data-bottom-nav=carts]').getClientRects().length`)) {
    throw new Error('Smartphone: Warenkorb gehört in die Leiste unten, nicht in die Kopfzeile');
  }
  // Bildschirmtastatur: Leiste verschwindet, solange ein Textfeld fokussiert ist (Ereignisse von Hand, headless ohne Fensterfokus)
  await b.evaluate(`document.querySelector('[data-overview-search]').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))`);
  await b.waitFor(`!document.querySelector('[data-bottom-bar]').getClientRects().length`, 'Leiste beim Tippen ausgeblendet');
  await b.evaluate(`document.querySelector('[data-overview-search]').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`);
  await b.waitFor(`document.querySelector('[data-bottom-bar]').getClientRects().length`, 'Leiste nach dem Tippen wieder da');
  await b.evaluate(`document.querySelector('[data-bottom-nav=favorites]').click()`);
  await b.waitFor(`location.hash === '#/favorites' && document.querySelector('[data-bottom-nav=favorites]').getAttribute('aria-current') === 'page'`, 'Favoriten über die Leiste');
  await b.evaluate(`document.querySelector('[data-bottom-nav=orders]').click()`);
  await b.waitFor(`location.hash === '#/' && ${ORDER_LINKS}.length === 1`, 'Bestellungen über die Leiste');
  await b.evaluate(`document.querySelector('[data-menu-button]').click()`);
  await b.waitFor(`document.querySelector('[data-mobile-menu]')?.offsetParent && document.querySelector('[data-mobile-menu]').innerText.includes('Logout') && document.querySelector('[data-menu-version]').innerText.includes('Entwicklungsstand')`, 'Menü offen mit Version');
  await b.screenshot('02c-menu');
  await b.evaluate(`[...document.querySelectorAll('[data-mobile-menu] a')].find((a) => a.innerText.includes('Gruppen')).click()`);
  await b.waitFor(`location.hash === '#/groups' && !document.querySelector('[data-mobile-menu]').offsetParent`, 'Gruppen über das Menü, Menü geschlossen');
  // ✕ auf der Seite Warenkörbe führt zur vorigen Ansicht zurück
  await b.evaluate(`document.querySelector('[data-bottom-nav=carts]').click()`);
  await b.waitFor(`location.hash === '#/carts' && document.querySelector('[data-bottom-nav=carts]').getAttribute('aria-current') === 'page'`, 'Seite Warenkörbe (Warenkorb hervorgehoben)');
  await b.evaluate(`document.querySelector('[data-carts-close]').click()`);
  await b.waitFor(`location.hash === '#/groups'`, '✕ zurück zu Gruppen');
  await b.navigate(PB_URL + '/#/');
  await b.waitFor(`${ORDER_LINKS}.length === 1`, 'Startseite');
  ok('Smartphone: Leiste unten (Favoriten, Bestellungen, Warenkorb; weg beim Tippen), Hamburger-Menü mit Version, ✕ zurück zur vorigen Ansicht');

  // Smartphone: Warenkorb in der Leiste öffnet die eigene Seite, dort „+ Position erfassen“
  await b.evaluate(`document.querySelector('[data-bottom-nav=carts]').click()`);
  await b.waitFor(`location.hash === '#/carts' && document.querySelector('#view [data-cart]')?.offsetParent`, 'Seite Warenkörbe');
  await b.clickText('#view button', '+ Position erfassen');
  await b.waitFor(`document.querySelector('.modal-panel input[placeholder^="z. B. 595"]')?.offsetParent`, 'Formular');
  await b.screenshot('03-formular');
  await b.fill('.modal-panel input[placeholder^="z. B. 595"]', '595-SN74HC595N');
  await b.fill('.modal-panel input[placeholder^="z. B. Schiebe"]', 'egal');
  await b.fill('.modal-panel input[type=number]', '2');
  await b.clickText('.modal-panel button', 'In Warenkorb');
  await b.waitFor(`document.body.innerText.includes('zusammengeführt (jetzt 10 Stück)')`, 'Merge-Meldung');
  await b.clickText('.modal-panel button', 'Schließen');
  await b.waitFor(`[...document.querySelectorAll('#view [data-cart] li')].some((l) => l.innerText.includes('10 ×') && l.innerText.includes('595-SN74HC595N'))`, 'Warenkorb-Seite zeigt 10 Stück');
  ok('Akzeptanzkriterium: Merge auf 10 Stück, sichtbar auf der Seite Warenkörbe');
  await b.navigate(PB_URL + '/#/');
  await b.waitFor(`${ORDER_LINKS}.length === 1`, 'zurück zur Startseite');

  // Smartphone: Antippen klappt die Schritte auf, „Positionen & Details“ öffnet die Bestellung
  await b.evaluate(`[...${ORDER_LINKS}].find((r) => r.innerText.includes('Reichelt')).click()`);
  await b.waitFor(`[...document.querySelectorAll('[data-row-details]')].some((d) => d.offsetParent && d.querySelector('[data-step=ordered]')?.dataset.state === 'done')`, 'Zeile aufgeklappt');
  await b.screenshot('03b-aufgeklappt');
  await b.evaluate(`[...document.querySelectorAll('[data-order-details]')].find((a) => a.offsetParent).click()`);
  await b.waitFor(`document.querySelector('[x-data=orderDetailView]') && document.querySelector('[data-items-list] [data-item]')`, 'Detail');
  if ((await b.evaluate(BADGE)) !== 'Teilgeliefert') throw new Error('Status sollte Teilgeliefert sein');
  ok('Zeile aufgeklappt (Schritte), Detail Reichelt (teilgeliefert) über „Positionen & Details“');
  await b.screenshot('04-detail');

  // Lieferung in der Zelle „Geliefert“ (aufgeklappte Zeile): Menge dieser Lieferung → sofort gebucht, mit „Rückgängig“
  const ITEM = (pn) => `[...document.querySelectorAll('[data-items-list] [data-item]')].find((r) => r.dataset.part === ${JSON.stringify(pn)})`;

  // Issue #4: ab „bestellt“ kopiert langes Drücken auf die Art.-Nr. sie (beim Loslassen), ohne die Zeile aufzuklappen
  await b.evaluate(`window.__clipboard = null; navigator.clipboard.writeText = (t) => { window.__clipboard = t; return Promise.resolve(); }`);
  const PRESS_PART = `${ITEM('NE 555 DIP')}.querySelector('[data-press-copy=part_number]')`;
  const pressAt = await b.evaluate(`(() => { ${PRESS_PART}.scrollIntoView({ block: 'center' }); const r = ${PRESS_PART}.getBoundingClientRect(); return [r.left + 10, r.top + r.height / 2]; })()`);
  await b.touch('touchStart', ...pressAt);
  await b.waitFor(`${PRESS_PART}.classList.contains('bg-blue-100')`, 'Art.-Nr. hervorgehoben');
  await b.touch('touchEnd');
  await b.waitFor(`window.__clipboard === 'NE 555 DIP' && [...document.querySelectorAll('[data-toast]')].some((t) => t.innerText.includes('Art.-Nr. kopiert'))`, 'Art.-Nr. kopiert (Meldung)');
  await sleep(300);
  if (await b.evaluate(`!!${ITEM('NE 555 DIP')}.querySelector('[data-item-details]').offsetParent`)) throw new Error('langes Drücken hat die Zeile aufgeklappt');
  if (await b.evaluate(`${PRESS_PART}.classList.contains('bg-blue-100')`)) throw new Error('Hervorhebung bleibt');
  ok('Smartphone: ab „bestellt“ kopiert langes Drücken die Art.-Nr. (Meldung), Zeile bleibt zu');
  await b.evaluate(`${ITEM('NE 555 DIP')}.querySelector('button').click()`);
  await b.waitFor(`${ITEM('NE 555 DIP')}.querySelector('[data-cell=delivered]')?.offsetParent`, 'Zeile aufgeklappt');
  await b.evaluate(`${ITEM('NE 555 DIP')}.querySelector('[data-cell=delivered]').click()`);
  await b.waitFor(`${ITEM('NE 555 DIP')}.querySelector('[data-cell-input=delivered]')?.offsetParent`, 'Liefermenge editierbar');
  await b.evaluate(`(() => { const i = ${ITEM('NE 555 DIP')}.querySelector('[data-cell-input=delivered]'); i.value = '3'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await b.waitFor(`${TOASTS}.includes('Lieferung gebucht: NE 555 DIP +3') && ${ITEM('NE 555 DIP')}.querySelector('[data-item-summary]').innerText.trim() === '7 / 10'`, 'gebucht, geliefert 7');
  const lines = await b.evaluate(`Alpine.$data(document.querySelector('[x-data=orderDetailView]')).deliveries.length`);
  if (lines !== 2) throw new Error(`${lines} statt 2 Lieferbuchungen`);
  const tip = await b.evaluate(`Alpine.$data(document.querySelector('[x-data=orderDetailView]')).deliveryTip(Alpine.$data(document.querySelector('[x-data=orderDetailView]')).items[0])`);
  if (!/^\d\d\.\d\d\. \+4 · \d\d\.\d\d\. \+3$/.test(tip)) throw new Error('Tooltip an „Geliefert“: ' + tip);
  ok('Liefermenge in „Geliefert“ eingetragen → sofort gebucht, geliefert 7');

  // Haken „alles geliefert“ ist immer sichtbar (ohne die Zelle zu öffnen)
  await b.waitFor(`${ITEM('NE 555 DIP')}.querySelector('[data-deliver-all]')?.offsetParent && !${ITEM('NE 555 DIP')}.querySelector('[data-cell-input=delivered]')`, 'Haken sichtbar');
  await b.evaluate(`${ITEM('NE 555 DIP')}.querySelector('[data-deliver-all]').click()`);
  await b.waitFor(`${BADGE} === 'Geliefert' && ${ITEM('NE 555 DIP')}.querySelector('[data-deliver-all]').disabled`, 'Status geliefert, Haken grün');
  ok('Haken „alles geliefert“ (immer sichtbar) → automatisch Geliefert');

  // Verwaltungsschritte ohne Rückfrage: Klick hakt sofort ab, Toast mit „Datum ändern“/„Rückgängig“
  const STEP = (v) => `document.querySelector('#view [data-step=${v}]')`;
  await b.waitFor(`${STEP('invoice_received')} && ${STEP('invoice_received')}.getAttribute('aria-disabled') !== 'true'`, 'Rechnungsschritte freigegeben');
  await b.evaluate(`${STEP('invoice_received')}.click()`);
  await b.waitFor(`${STEP('invoice_received')}.dataset.state === 'done'`, 'Rechnung da erledigt');
  await b.evaluate(`${STEP('invoice_submitted')}.click()`);
  await b.waitFor(`${BADGE} === 'Abgeschlossen' && ${STEP('invoice_signed')}.dataset.state === 'skipped' && ${STEP('closed')}.dataset.state === 'done'`, 'Abgeschlossen');
  if (!(await b.evaluate(`${TOASTS}.includes('Übersprungen: Rechnung unterschrieben')`))) throw new Error('Toast ohne Hinweis auf übersprungene Schritte: ' + await b.evaluate(TOASTS));
  await b.screenshot('04a-ablauf');
  ok('Rechnung da, Rechnung in Verwaltung (unterschrieben übersprungen, im Toast genannt) → Abgeschlossen');

  // Haken entfernen ohne Rückfrage, „Rückgängig“ stellt ihn wieder her
  await b.evaluate(`${STEP('invoice_submitted')}.click()`);
  await b.waitFor(`${BADGE} === 'Geliefert' && ${STEP('invoice_signed')}.dataset.state === 'open'`, 'Haken entfernt');
  if (await b.evaluate(`document.querySelector('#confirm-dialog')?.open`)) throw new Error('Sicherheitsabfrage beim Entfernen');
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`${BADGE} === 'Abgeschlossen' && ${STEP('invoice_submitted')}.dataset.state === 'done'`, 'Rückgängig');
  await b.evaluate(`${STEP('invoice_submitted')}.click()`);
  await b.waitFor(`${BADGE} === 'Geliefert'`, 'wieder entfernt');
  ok('Haken entfernen ohne Rückfrage; „Rückgängig“ im Toast stellt ihn wieder her');

  // Datum eines erledigten Schritts ändern
  const yesterday = new Date(Date.now() - 86400000);
  // Smartphone: Lupe zeigt Datum und Person, dort „Datum ändern“
  await b.evaluate(`document.querySelector('[data-step-info=invoice_received]').click()`);
  await b.waitFor(`document.querySelector('[data-step-details=invoice_received]')?.offsetParent && document.querySelector('[data-step-details=invoice_received]').innerText.includes('E2E Tester')`, 'Details mit Person');
  await b.evaluate(`document.querySelector('[data-step-date=invoice_received]').click()`);
  await b.waitFor(`document.querySelector('#step-date')?.offsetParent`, 'Datumsdialog');
  await b.fill('#step-date', yesterday.toLocaleDateString('sv-SE'));
  await b.clickText('[data-step-dialog] button', 'Speichern');
  const shownDate = yesterday.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  await b.waitFor(`document.querySelector('[data-step-details=invoice_received]').innerText.includes(${JSON.stringify(shownDate)})`, 'Datum geändert');
  ok('Datum eines erledigten Schritts geändert');

  // Vergessene Position nachtragen und gleich als geliefert buchen → bleibt „Geliefert“, gekennzeichnet
  await b.clickText('#view button', '+ Position nachtragen');
  await b.waitFor(`document.querySelector('#late-part')?.offsetParent`, 'Formular nachtragen');
  await b.fill('#late-part', 'ne 556 dip');
  await b.fill('#late-qty', '2');
  await b.evaluate(`document.querySelector('#late-part').closest('form').querySelector('input[type=checkbox]').click()`);
  await sleep(400); // Einblendung abwarten (nur für den Screenshot)
  await b.screenshot('04b-nachtragen');
  await b.clickText('.modal-panel button', 'Nachtragen');
  await b.waitFor(`${ITEM('NE 556 DIP')}?.textContent.includes('nachgetragen') && ${ITEM('NE 556 DIP')}.textContent.includes('E2E Tester')`, 'nachgetragene Position');
  if ((await b.evaluate(BADGE)) !== 'Geliefert') throw new Error('Status nach Nachtragen: ' + await b.evaluate(BADGE));
  ok('Position nachgetragen und geliefert gebucht – gekennzeichnet, Status bleibt Geliefert');

  // Seitenwechsel: Kennzeichnung der Phase kann kurz fehlen
  const BADGE_NOW = `document.querySelector('#view [data-status-badge]')?.innerText.trim()`;
  // Offener Mouser-Korb: eigene Warenkorb-Seite → „Bestellung abschließen“ (Abschluss-Seite) → Neue Bestellung;
  // dann Formular geschrieben (fehlende interne Bestellnummer → Dialog) → bestellt (übrige Formularschritte nachholen)
  await b.navigate(PB_URL + '/#/');
  await b.waitFor(`${CART_LINKS}.length === 1`, 'Startseite');
  await b.evaluate(`document.querySelector('[data-bottom-nav=carts]').click()`);
  await b.waitFor(`location.hash === '#/carts'`, 'Seite Warenkörbe');
  await b.evaluate(`[...document.querySelectorAll('#view [data-cart] a')].find((a) => a.innerText.includes('Mouser')).click()`);
  await b.waitFor(`/^#\\/carts\\/\\w{15}$/.test(location.hash) && document.querySelector('[data-cart-view]') && ${BADGE_NOW} === 'Warenkorb'`, 'Warenkorb-Seite Mouser');
  if (await b.evaluate(`!!document.querySelector('#view [data-order-steps]')`)) throw new Error('Warenkorb-Seite zeigt den Ablauf');
  const cartUrl = await b.evaluate('location.hash');
  await b.navigate(PB_URL + '/' + cartUrl.replace('#/carts/', '#/orders/'));
  await b.waitFor(`location.hash === ${JSON.stringify(cartUrl)} && document.querySelector('[data-cart-view]')`, 'Bestellansicht leitet offenen Korb zur Warenkorb-Seite');
  await b.evaluate(`document.querySelector('#view [data-checkout]').click()`);
  await b.waitFor(`location.hash.endsWith('/abschliessen') && document.querySelector('#checkout-number')?.offsetParent && document.querySelectorAll('[data-checkout-items] [data-item]').length === 1`, 'Abschluss-Seite mit Positionen');
  await b.screenshot('04c-abschliessen');
  await b.fill('#checkout-number', '2026-4711');
  await b.evaluate(`document.querySelector('[data-checkout-submit]').click()`);
  await b.waitFor(`document.body.innerText.includes('hat das Format JJJJIW#####')`, 'Format-Hinweis beim Abschluss');
  await b.fill('#checkout-number', '');
  await b.fill('#checkout-subject', 'Bauteile');
  await b.evaluate(`document.querySelector('[data-checkout-submit]').click()`);
  await b.waitFor(`location.hash === ${JSON.stringify(cartUrl.replace('#/carts/', '#/orders/'))} && ${BADGE_NOW} === 'Neue Bestellung' && document.querySelector('#view [data-step=cart_closed]')?.dataset.state === 'done'`, 'Neue Bestellung');
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`location.hash === ${JSON.stringify(cartUrl)} && ${BADGE_NOW} === 'Warenkorb'`, 'Rückgängig: wieder Warenkorb');
  await b.evaluate(`document.querySelector('#view [data-checkout]').click()`);
  await b.waitFor(`document.querySelector('#checkout-subject')?.value === 'Bauteile'`, 'Abschluss-Seite: „Was“ bleibt');
  await b.evaluate(`document.querySelector('[data-checkout-submit]').click()`);
  await b.waitFor(`${BADGE_NOW} === 'Neue Bestellung' && document.querySelector('[data-field=subject]')?.innerText.includes('Bauteile')`, 'erneut abgeschlossen');
  ok('Warenkorb-Seite → „Bestellung abschließen“ (Nummer optional, Format geprüft) → Neue Bestellung; „Rückgängig“ öffnet den Korb wieder');
  // Kopf: Felder als Text, ein Klick macht sie editierbar, Enter speichert, Escape bricht ab
  const FIELD = (k) => `document.querySelector('[data-field=${k}]')`;
  await b.evaluate(`${FIELD('subject')}.querySelector('[data-field-value]').click()`);
  await b.waitFor(`document.querySelector('#order-subject')?.offsetParent`, 'Feld „Was“ editierbar');
  await b.evaluate(`(() => { const i = document.querySelector('#order-subject'); i.value = 'Schieberegister'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await b.waitFor(`!document.querySelector('#order-subject') && ${FIELD('subject')}.innerText.includes('Schieberegister')`, '„Was“ gespeichert');
  await b.evaluate(`${FIELD('subject')}.querySelector('[data-field-value]').click()`);
  await b.waitFor(`document.querySelector('#order-subject')?.offsetParent`, 'erneut editierbar');
  await b.evaluate(`(() => { const i = document.querySelector('#order-subject'); i.value = 'verworfen'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })()`);
  await b.waitFor(`!document.querySelector('#order-subject') && ${FIELD('subject')}.innerText.includes('Schieberegister')`, 'Escape verwirft');
  ok('Kopf: Feld per Klick editierbar, Enter speichert, Escape verwirft');
  await b.evaluate(`document.querySelector('#view [data-step=form_written]').click()`);
  await b.waitFor(`document.querySelector('#step-internal-no')?.offsetParent`, 'Dialog: nur die fehlende Nummer');
  await b.fill('#step-internal-no', '2026-4711');
  await b.clickText('[data-step-dialog] button', 'Abhaken');
  await b.waitFor(`document.body.innerText.includes('hat das Format JJJJIW#####')`, 'Format-Hinweis');
  await b.fill('#step-internal-no', ' 2026iw04711 ');
  await b.clickText('[data-step-dialog] button', 'Abhaken');
  await b.waitFor(`${BADGE} === 'In Freigabe' && document.querySelector('[data-field=internal_order_no]').innerText.includes('2026IW04711')`, 'In Freigabe, normalisiert');
  // Issue #5: In Freigabe kein „+ Position“ (würde in einen neuen Warenkorb buchen) und kein Löschen, sondern „Position nachtragen“
  const buttons = await b.evaluate(`[...document.querySelectorAll('#view [data-items] button')].map((e) => e.innerText.trim()).join('|')`);
  if (buttons.split('|').some((t) => t === '+ Position' || t === 'Position löschen')) throw new Error('In Freigabe: ' + buttons);
  if (await b.evaluate(`!!document.querySelector('#view [data-item-delete]')`)) throw new Error('In Freigabe: Papierkorb sichtbar');
  await b.evaluate(`document.querySelector('#view [data-add-late]').click()`);
  await b.waitFor(`document.querySelector('#late-part')?.offsetParent`, 'Formular nachtragen (Freigabe)');
  if (await b.evaluate(`!!document.querySelector('#late-part').closest('form').querySelector('input[type=checkbox]').offsetParent`)) throw new Error('In Freigabe: „gleich als geliefert buchen“ angeboten');
  await b.fill('#late-part', 'vergessen 1');
  await b.fill('#late-qty', '3');
  await b.clickText('.modal-panel button', 'Nachtragen');
  await b.waitFor(`${ITEM('VERGESSEN 1')}?.textContent.includes('nachgetragen')`, 'in Freigabe nachgetragene Position');
  if ((await b.evaluate(BADGE)) !== 'In Freigabe') throw new Error('Status nach Nachtragen: ' + await b.evaluate(BADGE));
  ok('In Freigabe: kein „+ Position“/Löschen, Position nachtragen (gekennzeichnet, ohne Lieferbuchung)');
  await b.evaluate(`document.querySelector('#view [data-step=ordered]').click()`);
  await b.waitFor(`${BADGE} === 'Bestellt' && ${STEP('form_signed')}.dataset.state === 'pending' && ${STEP('form_submitted')}.dataset.state === 'pending' && ${STEP('approval')}.dataset.state === 'skipped'`, 'Bestellt');
  if (!(await b.evaluate(`${TOASTS}.includes('Formulare nachholen: Formular unterschrieben, Formular in Verwaltung')`))) throw new Error('Toast: ' + await b.evaluate(TOASTS));
  if (await b.evaluate(`${TOASTS}.includes('Übersprungen')`)) throw new Error('Toast nennt Formularschritte übersprungen: ' + await b.evaluate(TOASTS));
  // Issue #6: nachzuholender Formularschritt (orange „?“) lässt sich nachträglich abhaken
  if ((await b.evaluate(`${STEP('form_signed')}.querySelector('[data-step-box]').innerText.trim()`)) !== '?') throw new Error('Nachholen ohne Fragezeichen');
  await b.evaluate(`${STEP('form_signed')}.click()`);
  await b.waitFor(`${STEP('form_signed')}.dataset.state === 'done' && ${STEP('form_submitted')}.dataset.state === 'pending' && ${BADGE} === 'Bestellt'`, 'Formular nachgeholt');
  ok('Vor dem Formular bestellt: Formularschritte „nachholen“ (orange ?, im Toast genannt), nachträglich abhakbar');
  await b.screenshot('05-bestellt');
  // Nach „bestellt“: Geliefert und Rechnung da gleichzeitig als nächste Schritte; „Geliefert“ bucht den Rest
  const NEXT = `[...document.querySelectorAll('#view [data-step-label]')].filter((e) => e.classList.contains('font-semibold')).map((e) => e.dataset.stepLabel).join()`;
  await b.waitFor(`${NEXT} === 'delivered,invoice_received'`, 'zwei nächste Schritte');
  await b.evaluate(`${STEP('delivered')}.click()`);
  await b.waitFor(`${BADGE} === 'Geliefert' && ${STEP('delivered')}.dataset.state === 'done' && Alpine.$data(document.querySelector('[x-data=orderDetailView]')).deliveries.some((d) => d.note === 'Rest vollständig geliefert')`, 'Rest geliefert gebucht');
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`${BADGE} === 'Bestellt' && ${STEP('delivered')}.dataset.state === 'open' && !Alpine.$data(document.querySelector('[x-data=orderDetailView]')).deliveries.some((d) => d.note === 'Rest vollständig geliefert')`, 'Buchung zurückgenommen');
  ok('Nach „bestellt“ zwei nächste Schritte; „Geliefert“ bucht den Rest, „Rückgängig“ nimmt die Buchung zurück');
  // Haken „Geliefert“ entfernen: setzt alle Lieferungen zurück – roter Toast, ausgeführt erst nach 12 s
  const DETAIL = `Alpine.$data(document.querySelector('[x-data=orderDetailView]'))`;
  await b.evaluate(`${STEP('delivered')}.click()`);
  await b.waitFor(`${BADGE} === 'Geliefert' && ${STEP('delivered')}.dataset.state === 'done'`, 'wieder geliefert');
  await sleep(300);
  await b.evaluate(`${STEP('delivered')}.click()`);
  await b.waitFor(`${STEP('delivered')}.dataset.state === 'open' && ${TOAST_ACTION('Rückgängig')}?.closest('[data-toast]').className.includes('bg-red-700')`, 'Haken sofort weg, roter Toast');
  if (!(await b.evaluate(`${TOASTS}.includes('Ablage „Lieferscheine ohne Bestellung“')`))) throw new Error('Toast ohne Hinweis auf die Ablage: ' + await b.evaluate(TOASTS));
  await b.screenshot('05-geliefert-zuruecksetzen');
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`${STEP('delivered')}.dataset.state === 'done'`, 'Rückgängig: Haken wieder da');
  await sleep(12500);
  if ((await b.evaluate(BADGE)) !== 'Geliefert' || !(await b.evaluate(`${DETAIL}.deliveries.length`))) throw new Error('Trotz „Rückgängig“ zurückgesetzt');
  await b.evaluate(`${STEP('delivered')}.click()`);
  await b.waitFor(`${STEP('delivered')}.dataset.state === 'open'`, 'erneut entfernt');
  await b.waitFor(`${BADGE} === 'Bestellt' && ${DETAIL}.deliveries.length === 0 && document.body.innerText.includes('Lieferungen zurückgesetzt')`, 'nach 12 s zurückgesetzt', 20000);
  ok('Haken „Geliefert“ entfernen: roter Toast, „Rückgängig“ bricht ab, sonst nach 12 s alle Lieferungen zurückgesetzt');
  await b.navigate(PB_URL + '/#/');
  await b.waitFor(`[...${ORDER_LINKS}].some((a) => a.innerText.includes('04711') && !a.innerText.includes('2026IW')) && document.querySelector('[data-overview-table] th').parentElement.innerText.includes('Best.-Nr.')`, 'Kurznummer auf der Startseite (Smartphone)');
  ok('Formular geschrieben (Nummer per Dialog, normalisiert), bestellt');

  // PC: Tabelle mit Schritt-Checkboxen, Abhaken direkt in der Zeile
  await b.setViewport({ width: 1366, height: 900 }, false);
  const ROW = (text) => `[...document.querySelectorAll('[data-overview-table] tbody tr')].find((r) => r.innerText.includes(${JSON.stringify(text)}))`;
  await b.waitFor(`document.querySelector('[data-overview-table]')?.offsetParent && ${ROW('2026IW04711')}`, 'Tabelle');
  // PC: Warenkorb-Symbol klappt das Feld auf (kein Seitenwechsel), Escape schließt es
  await b.evaluate(`document.querySelector('[data-cart-button]').click()`);
  await b.waitFor(`document.querySelector('[data-cart-panel]')?.offsetParent && location.hash === '#/' && [...document.querySelectorAll('[data-cart-panel] button')].some((e) => e.innerText.includes('+ Position erfassen'))`, 'Warenkorb-Feld aufgeklappt');
  await b.screenshot('05-warenkorb-feld');
  await b.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await b.waitFor(`!document.querySelector('[data-cart-panel]').offsetParent`, 'Warenkorb-Feld geschlossen');
  ok('PC: Warenkorb-Symbol klappt die Warenkörbe mit Aktionen auf, Escape schließt');
  // PC: „+ Bestellung erfassen“ rechts unter der Tabelle – Bestellung von Hand übernehmen (Stand wählbar, mehrere Positionen)
  const NEW = `document.querySelector('[data-new-order-form]')`;
  await b.waitFor(`document.querySelector('[data-new-order-button]')?.getClientRects().length`, 'Knopf „+ Bestellung erfassen“ unter der Tabelle');
  const place = await b.evaluate(`(() => { const t = document.querySelector('[data-overview-table]').getBoundingClientRect();
    const k = document.querySelector('[data-new-order-button]').getBoundingClientRect();
    return { gap: Math.round(k.top - t.bottom), right: Math.round(Math.abs(k.right - t.right)) }; })()`);
  if (place.gap < 0 || place.gap > 40 || place.right > 24) throw new Error('„+ Bestellung erfassen“ nicht rechts unter der Tabelle: ' + JSON.stringify(place));
  await b.evaluate(`document.querySelector('[data-new-order-button]').click()`);
  await b.waitFor(`${NEW}?.offsetParent`, 'Maske „Bestellung erfassen“');
  await b.evaluate(`(() => { const s = document.querySelector('#new-order-supplier'); s.value = 'wuerth'; s.dispatchEvent(new Event('change')); })()`);
  await b.waitFor(`document.querySelector('[data-new-order-without]').checked`, 'Würth: ohne Nummer vorausgewählt');
  await b.evaluate(`(() => { const s = document.querySelector('#new-order-stage'); s.value = 'form_signed'; s.dispatchEvent(new Event('change')); })()`);
  await b.waitFor(`!document.querySelector('[data-new-order-without]').checked && document.querySelector('[data-new-order-without]').disabled`, 'vor „Bestellt“ nur mit Nummer');
  await b.evaluate(`(() => { const s = document.querySelector('#new-order-supplier'); s.value = 'reichelt'; s.dispatchEvent(new Event('change')); })()`);
  await b.fill('#new-order-number', '2026iw04800');
  const ROWINPUT = (i, n) => `document.querySelector('[data-new-order-row="' + ${i} + '"] td:nth-child(' + ${n} + ') input')`;
  const type = (i, n, v) => b.evaluate(`(() => { const e = ${ROWINPUT(i, n)}; e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input')); })()`);
  await type(0, 1, 'NE 555 DIP'); await type(0, 3, '4');
  await b.evaluate(`${ROWINPUT(0, 3)}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await b.waitFor(`document.activeElement === ${ROWINPUT(1, 1)}`, 'Enter: neue Zeile, Cursor in der Art.-Nr.');
  await type(1, 1, 'BC 547C'); await type(1, 2, 'Transistor'); await type(1, 3, '10');
  await b.screenshot('05-neue-bestellung');
  await b.clickText('[data-new-order-form] button', 'Bestellung anlegen');
  await b.waitFor(`location.hash.startsWith('#/orders/') && document.querySelector('#view [data-status-badge]')?.innerText.trim() === 'In Freigabe' && document.querySelector('[data-origin-manual]')?.offsetParent`, 'Bestellung angelegt und geöffnet');
  const manual = await b.evaluate(`(() => { const d = Alpine.$data(document.querySelector('[x-data=orderDetailView]'));
    return { items: d.items.map((i) => i.part_number + ':' + i.qty_ordered).sort().join(), steps: Object.keys(d.steps).sort().join(), no: d.order.internal_order_no }; })()`);
  if (manual.items !== 'BC 547C:10,NE 555 DIP:4' || manual.steps !== 'cart_closed,form_signed,form_written' || manual.no !== '2026IW04800') {
    throw new Error('Bestellung erfassen: ' + JSON.stringify(manual));
  }
  ok('PC: „+ Bestellung erfassen“ – Stand „Formular unterschrieben“, zwei Positionen per Enter, Bestellung geöffnet („von Hand angelegt“)');
  await b.navigate(PB_URL + '/#/');
  await b.waitFor(`document.querySelector('[data-overview-table]')?.offsetParent && ${ROW('2026IW04711')}`, 'zurück zur Tabelle');
  // PC: Scanner als Symbol in der Kopfzeile statt als Knopf auf der Startseite; Suche in der Filterzeile
  if (await b.evaluate(`!!document.querySelector('[data-bottom-bar]').getClientRects().length || [...document.querySelectorAll('#view button')].some((e) => e.offsetParent && e.innerText.includes('Lieferschein scannen'))`)) {
    throw new Error('PC: Leiste unten sichtbar oder „Lieferschein scannen“ noch als Knopf auf der Startseite');
  }
  await b.evaluate(`document.querySelector('[data-header-action=delivery-scanner]').click()`);
  const SCANNER_OPEN = `[...document.querySelectorAll('h2')].some((h) => h.offsetParent && h.innerText.includes('Lieferschein erfassen'))`;
  await b.waitFor(SCANNER_OPEN, 'Scanner über das Kopfzeilen-Symbol');
  // Scanner beginnt unter der Kopfzeile; Navigation über die Kopfzeile schließt ihn
  if (!(await b.evaluate(`document.querySelector('[data-scanner-close]').getBoundingClientRect().top >= document.getElementById('app-header').getBoundingClientRect().bottom`))) {
    throw new Error('Scanner liegt über der Kopfzeile');
  }
  await b.evaluate(`document.querySelector('[data-nav=favorites]').click()`);
  await b.waitFor(`location.hash === '#/favorites' && !(${SCANNER_OPEN})`, 'Scanner nach Navigation geschlossen');
  await b.navigate(PB_URL + '/#/');
  await b.waitFor(`${ORDER_LINKS}.length >= 1`, 'Startseite');
  await b.evaluate(`document.querySelector('[data-header-action=delivery-scanner]').click()`);
  await b.waitFor(SCANNER_OPEN, 'Scanner erneut geöffnet');
  await b.evaluate(`document.querySelector('[data-scanner-close]').click()`);
  await b.waitFor(`!(${SCANNER_OPEN})`, 'Scanner mit ✕ geschlossen');
  if (!(await b.evaluate(`(() => { const s = document.querySelector('[data-overview-search]').getBoundingClientRect(), g = document.querySelector('#filter-group').getBoundingClientRect(); return s.left > g.right && Math.abs(s.top - g.top) < 2; })()`))) {
    throw new Error('PC: Suche nicht rechts neben den Filtern');
  }
  ok('PC: Scanner als Symbol in der Kopfzeile, Suche rechts neben den Filtern');
  const cell = (step) => `${ROW('2026IW04711')}.querySelector('[data-step=${step}]')`;
  if ((await b.evaluate(`[${cell('form_written')}, ${cell('form_signed')}, ${cell('form_submitted')}, ${cell('approval')}, ${cell('ordered')}].map((e) => e.dataset.state).join()`)) !== 'done,done,pending,skipped,done') {
    throw new Error('Tabelle: Zustände der Schritte falsch');
  }
  // Tooltip: nur das Datum, als Sprechblase am Kästchen; offene Kästchen ohne Tooltip
  const TIP = `(getComputedStyle(document.querySelector('[data-tooltip]')).display !== 'none' ? document.querySelector('[data-tooltip]').innerText.trim() : '')`;
  await b.evaluate(`${cell('form_written')}.dispatchEvent(new MouseEvent('mouseenter'))`);
  await sleep(300);
  if (await b.evaluate(TIP)) throw new Error('Tooltip erscheint vor Ablauf der Verzögerung');
  await b.waitFor(`/^\\d{1,2}\\.\\d{1,2}\\.\\d{4}$/.test(${TIP})`, 'Tooltip mit Datum');
  // innerhalb von 1 s zum nächsten Kästchen: sofort
  await b.evaluate(`${cell('form_written')}.dispatchEvent(new MouseEvent('mouseleave')); ${cell('ordered')}.dispatchEvent(new MouseEvent('mouseenter'))`);
  if (!(await b.evaluate(TIP))) throw new Error('Folgetooltip nicht sofort');
  await b.screenshot('05a-tooltip');
  await b.evaluate(`${cell('ordered')}.dispatchEvent(new MouseEvent('mouseleave')); ${cell('invoice_signed')}.dispatchEvent(new MouseEvent('mouseenter'))`);
  await b.waitFor(`${TIP} === ''`, 'kein Tooltip am offenen Kästchen');
  await b.evaluate(`${cell('invoice_signed')}.dispatchEvent(new MouseEvent('mouseleave'))`);
  ok('Tooltip am Kästchen zeigt nur das Datum, erst nach Verzögerung, Folgetooltip sofort');

  // PC, Ablauf in der Bestellung: Verweilen über der Beschriftung → blau, unterstrichen, Stift; Klick → Datumsdialog
  await b.evaluate(`${ROW('2026IW04711')}.querySelector('a').click()`);
  await b.waitFor(`document.querySelector('[data-step-label=ordered]')?.offsetParent`, 'Bestellung (PC)');
  const EDIT = `getComputedStyle(document.querySelector('[data-step-edit=ordered]')).opacity === '1'`;
  await b.evaluate(`document.querySelector('[data-step-label=ordered]').dispatchEvent(new MouseEvent('mouseenter'))`);
  await sleep(200);
  if (await b.evaluate(EDIT)) throw new Error('Stift erscheint vor Ablauf der Wartezeit');
  await b.waitFor(`${EDIT} && document.querySelector('[data-step-label=ordered]').classList.contains('text-blue-700') && document.querySelector('[data-step-label=ordered]').contains(document.querySelector('[data-step-edit=ordered]'))`, 'Stift nach Verweilen (im selben Knopf)');
  await b.evaluate(`document.querySelector('[data-step-label=ordered]').click()`);
  await b.waitFor(`document.querySelector('#step-date')?.offsetParent`, 'Datumsdialog über die Beschriftung');
  await b.clickText('[data-step-dialog] button', 'Abbrechen');
  await b.evaluate(`document.querySelector('[data-step-label=ordered]').dispatchEvent(new MouseEvent('mouseleave'))`);
  await b.waitFor(`!(${EDIT})`, 'Stift weg nach Verlassen');
  // warm wie Tooltips: innerhalb von 1 s die nächste Beschriftung → sofort
  const EDIT2 = `getComputedStyle(document.querySelector('[data-step-edit=form_written]')).opacity === '1'`;
  await b.evaluate(`document.querySelector('[data-step-label=form_written]').dispatchEvent(new MouseEvent('mouseenter'))`);
  if (!(await b.evaluate(EDIT2))) throw new Error('Bearbeiten nicht sofort (warm)');
  await b.evaluate(`document.querySelector('[data-step-label=form_written]').dispatchEvent(new MouseEvent('mouseleave'))`);
  ok('PC: Beschriftung nach Verweilen blau mit Stift, Klick ändert das Datum');
  await b.navigate(PB_URL + '/#/');
  await b.waitFor(`document.querySelector('[data-overview-table]')?.offsetParent && ${ROW('2026IW04711')}`, 'zurück zur Tabelle');
  await b.evaluate(`${cell('invoice_received')}.click()`);
  await b.waitFor(`${cell('invoice_received')}.dataset.state === 'done'`, 'in der Tabelle abgehakt');
  await b.screenshot('05a-tabelle');
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`${cell('invoice_received')}.dataset.state === 'open'`, 'Rückgängig in der Tabelle');
  ok('PC: Tabelle mit Schritt-Checkboxen (Haken, Strich, leer), Abhaken in der Zeile, Rückgängig');

  // PC: Positionen als Tabelle – eine Zeile je Gruppe, Storno über die Spalte „Bestellt“ (Mouser, bestellt)
  const PC_ITEM = (pn) => `[...document.querySelectorAll('[data-items-table] [data-item]')].find((r) => r.dataset.part === ${JSON.stringify(pn)})`;
  const mouserId = await b.evaluate(`(async () => { const { pb } = await import('/core/pb.js'); return (await pb.collection('orders').getFirstListItem('internal_order_no = "2026IW04711"')).id; })()`);
  await b.navigate(PB_URL + '/#/orders/' + mouserId);
  await b.waitFor(`${PC_ITEM('595-SN74HC595N')}?.offsetParent`, 'Positionstabelle');
  const groupsShown = await b.evaluate(`[...${PC_ITEM('595-SN74HC595N')}.querySelectorAll('[data-group]')].map((g) => g.innerText.trim()).join()`);
  if (!groupsShown.includes('Gruppe A') || !groupsShown.includes('Gruppe B')) throw new Error('Gruppenzeilen: ' + groupsShown);
  if ((await b.evaluate(`${PC_ITEM('595-SN74HC595N')}.querySelectorAll('tr').length`)) < 2) throw new Error('keine eigene Zeile je Gruppe');
  await b.evaluate(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-cell=qty_cancelled]').click()`);
  await b.waitFor(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-cell-input=qty_cancelled]')`, 'Feld „storniert“');
  await b.evaluate(`(() => { const i = ${PC_ITEM('595-SN74HC595N')}.querySelector('[data-cell-input=qty_cancelled]'); i.value = '2'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await b.waitFor(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-cell=qty_cancelled]')?.innerText.replace(/\\s+/g, '') === '10−2' && ${PC_ITEM('595-SN74HC595N')}.querySelector('[data-open]').innerText.trim() === '8'`, 'Storno 2, offen 8');
  await b.screenshot('05b-positionen-pc');
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-cell=qty_cancelled]')?.innerText.trim() === '10'`, 'Storno zurückgenommen');
  ok('PC: Positionen mit einer Zeile je Gruppe; Storno per Klick auf „Bestellt“, „Rückgängig“');

  // Issue #4: ab „bestellt“ sind Art.-Nr./Bezeichnung markierbarer Text; das Kopiersymbol kopiert sie
  // Kopiersymbol erst nach Verweilen über der Zelle (wie Tooltips), beim Wechsel zur nächsten Zelle sofort
  const CELL_POS = (pn, field) => `(() => { const r = ${PC_ITEM(pn)}.querySelector('[data-cell=${field}]').getBoundingClientRect(); return [r.left + 5, r.top + r.height / 2]; })()`;
  const REVEALED = (pn, field) => `'revealed' in ${PC_ITEM(pn)}.querySelector('[data-cell=${field}]').closest('td').dataset`;
  await b.mouse('mouseMoved', ...(await b.evaluate(CELL_POS('595-SN74HC595N', 'part_number'))));
  if (await b.evaluate(REVEALED('595-SN74HC595N', 'part_number'))) throw new Error('Kopiersymbol ohne Verzögerung');
  await b.waitFor(REVEALED('595-SN74HC595N', 'part_number'), 'Kopiersymbol nach Verweilen');
  await b.mouse('mouseMoved', ...(await b.evaluate(CELL_POS('595-SN74HC595N', 'name'))));
  if (!(await b.evaluate(REVEALED('595-SN74HC595N', 'name')))) throw new Error('Kopiersymbol beim Wechsel nicht sofort');
  if (await b.evaluate(REVEALED('595-SN74HC595N', 'part_number'))) throw new Error('Kopiersymbol der vorigen Zelle bleibt');
  await b.mouse('mouseMoved', 1, 1);
  if ((await b.evaluate(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-cell=part_number]').tagName`)) !== 'SPAN') throw new Error('Art.-Nr. nicht als Text');
  await b.evaluate(`window.__clipboard = null; navigator.clipboard.writeText = (t) => { window.__clipboard = t; return Promise.resolve(); }`);
  await b.evaluate(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-copy=part_number]').click()`);
  await b.waitFor(`window.__clipboard === '595-SN74HC595N' && ${PC_ITEM('595-SN74HC595N')}.querySelector('[data-copy=part_number]').getAttribute('aria-label') && ${PC_ITEM('595-SN74HC595N')}.querySelector('[data-copy=part_number]').classList.contains('text-emerald-600')`, 'Art.-Nr. kopiert (Haken)');
  const fullName = await b.evaluate(`(async () => { const { pb } = await import('/core/pb.js'); return (await pb.collection('order_items').getFirstListItem('order = "${mouserId}" && part_number = "595-SN74HC595N"')).name; })()`);
  await b.evaluate(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-copy=name]').click()`);
  await b.waitFor(`window.__clipboard === ${JSON.stringify(fullName)}`, 'Bezeichnung kopiert');
  // ohne Zugriff auf die Zwischenablage: Text markiert, Hinweis
  await b.evaluate(`navigator.clipboard.writeText = () => Promise.reject(new Error('verweigert'))`);
  await b.evaluate(`${PC_ITEM('595-SN74HC595N')}.querySelector('[data-copy=part_number]').click()`);
  await b.waitFor(`window.getSelection().toString() === '595-SN74HC595N' && [...document.querySelectorAll('[data-toast]')].some((t) => t.innerText.includes('Kopieren war nicht möglich'))`, 'Art.-Nr. markiert');
  ok('PC: ab „bestellt“ Art.-Nr./Bezeichnung markierbar, Kopiersymbol (nach Verweilen) kopiert sie (sonst markiert)');

  // PC: Warenkorb – Klick macht die Zeile zur Eingabezeile (Enter speichert), Löschen sofort mit „Rückgängig“
  const conrad = await addItem(login.token, { supplier: 'farnell', part_number: 'C-100', name: 'Kabel', qty: 2, group: groupA });
  await b.navigate(PB_URL + '/#/carts/' + conrad.order.id);
  await b.waitFor(`${PC_ITEM('C-100')}?.offsetParent`, 'Warenkorb Conrad');
  await b.evaluate(`${PC_ITEM('C-100')}.querySelector('[data-cell=qty_ordered]').click()`);
  await b.waitFor(`${PC_ITEM('C-100')}.querySelector('[data-cell-input=qty_ordered]')?.offsetParent && !${PC_ITEM('C-100')}.querySelector('[data-cell-input=name]')`, 'nur diese Zelle editierbar');
  await b.evaluate(`(() => { const i = ${PC_ITEM('C-100')}.querySelector('[data-cell-input=qty_ordered]'); i.value = '4'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await b.waitFor(`!${PC_ITEM('C-100')}.querySelector('[data-cell-input=qty_ordered]') && ${PC_ITEM('C-100')}.querySelector('[data-cell=qty_ordered]').innerText.trim() === '4'`, 'Menge gespeichert');
  // Kopiersymbol auch bei bearbeitbaren Zellen: kopiert, ohne die Zelle zu öffnen
  await b.evaluate(`window.__clipboard = null; navigator.clipboard.writeText = (t) => { window.__clipboard = t; return Promise.resolve(); }`);
  await b.evaluate(`${PC_ITEM('C-100')}.querySelector('[data-copy=part_number]').click()`);
  await b.waitFor(`window.__clipboard === 'C-100'`, 'Art.-Nr. im Warenkorb kopiert');
  if (await b.evaluate(`!!${PC_ITEM('C-100')}.querySelector('[data-cell-input]')`)) throw new Error('Kopieren hat die Zelle geöffnet');
  await b.evaluate(`${PC_ITEM('C-100')}.querySelector('[data-item-delete]').click()`);
  await b.waitFor(`!${PC_ITEM('C-100')}`, 'sofort ausgeblendet');
  if (await b.evaluate(`document.querySelector('#confirm-dialog')?.open`)) throw new Error('Sicherheitsabfrage beim Löschen');
  // Issue #8: sofort auf dem Server gelöscht; gleich wieder erfasst bleibt die neue Position (kein spätes Löschen)
  if ((await listRecords('order_items', `order = "${conrad.order.id}"`)).length) throw new Error('Position nicht sofort gelöscht');
  await addItem(login.token, { supplier: 'farnell', part_number: 'c-100', qty: 1 });
  await b.waitFor(`${PC_ITEM('C-100')}?.querySelector('[data-cell=qty_ordered]').innerText.trim() === '1'`, 'neu erfasst sichtbar');
  // „Rückgängig“: gelöschte Menge (4, davon 2 für Gruppe A) wird dazugebucht
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`${PC_ITEM('C-100')}?.querySelector('[data-cell=qty_ordered]').innerText.trim() === '5'`, 'wiederhergestellt und zusammengeführt');
  const [c100] = await listRecords('order_items', `order = "${conrad.order.id}"`);
  if (c100.name !== 'Kabel' || c100.group_allocation_note !== 'ohne Gruppe: 1x | Gruppe A: 2x') throw new Error('Wiederhergestellt: ' + JSON.stringify(c100));
  ok('Issue #8: Position sofort gelöscht, gleich neu erfasst bleibt erhalten; „Rückgängig“ bucht die gelöschte dazu');
  // Warenkorb löschen: sofort gelöscht, zur Startseite; „Rückgängig“ stellt ihn (neu) her und öffnet ihn
  await b.clickText('#view button', 'Warenkorb löschen');
  await b.waitFor(`location.hash === '#/' && ${TOASTS}.includes('Warenkorb Farnell gelöscht')`, 'Warenkorb gelöscht (Toast)');
  if (await b.evaluate(`document.querySelector('#confirm-dialog')?.open`)) throw new Error('Sicherheitsabfrage beim Warenkorb');
  if ((await listRecords('orders', `id = "${conrad.order.id}"`)).length) throw new Error('Warenkorb nicht sofort gelöscht');
  await b.evaluate(`${TOAST_ACTION('Rückgängig')}.click()`);
  await b.waitFor(`location.hash.startsWith('#/carts/') && location.hash !== '#/carts/${conrad.order.id}' && ${PC_ITEM('C-100')}?.offsetParent`, 'wiederhergestellter Warenkorb');
  if ((await b.evaluate(`${PC_ITEM('C-100')}.querySelector('[data-cell=qty_ordered]').innerText.trim()`)) !== '5') throw new Error('Menge nach Wiederherstellen');
  await b.setViewport();
  ok('PC: Warenkorb – Klick bearbeitet nur die Zelle (Enter), Kopiersymbol kopiert; Position und Warenkorb sofort gelöscht, „Rückgängig“ stellt wieder her');

  await b.navigate(PB_URL + '/#/groups');
  await b.waitFor(`document.querySelector('[x-data=groupsView]') && [...document.querySelectorAll('#view li')].some((l) => l.innerText.includes('Gruppe B'))`, 'Gruppenliste');
  await b.evaluate(`[...document.querySelectorAll('#view li')].find((l) => l.innerText.includes('Gruppe B')).click()`);
  // Auf die geladenen Positionen warten – „Anteil“ steht auch im festen Erklärtext und taugt nicht als Signal.
  const GROUP_ITEMS = `document.querySelectorAll('#view section:nth-of-type(2) li')`;
  try {
    await b.waitFor(`!Alpine.$data(document.querySelector('[x-data=groupsView]')).loadingItems && ${GROUP_ITEMS}.length === 2`, 'Projekt-Status');
  } catch (_) {
    throw new Error(`Gruppe B: ${await b.evaluate(`${GROUP_ITEMS}.length`)} statt 2 Positionen`);
  }
  ok('Projekt-Status Gruppe B');

  // Schneller Wechsel A → B, die Antwort für A kommt zuletzt: es bleiben die Positionen von B stehen
  await b.evaluate(`(() => {
    const orig = window.fetch;
    window.__restoreFetch = () => { window.fetch = orig; };
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      const slow = url.includes('order_items') && url.includes(${JSON.stringify(groupA)});
      return slow ? new Promise((r) => setTimeout(r, 1500)).then(() => orig(input, init)) : orig(input, init);
    };
  })()`);
  await b.evaluate(`[...document.querySelectorAll('#view li')].find((l) => l.innerText.includes('Gruppe A')).click()`);
  await b.evaluate(`[...document.querySelectorAll('#view li')].find((l) => l.innerText.includes('Gruppe B')).click()`);
  await sleep(2500); // verzögerte Antwort für A ist eingetroffen
  await b.evaluate('window.__restoreFetch()');
  const shown = await b.evaluate(`JSON.stringify([document.querySelector('#view section:nth-of-type(2) h2')?.innerText, ${GROUP_ITEMS}.length])`);
  if (shown !== JSON.stringify(['Gruppe B', 2])) throw new Error('Nach schnellem Wechsel angezeigt: ' + shown);
  ok('schneller Gruppenwechsel: späte Antwort der vorigen Gruppe wird verworfen');

  // Gruppe über die Oberfläche anlegen: Vorschlag der Veranstaltung, aktuelles Semester vorausgewählt
  await b.clickText('#view button', '+ Gruppe');
  await b.waitFor(`document.querySelector('#group-course')?.offsetParent`, 'Gruppenformular');
  const suggestions = await b.evaluate(`[...document.querySelectorAll('#known-courses option')].map((o) => o.value)`);
  if (!suggestions.includes('Elektronik-Projekt')) throw new Error('Veranstaltung wird nicht vorgeschlagen: ' + suggestions);
  const year = await b.evaluate(`document.querySelectorAll('.modal-panel select')[1].value`);
  if (!year) throw new Error('Semesterjahr nicht vorausgewählt');
  await b.fill('#group-course', 'Elektronik-Projekt');
  await b.fill('#group-name', 'gruppe a');
  await b.evaluate(`(() => { const s = document.querySelectorAll('.modal-panel select'); s[0].value = 'WS'; s[0].dispatchEvent(new Event('change')); s[1].value = '2026'; s[1].dispatchEvent(new Event('change')); })()`);
  await b.clickText('.modal-panel button', 'Speichern');
  await b.waitFor(`document.body.innerText.includes('existiert bereits')`, 'Dublette abgelehnt');
  await b.fill('#group-name', 'Gruppe C');
  await b.clickText('.modal-panel button', 'Speichern');
  await b.waitFor(`[...document.querySelectorAll('#view h2')].some((h) => h.innerText === 'Elektronik-Projekt (WS 2026/27)') && document.body.innerText.includes('Gruppe C')`, 'neue Gruppe in Liste');
  ok('Gruppe anlegen: Vorschlag, Semesterauswahl, Dublette abgelehnt');
  await b.screenshot('05-gruppen');

  // Erwartet sind nur die 400er-Antworten auf den absichtlich falschen Code und die absichtliche Dublette.
  const expected = [/status of 400.*auth-with-otp/, /status of 400.*collections\/groups\/records/];
  const unexpected = b.problems.filter((p) => !expected.some((re) => re.test(p)));
  if (unexpected.length) throw new Error('Fehler in der Browser-Konsole:\n  ' + unexpected.join('\n  '));
  ok('keine Fehler in der Browser-Konsole');
} catch (err) {
  failed = true;
  console.error('✖', err.message);
  await b.screenshot('fehler').catch(() => {});
} finally {
  await disableRateLimits().catch(() => {});
  await b.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
