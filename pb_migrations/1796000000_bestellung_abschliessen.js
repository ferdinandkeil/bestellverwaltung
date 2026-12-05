// Datenmigration (ARCHITECTURE.md Kap. 4.3, 12/2026): Schritt „Warenkorb abgeschlossen“ (`cart_closed`).
//
// Bisher schloss der erste Schritt der Bestell-Spur den Warenkorb; jetzt geschieht das ausdrücklich über
// „Bestellung abschließen“. Jede Bestellung, die nicht mehr im Warenkorb ist, bekommt den Schritt als erledigt
// **ohne Datum und Nutzer** (der Zeitpunkt ist nicht bekannt). Die Phase ändert sich dadurch nicht: Alle
// betroffenen Bestellungen haben schon einen Formularschritt oder „bestellt“.
// Bestellungen, die den Schritt schon haben, bleiben unverändert (erneuter Lauf ändert nichts).
//
// Voraussetzung: pb_schema.json ist importiert (Schritt „cart_closed“, Phase „neu“).
// Auf einer frischen Installation (noch keine Collection „orders“) gibt es nichts umzustellen.
// Die Logik ist bewusst eigenständig (Stand 12/2026) und hängt nicht von pb_hooks/lib ab.

migrate((app) => {
  try {
    app.findCollectionByNameOrId("orders");
  } catch (_) {
    return; // frische Installation: das Schema wird erst danach importiert
  }
  let stepsCol;
  try {
    stepsCol = app.findCollectionByNameOrId("order_steps");
  } catch (_) {
    stepsCol = null;
  }
  const stepField = stepsCol && stepsCol.fields.getByName("step");
  const statusField = app.findCollectionByNameOrId("orders").fields.getByName("status");
  if (!stepField || stepField.values.indexOf("cart_closed") === -1 || statusField.values.indexOf("neu") === -1) {
    throw new Error("Migration Bestellung abschließen: zuerst pb_schema.json importieren (Schritt „cart_closed“ " +
      "bzw. Phase „neu“ fehlen), dann neu starten.");
  }

  let migrated = 0;
  for (const order of app.findRecordsByFilter("orders", "status != 'angefragt'", "created", 0, 0)) {
    const has = app.findRecordsByFilter("order_steps", "order = {:id} && step = 'cart_closed'", "", 1, 0, { id: order.id });
    if (has.length) continue;
    const r = new Record(stepsCol);
    r.set("order", order.id);
    r.set("step", "cart_closed");
    app.save(r);
    migrated++;
  }
  app.logger().info("Migration Bestellung abschließen abgeschlossen", "bestellungen", migrated);
}, (app) => {
  // Nicht umkehrbar: Die angelegten Schritte ohne Datum sind von später angelegten (z. B. aus Lieferschein)
  // nicht zu unterscheiden. Ein Zurückspielen des alten Stands erfordert ein Backup.
});
