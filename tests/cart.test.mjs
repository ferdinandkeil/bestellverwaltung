import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  setup, resetData, createUser, createGroup, addItem, listRecords, expectHttpError, http,
} from './helpers.mjs';

let u;
beforeEach(async () => {
  await setup();
  await resetData();
  u = await createUser('Besteller');
});

test('Akzeptanzkriterium: gleiche Nummer für zwei Gruppen wird zu einer Position verschmolzen', async () => {
  const a = await createGroup('Gruppe A');
  const b = await createGroup('Gruppe B');

  const r1 = await addItem(u.token, { supplier: 'mouser', part_number: ' 595-sn74hc595n ', name: 'Schieberegister', qty: 5, group: a.id });
  const r2 = await addItem(u.token, { supplier: 'mouser', part_number: '595-SN74HC595N', name: 'egal', qty: 3, group: b.id });

  assert.equal(r1.merged, false);
  assert.equal(r2.merged, true);
  assert.equal(r1.order.id, r2.order.id);
  assert.equal(r1.order.status, 'angefragt');
  assert.equal(r1.order.created_by, u.user.id);

  const items = await listRecords('order_items');
  assert.equal(items.length, 1);
  const it = items[0];
  assert.equal(it.part_number, '595-SN74HC595N');
  assert.equal(it.name, 'Schieberegister');
  assert.equal(it.qty_ordered, 8);
  assert.deepEqual([...it.groups].sort(), [a.id, b.id].sort());
  assert.deepEqual(it.group_allocations, [
    { groupId: a.id, groupName: 'Gruppe A', qty: 5 },
    { groupId: b.id, groupName: 'Gruppe B', qty: 3 },
  ]);
  assert.equal(it.group_allocation_note, 'Gruppe A: 5x | Gruppe B: 3x');
});

test('gleiche Gruppe zweimal erhöht deren Anteil; ohne Gruppe wird separat geführt', async () => {
  const a = await createGroup('Gruppe A');
  await addItem(u.token, { supplier: 'reichelt', part_number: 'NE 555', name: 'Timer', qty: 2, group: a.id });
  await addItem(u.token, { supplier: 'reichelt', part_number: 'ne 555', name: 'Timer', qty: 4, group: a.id });
  await addItem(u.token, { supplier: 'reichelt', part_number: 'NE 555', name: 'Timer', qty: 1 });

  const [it] = await listRecords('order_items');
  assert.equal(it.qty_ordered, 7);
  assert.equal(it.group_allocation_note, 'Gruppe A: 6x | ohne Gruppe: 1x');
});

test('Bestellnummer: mehrfacher und unsichtbarer Leerraum wird zusammengefasst, einzelne Leerzeichen bleiben', async () => {
  const a = await addItem(u.token, { supplier: 'reichelt', part_number: ' mkds 1,5 3 5,08 ', name: 'Klemme', qty: 1 });
  assert.equal(a.item.part_number, 'MKDS 1,5 3 5,08');
  for (const variant of ['MKDS  1,5\t3 5,08', 'MKDS\u00A01,5 3\u202F5,08', 'MKDS 1,5\u200B 3 5,08']) {
    const r = await addItem(u.token, { supplier: 'reichelt', part_number: variant, name: 'Klemme', qty: 1 });
    assert.equal(r.merged, true, JSON.stringify(variant));
    assert.equal(r.item.id, a.item.id);
  }
  const other = await addItem(u.token, { supplier: 'reichelt', part_number: 'MKDS1,535,08', name: 'ohne Leerzeichen', qty: 1 });
  assert.equal(other.merged, false, 'ganz ohne Leerzeichen ist es eine andere Nummer');

  // auch beim direkten Bearbeiten einer Position
  const edited = await http('PATCH', `/api/collections/order_items/records/${other.item.id}`, {
    token: u.token, json: { part_number: 'XIAO\u00A0\u00A0esp32c6 ' },
  });
  assert.equal(edited.part_number, 'XIAO ESP32C6');
});

test('verschiedene Lieferanten landen in verschiedenen Körben', async () => {
  const r1 = await addItem(u.token, { supplier: 'mouser', part_number: 'X1', name: 'X', qty: 1 });
  const r2 = await addItem(u.token, { supplier: 'farnell', part_number: 'X1', name: 'X', qty: 1 });
  const r3 = await addItem(u.token, { supplier: 'printus', part_number: 'X1', name: 'X', qty: 1 });
  assert.notEqual(r1.order.id, r2.order.id);
  assert.equal(r3.order.supplier, 'printus');
  assert.equal(new Set([r1.order.id, r2.order.id, r3.order.id]).size, 3);
});

