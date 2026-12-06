// Sammel-Warenkorb pro Lieferant (ARCHITECTURE.md Kap. 4.2).

const {
  SUPPLIERS, normalizePartNumber, normalizeShopName, readJSON, positiveInt,
} = require(`${__hooks}/lib/util.js`);

const NO_GROUP_LABEL = "ohne Gruppe";

/** Offenen Korb für Lieferant (bei `other`: je Shop-Name, case-insensitive) suchen oder anlegen. */
function findOrCreateOpenCart(app, supplier, shopName, userId) {
  const carts = app.findRecordsByFilter(
    "orders", "supplier = {:supplier} && status = 'angefragt'", "created", 0, 0,
    { supplier: supplier }
  );
  const wanted = shopName.toLowerCase();
  const existing = carts.find((c) => c.getString("supplier_custom_name").toLowerCase() === wanted);
  if (existing) return existing;

  const order = new Record(app.findCollectionByNameOrId("orders"));
  order.set("supplier", supplier);
  order.set("supplier_custom_name", shopName);
  order.set("status", "angefragt");
  order.set("custom_fields", {});
  if (userId) order.set("created_by", userId);
  app.save(order);
  return order;
}

function allocationNote(allocations) {
  return allocations.map((a) => a.groupName + ": " + a.qty + "x").join(" | ");
}

/** Stückpreis aus der Eingabe (leer → null), sonst Fehler. */
function parsePrice(value) {
  const price = value === undefined || value === null || value === "" ? null : Number(value);
  if (price !== null && (!isFinite(price) || price < 0)) {
    throw new BadRequestError("Der Stückpreis muss eine Zahl ≥ 0 sein.");
  }
  return price;
}

/** Gruppe zur ID (leer → null), unbekannte ID → Fehler. */
function resolveGroup(app, id) {
  if (!id) return null;
  try {
    return app.findRecordById("groups", String(id));
  } catch (_) {
    throw new BadRequestError("Unbekannte Gruppe: " + id);
  }
}

/**
 * Menge mit Gruppenanteilen in den Korb buchen: Position gleicher Bestellnummer ergänzen oder neu anlegen.
 * spec: { partNumber (normalisiert), name, url, price (oder null), qty, allocations: [{ group: Record|null, qty }] }
 * Die Anteile müssen nicht `qty` ergeben (z. B. später geänderte Gesamtmenge beim Wiederherstellen).
 */
function mergeIntoCart(app, order, spec) {
  const items = app.findRecordsByFilter("order_items", "order = {:order}", "", 0, 0, { order: order.id });
  let item = items.find((it) => normalizePartNumber(it.getString("part_number")) === spec.partNumber);
  const merged = !!item;

  if (!item) {
    item = new Record(app.findCollectionByNameOrId("order_items"));
    item.set("order", order.id);
    item.set("part_number", spec.partNumber);
    item.set("name", spec.name);
    item.set("qty_ordered", 0);
    item.set("qty_delivered", 0);
    item.set("qty_cancelled", 0);
  }

  item.set("qty_ordered", item.getInt("qty_ordered") + spec.qty);
  if (!item.getString("name") && spec.name) item.set("name", spec.name);
  if (!item.getString("url") && spec.url) item.set("url", spec.url);
  if (spec.price !== null && !item.getFloat("price_unit")) item.set("price_unit", spec.price);

  const groups = Array.from(item.getStringSlice("groups"));
  const allocations = readJSON(item, "group_allocations", []);
  for (const a of spec.allocations) {
    const key = a.group ? a.group.id : null;
    if (a.group && groups.indexOf(a.group.id) === -1) groups.push(a.group.id);
    const entry = allocations.find((x) => (x.groupId || null) === key);
    if (entry) {
      entry.qty += a.qty;
    } else {
      allocations.push({ groupId: key, groupName: a.group ? a.group.getString("name") : NO_GROUP_LABEL, qty: a.qty });
    }
  }
  item.set("groups", groups);
  item.set("group_allocations", allocations);
  item.set("group_allocation_note", allocationNote(allocations));

  app.save(item);
  return { item: item, merged: merged };
}

/** Lieferant und Shop-Name prüfen; Ergebnis { supplier, shopName }. */
function resolveSupplier(input) {
  const supplier = String(input.supplier || "");
  if (SUPPLIERS.indexOf(supplier) === -1) {
    throw new BadRequestError("Unbekannter Lieferant: " + supplier);
  }
  const shopName = supplier === "other" ? normalizeShopName(input.supplier_custom_name) : "";
  if (supplier === "other" && !shopName) {
    throw new BadRequestError("Bei „Sonstiger Lieferant“ ist der Shop-Name erforderlich.");
  }
  return { supplier: supplier, shopName: shopName };
}