test('„other“: ein Korb je Shop-Name, Groß-/Kleinschreibung egal', async () => {
  const c1 = await addItem(u.token, { supplier: 'other', supplier_custom_name: 'Conrad', part_number: 'A', name: 'A', qty: 1 });
  const c2 = await addItem(u.token, { supplier: 'other', supplier_custom_name: ' conrad ', part_number: 'B', name: 'B', qty: 1 });
  const d1 = await addItem(u.token, { supplier: 'other', supplier_custom_name: 'Digikey', part_number: 'A', name: 'A', qty: 1 });
  assert.equal(c1.order.id, c2.order.id);
  assert.notEqual(c1.order.id, d1.order.id);
  assert.equal(c1.order.supplier_custom_name, 'Conrad');
  await expectHttpError(addItem(u.token, { supplier: 'other', part_number: 'A', name: 'A', qty: 1 }), 400);
});

test('gleichzeitige Buchungen verlieren keine Mengen und erzeugen nur einen Korb', async () => {
  const groups = await Promise.all([1, 2, 3, 4, 5].map((i) => createGroup('G' + i)));
  await Promise.all(groups.map((g, i) =>
    addItem(u.token, { supplier: 'voelkner', part_number: 'R-10K', name: 'Widerstand 10k', qty: i + 1, group: g.id })));

  const orders = await listRecords('orders');
  assert.equal(orders.length, 1);
  const [it] = await listRecords('order_items');
  assert.equal(it.qty_ordered, 1 + 2 + 3 + 4 + 5);
  assert.equal(it.group_allocations.length, 5);
});

test('Bezeichnung ist optional und wird später ergänzt, wenn sie fehlt', async () => {
  const a = await addItem(u.token, { supplier: 'mouser', part_number: 'OHNE-NAME', qty: 1 });
  assert.equal(a.item.name, '');
  const b = await addItem(u.token, { supplier: 'mouser', part_number: 'ohne-name', name: 'Nachgetragen', qty: 1 });
  assert.equal(b.item.id, a.item.id);
  assert.equal(b.item.name, 'Nachgetragen');
  const c = await addItem(u.token, { supplier: 'mouser', part_number: 'OHNE-NAME', name: 'Anders', qty: 1 });
  assert.equal(c.item.name, 'Nachgetragen', 'vorhandene Bezeichnung wird nicht überschrieben');
});

test('Validierung: Pflichtfelder, Menge, Lieferant, Gruppe', async () => {
  await expectHttpError(addItem(u.token, { supplier: 'amazon', part_number: 'A', name: 'A', qty: 1 }), 400);
  await expectHttpError(addItem(u.token, { supplier: 'mouser', part_number: '  ', name: 'A', qty: 1 }), 400);
  await expectHttpError(addItem(u.token, { supplier: 'mouser', part_number: 'A', name: 'A', qty: 0 }), 400);
  await expectHttpError(addItem(u.token, { supplier: 'mouser', part_number: 'A', name: 'A', qty: 1.5 }), 400);
  await expectHttpError(addItem(u.token, { supplier: 'mouser', part_number: 'A', name: 'A', qty: 1, group: 'gibtesnicht1234' }), 400);
  assert.equal((await listRecords('orders')).length, 0, 'fehlgeschlagene Buchungen hinterlassen keinen Korb');
});

test('ohne Login keine Buchung', async () => {
  await expectHttpError(addItem(undefined, { supplier: 'mouser', part_number: 'A', name: 'A', qty: 1 }), 401);
});

// ---- Wiederherstellen nach sofortigem Löschen (Issue #8) ----
const restore = (token, data) => http('POST', '/api/lab/cart-items/restore', { token, json: data });

test('Issue #8: Position gelöscht und gleich neu erfasst → bleibt erhalten; „Rückgängig“ addiert die gelöschte', async () => {
  const a = await createGroup('Gruppe A');
  const b = await createGroup('Gruppe B');
  await addItem(u.token, { supplier: 'reichelt', part_number: 'NE 555', name: 'Timer', qty: 2, group: a.id, price_unit: 0.4, url: 'https://example.com/ne555' });
  const r = await addItem(u.token, { supplier: 'reichelt', part_number: 'NE 555', qty: 3, group: b.id });
  const [old] = await listRecords('order_items');
  // sofort gelöscht (wie die Oberfläche), dann dieselbe Nummer neu erfasst
  await http('DELETE', `/api/collections/order_items/records/${old.id}`, { token: u.token });
  const again = await addItem(u.token, { supplier: 'reichelt', part_number: 'ne 555', qty: 1 });
  assert.equal(again.merged, false);
  assert.equal(again.order.id, r.order.id);
  let items = await listRecords('order_items');
  assert.equal(items.length, 1);
  assert.equal(items[0].qty_ordered, 1);

  // „Rückgängig“: gelöschte Position wird wie beim Erfassen dazugebucht
  const res = await restore(u.token, {
    supplier: 'reichelt',
    items: [{ part_number: old.part_number, name: old.name, url: old.url, price_unit: old.price_unit, qty_ordered: old.qty_ordered, group_allocations: old.group_allocations }],
  });
  assert.equal(res.order.id, r.order.id);
  assert.equal(res.merged, 1);
  items = await listRecords('order_items');
  assert.equal(items.length, 1);
  const it = items[0];
  assert.equal(it.qty_ordered, 6);
  assert.equal(it.name, 'Timer');
  assert.equal(it.url, 'https://example.com/ne555');
  assert.equal(it.price_unit, 0.4);
  assert.deepEqual([...it.groups].sort(), [a.id, b.id].sort());
  assert.equal(it.group_allocation_note, 'ohne Gruppe: 1x | Gruppe A: 2x | Gruppe B: 3x');
});

test('Issue #8: Warenkorb gelöscht → „Rückgängig“ legt neuen Korb mit Ersteller und allen Positionen an', async () => {
  const a = await createGroup('Gruppe A');
  const other = await createUser('Kollegin');
  const first = await addItem(other.token, { supplier: 'other', supplier_custom_name: 'Pollin', part_number: 'P-1', name: 'Kabel', qty: 4, group: a.id });
  await addItem(other.token, { supplier: 'other', supplier_custom_name: 'Pollin', part_number: 'P-2', qty: 1 });
  const before = await listRecords('order_items');
  await http('DELETE', `/api/collections/orders/records/${first.order.id}`, { token: u.token });
  assert.equal((await listRecords('order_items')).length, 0);

  const res = await restore(u.token, {
    supplier: 'other', supplier_custom_name: 'Pollin', created_by: other.user.id,
    items: before.map((i) => ({ part_number: i.part_number, name: i.name, qty_ordered: i.qty_ordered, group_allocations: i.group_allocations })),
  });
  assert.notEqual(res.order.id, first.order.id);
  assert.equal(res.order.status, 'angefragt');
  assert.equal(res.order.created_by, other.user.id);
  assert.equal(res.order.supplier_custom_name, 'Pollin');
  assert.equal(res.merged, 0);
  const items = await listRecords('order_items');
  assert.deepEqual(items.map((i) => `${i.part_number}:${i.qty_ordered}:${i.group_allocation_note}`).sort(),
    ['P-1:4:Gruppe A: 4x', 'P-2:1:ohne Gruppe: 1x']);
});

test('Wiederherstellen: geänderte Gesamtmenge bleibt, gelöschte Gruppe wird „ohne Gruppe“, Fehler rollen alles zurück', async () => {
  const res = await restore(u.token, {
    supplier: 'mouser',
    items: [{ part_number: 'X-1', qty_ordered: 10, group_allocations: [{ groupId: 'gibtesnicht0000', qty: 6 }] }],
  });
  const [it] = await listRecords('order_items');
  assert.equal(it.qty_ordered, 10);
  assert.equal(it.group_allocation_note, 'ohne Gruppe: 6x');
  assert.equal(res.order.created_by, u.user.id);

  await expectHttpError(restore(u.token, { supplier: 'mouser', items: [] }), 400);
  await expectHttpError(restore(u.token, {
    supplier: 'mouser', items: [{ part_number: 'X-2', qty_ordered: 1 }, { part_number: 'X-3', qty_ordered: 0 }],
  }), 400);
  assert.equal((await listRecords('order_items')).length, 1);
  await expectHttpError(restore('', { supplier: 'mouser', items: [{ part_number: 'X-4', qty_ordered: 1 }] }), 401);
});