/**
 * Position in den offenen Sammelkorb buchen bzw. mit vorhandener Position zusammenführen.
 * Muss innerhalb einer Transaktion aufgerufen werden.
 *
 * input: { supplier, supplier_custom_name?, part_number, name?, qty, group?, url?, price_unit? }
 * Die Bezeichnung ist optional; eine später gelieferte Bezeichnung wird bei leerer Position übernommen.
 */
function addItemToSupplierCart(app, input, userId) {
  const { supplier, shopName } = resolveSupplier(input);
  const partNumber = normalizePartNumber(input.part_number);
  if (!partNumber) throw new BadRequestError("Die Bestellnummer ist erforderlich.");
  const qty = positiveInt(input.qty, "Die Menge");
  const price = parsePrice(input.price_unit);
  const group = resolveGroup(app, input.group);

  const order = findOrCreateOpenCart(app, supplier, shopName, userId);
  const result = mergeIntoCart(app, order, {
    partNumber: partNumber,
    name: String(input.name || "").trim(),
    url: String(input.url || "").trim(),
    price: price,
    qty: qty,
    allocations: [{ group: group, qty: qty }],
  });
  return { order: order, item: result.item, merged: result.merged };
}

/** Gruppe zur ID oder null – beim Wiederherstellen ist eine inzwischen gelöschte Gruppe kein Fehler („ohne Gruppe“). */
function findGroupOrNull(app, id) {
  if (!id) return null;
  try {
    return app.findRecordById("groups", String(id));
  } catch (_) {
    return null;
  }
}

/**
 * Gelöschte Positionen wiederherstellen – „Rückgängig“ nach „Position löschen“ bzw. „Warenkorb löschen“ (Issue #8).
 * Gelöscht wird sofort; der Browser behält die Positionen und schickt sie hierher zurück. Sie werden wie beim
 * Erfassen in den offenen Korb des Lieferanten gebucht: Gibt es die Bestellnummer dort inzwischen wieder, werden
 * Menge und Gruppenanteile addiert; gibt es keinen offenen Korb mehr, entsteht ein neuer (Ersteller `created_by`,
 * falls angegeben und vorhanden). Muss innerhalb einer Transaktion aufgerufen werden.
 *
 * input: { supplier, supplier_custom_name?, created_by?,
 *          items: [{ part_number, name?, url?, price_unit?, qty_ordered, group_allocations?: [{ groupId, qty }] }] }
 * Antwort: { order, items, merged } (merged = Anzahl zusammengeführter Positionen)
 */
function restoreCartItems(app, input, userId) {
  const { supplier, shopName } = resolveSupplier(input);
  const list = Array.isArray(input.items) ? input.items : [];
  if (!list.length) throw new BadRequestError("Keine Positionen zum Wiederherstellen.");

  let creator = userId;
  if (input.created_by) {
    try {
      creator = app.findRecordById("users", String(input.created_by)).id;
    } catch (_) { /* Nutzer gibt es nicht mehr: wer wiederherstellt */ }
  }

  const order = findOrCreateOpenCart(app, supplier, shopName, creator);
  const items = [];
  let merged = 0;
  list.forEach((raw, i) => {
    const entry = raw || {};
    const partNumber = normalizePartNumber(entry.part_number);
    if (!partNumber) throw new BadRequestError("Position " + (i + 1) + ": Die Bestellnummer ist erforderlich.");
    const qty = positiveInt(entry.qty_ordered, "Position " + (i + 1) + ": Die Menge");
    const allocations = (Array.isArray(entry.group_allocations) ? entry.group_allocations : [])
      .map((a) => ({ group: findGroupOrNull(app, a && a.groupId), qty: positiveInt(a && a.qty, "Position " + (i + 1) + ": Der Gruppenanteil") }));
    const result = mergeIntoCart(app, order, {
      partNumber: partNumber,
      name: String(entry.name || "").trim(),
      url: String(entry.url || "").trim(),
      price: parsePrice(entry.price_unit),
      qty: qty,
      allocations: allocations.length ? allocations : [{ group: null, qty: qty }],
    });
    if (result.merged) merged++;
    items.push(result.item);
  });
  return { order: order, items: items, merged: merged };
}

module.exports = { addItemToSupplierCart, restoreCartItems, allocationNote, parsePrice, resolveGroup, NO_GROUP_LABEL };
