# Implementierungsplan

> Stand: 2026-11-22 (UI-Überarbeitung begonnen, zuerst Verwaltungsschritte). Phase 1 und 4 abgenommen (Nachtrag TME/Würth deployt); Go-Live erfolgt; Phase 2 und 3 als Beta im Betrieb getestet (bleiben Beta bis zur Abnahme nach längerer Erprobung). Phase 5 zurückgestellt; Hilfe vor dem Rollout an weitere Nutzer eingeplant.
>
> Phasenweise arbeiten, nach jeder Phase Feedback einholen. Kein JS-Build (kein npm/Vite/Webpack); einzige Ausnahme ist der CSS-Build mit dem Tailwind Standalone CLI. Vorgaben: `ARCHITECTURE.md`, `pb_schema.json`, `CLAUDE.md`.

---

## Phase 1: Fundament, Server-Logik & Kern-UI (Branch `phase-1-core`)

### 1a – Schema & Server
1. `pb_schema.json` erweitern: `orders.shipping_cost`, `orders.invoice_total`, `order_items.qty_cancelled`, neue Collections `deliveries` und `delivery_items`; `order_items.moodle_entry_ids` entfernen; API-Rules laut ARCHITECTURE Kap. 2; OTP 10 min + deutsche Mail.
2. `pb_hooks/`: Routen `POST /api/lab/cart-items`, `POST /api/lab/orders/{id}/status`, `POST /api/lab/orders/{id}/deliveries`; Record-Hooks (`created_by`, Status-Neuberechnung nach Positionsänderung). Alles transaktional.
3. `tests/` (`node --test`, nur eingebaute Module): Merge (gleiche Nummer, zwei Gruppen), gleichzeitige Adds, `other` je Shop-Name, Status-Kette inkl. „zurück“, Auto-Lieferstatus mit Storno, Lieferbuchung inkl. Gegenbuchung, gesperrte Direktzugriffe.
4. `scripts/dev-server.sh`: Test-Instanz mit `pb_data` außerhalb von Dropbox, Mailpit als SMTP.

### 1b – Frontend
1. `scripts/fetch-vendor.sh` + `pb_public/vendor/` (Alpine.js 3.17.5, PocketBase JS SDK 0.28.1); `scripts/build-css.sh` + `tailwind/app.src.css` (Tailwind Standalone CLI 4.3.3).
2. `index.html` (App-Shell, Navigation *Bestellungen*, *Gruppen/Projekte*, *Logout*, Hash-Router), `core/pb.js`, `core/api.js`, `core/config.js`, `core/plugin-registry.js`.
3. Views:
   * **Login:** zweistufig (E-Mail → Code), Hinweis bei fehlendem Code.
   * **Dashboard:** Bestellungen mit Filter nach Status, Lieferant, Gruppe; Fortschritt je Bestellung; Position manuell erfassen (Hinweis „Shop-Bestellnummer“); Slot `dashboard-actions`; Realtime-Aktualisierung.
   * **Bestell-Detail:** Positionen mit `group_allocation_note`, Bestellt / Geliefert / Storniert / Rückstand; Lieferbuchung (Eingabe, „+1“, „Rest komplett“); Lieferhistorie; Storno-Menge; Positionen bearbeiten laut ARCHITECTURE 4.3; Status-Buttons inkl. „Einen Schritt zurück“; Versandkosten, Netto/Brutto, Rechnungsbetrag; Anhänge hochladen/löschen; Slot `order-detail-actions`.
   * **Gruppen/Projekte:** Gruppen je Veranstaltung + Semester anlegen/bearbeiten/aktiv schalten (Vorschläge für die Veranstaltung, Semesterauswahl WS/SS + Jahr); je Gruppe ihre Positionen mit Bestellstatus und Rückstand.

### 1c – Doku
`docs/DEPLOYMENT.md`: Uberspace-Dienst (supervisord), Deploy von `pb_public/` + `pb_hooks/`, Schema-Import, SMTP, Backups von `pb_data`, Update-Vorgehen.

**Akzeptanzkriterien:** Login per OTP (über Mailpit) funktioniert; zwei Bauteile mit gleicher Artikelnummer für zwei Gruppen landen im selben Sammelkorb als eine Position mit addierter Menge und Gruppen-Hinweis; Lieferbuchungen und Storno setzen den Status korrekt; alle Tests grün.

---

## Meilenstein: Go-Live (Phase 1 + Phase 2 als Beta)
1. Durchführung durch den Nutzer nach der Checkliste in `docs/DEPLOYMENT.md` (Kap. 0); Login-Mails über ein Postfach auf Uberspace.
2. Härtung: Rate-Limiting aktiv, Proxy-Header für die Client-IP, MFA für den Admin, Backups geprüft.
3. Erste Labor-Nutzer und Gruppen anlegen, Probebetrieb. Bestellwünsche bis Phase 3 von Hand erfassen.
4. Erfahrungen aus dem Probebetrieb (inkl. Scanner-Beta mit echten Lieferscheinen) als Rückmeldung für die folgenden Phasen sammeln.

---

## Phase 2: Lieferschein-Erfassung (Branch `phase-2-delivery-scanner`)

**Status:** als **Beta** in `main` und im Go-Live enthalten (in der App gekennzeichnet); endgültige Abnahme nach dem Test mit echten Handyfotos.
1. ✔ Ansatz evaluiert und entschieden: Browser-OCR (Tesseract.js) mit Entzerrung (jscanify/OpenCV.js), Beleg als PDF.
2. ✔ `modules/delivery-scanner/` in den Slots `order-detail-actions` und `dashboard-actions` (Details ARCHITECTURE Kap. 6), Profile Reichelt, TME, Würth Elektronik.
3. ✔ Unit-Tests (Abgleich, PDF) und Browser-Test mit synthetischem, schräg fotografiertem Beleg.
4. ✔ **Problem melden:** fehlgeschlagene Erkennungen landen mit Originalfotos und OCR-Ergebnis in `scan_reports`, Mail mit Link an die Superuser; Abholen zur Analyse mit `scripts/fetch-scan-reports.mjs` (löscht danach auf dem Server).
5. ✔ **Positionen nachtragen** (11/2026): nicht zugeordnete Lieferschein-Zeile als vergessene Position nachtragen und mitbuchen; ebenso in der Detailansicht; gekennzeichnet (ARCHITECTURE Kap. 4.5).
6. ✔ **Lieferscheine ohne Bestellung** (11/2026): Bestellung aus dem Lieferschein anlegen (Nummer oder ausdrücklich ohne) bzw. ohne Profil in die Ablage „Lieferscheine ohne Bestellung“ legen und später zuordnen (ARCHITECTURE Kap. 4.6). Profile verbessert („3ST“).
7. ✔ **Bedienung auf dem Handy** (11/2026, Rückmeldung aus dem Test im Betrieb): Eckenauswahl ohne Scrollen (Bild eingepasst, feste Knopfleiste), Lupe beim Ziehen eines Eckpunkts.
8. ✔ **Erkennung verbessert, Mouser-Profil** (21.11.2026, Branch `scanner-ocr-verbesserung`): volle Auflösung, Aufbereitung der Seite für die OCR (Hintergrund ausgleichen, Tabellenlinien entfernen), Mengenzellen gezielt als Zahl lesen, Plausibilität über bestellte/ausstehende Menge, Hinweis bei unscharfem Foto, Ersatz-Eckensuche (helle Fläche; hilft bei gefaltetem Blatt). Bewertet mit allen bisher gemeldeten echten Belegen und Handyfotos von Testbelegen (Regressionsvergleich vorher/nachher, Werkzeuge in `samples/testbelege/`, nicht im Repo):
   * Mouser (echter Beleg, 10 Positionen): Mengen 0/10 → 9/10 richtig, 1 als „nicht lesbar“ markiert (offene Menge vorgeschlagen).
   * TME 1/2 → 2/2; interne Bestellnummer jetzt auch bei Reichelt, Mouser und Farnell gelesen; Würth, TME 2, Reichelt unverändert richtig.
   * Keine falsche Menge ohne Prüfhinweis (Fotos des Mouser-Nachbaus mit leichter Unschärfe: 3–4 von 6 sicher, Rest markiert).
   * Alternativen geprüft: PaddleOCR (RapidOCR/ONNX) liest frei stehenden Text besser, übersieht aber die einzelnen Ziffern in Mouser-Zellen ganz und ist 2–4× langsamer → bei Tesseract geblieben. Eigenes Ziffern-Netz zurückgestellt (nur falls das Zellen-Lesen nicht reicht).
9. Offen:
   * Gemeldete Lieferscheine auswerten und Erkennung/Profile nachbessern (erste Auswertung 11/2026: TME und Würth ohne Profil, OCR gut; daraus die Zuordnung über die interne Bestellnummer).
   * Test mit echten Handyfotos **im Labor** (Labor ist nicht vor Ort; später). Dafür die Dev-Instanz im WLAN erreichbar machen (Option für `scripts/dev-server.sh`, noch nicht umgesetzt) oder nach dem Go-Live direkt auf Uberspace testen.
   * Profile für Farnell und Voelkner, sobald Beispielbelege vorliegen (am einfachsten per „Problem melden“). Mouser ist an einem echten Beleg (2 Seiten) geprüft; weitere Meldungen abwarten.
   * TME und Würth sind nur an je einem echten Beleg geprüft (11/2026); weitere Meldungen abwarten.
   * **Auswertung Mouser/Farnell (20.11.2026):** Lieferant im Kopf gut lesbar; Mouser-Bestellnummern gut, die kleinen Mengen in den Tabellenzellen liest Tesseract auch bei voller Auflösung und als Ausschnitt nicht (Cactus Mirage als Alternative getestet: ebenso wenig). Interne Bestellnummer erst ohne Verkleinerung auf 3200 px lesbar. Farnell: Bestellnummer unterstrichen, Menge unter Barcode – beides nicht gelesen. Daraus geplant: volle Kameraauflösung ✔, Eckenerkennung bei gefaltetem Blatt ✔ (teilweise, Ersatz über helle Fläche), Lieferanten-Erkennung Mouser ✔, Mengenlesung Mouser ✔ (Punkt 8). Drehen im Ecken-Schritt und Vorschaubilder im echten Seitenformat ✔ (Issue #9). Noch offen: Warnung bei fest gewählter, aber nicht passender Bestellung, Auswahlweg in der Meldung, Lieferanten-Erkennung Farnell.
   * ✔ **Kamera im Scanner mit automatischem Auslösen** (22.11.2026, Branch `scanner-kamera`): umgesetzt laut ARCHITECTURE 4.6 Schritt 2. Die Machbarkeit war vorher mit der Test-Seite `kamera-test.html` und dem Testblatt KT1 auf dem Handy geprüft (volle Auflösung über `takePhoto()`, Hauptkamera statt 0,5×, Auslösen nach 0,4 s Ruhe aus freier Hand); die Test-Seite ist entfernt. Dabei auch: Schärfe nur an Kanten gemessen (vorher vom Textanteil abhängig), Teillieferung ohne Bestätigung durch den Lieferschein immer *prüfen*, Verwechslungen Buchstabe/Ziffer, Bestellung über leicht verlesene interne Nummern offener Bestellungen finden. Noch offen: Drehen im Ecken-Schritt bzw. automatisch (Querformat-Belege werden hochkant fotografiert), Test auf dem Handy durch den Nutzer.

## Phase 3: Moodle-Import (Branch `phase-3-moodle-import`)

**Status:** als **Beta** umgesetzt (in der App gekennzeichnet); Abnahme nach dem ersten echten Import.
1. ✔ Beispiel-CSV ausgewertet (11/2026): keine Bezeichnung → **Bezeichnung überall optional**; Gruppe steht in der Spalte „Gruppe“ (bei von Dozenten angelegten Einträgen fehlerhaft → von Hand zuweisen).
2. ✔ `modules/moodle-import/` (Papa Parse 5.7.0 aus `vendor/`) im Slot `dashboard-actions` (seit `ui-warenkorb`: Symbol im Slot `header-actions`): Datei, Zuordnung (Veranstaltung/Semester, Spalten, Lieferanten, Gruppen), Vorschau.
3. ✔ **Interaktive Gruppenzuweisung** mit markiertem Vorschlag bei gleichnamiger Gruppe; Zuweisung je Zeile möglich.
4. ✔ Hinweise auf offenen Korb und Dubletten; Buchen über `POST /api/lab/cart-items/batch` (alles oder nichts, inkl. neuer Gruppen).
5. ✔ Tests: Route (Rollback, Zeilennummern), CSV-Auswertung, Browser-Durchlauf mit synthetischer CSV.
6. Offen: erster echter Import im Semesterbetrieb; ggf. Moodle-Formular um „Bezeichnung“ ergänzen (wird automatisch erkannt).

## Phase 4: Shop-Export (Branch `phase-4-shop-export`)

**Status:** abgenommen (11/2026).
1. ✔ Formate für **Mouser, Reichelt und TME** an den CSV-Uploads der Shops verifiziert (Vorlagen + Test-Uploads, 11/2026); Farnell und Voelkner vorerst nicht. Entscheidung: **nur CSV**, kein Copy & Paste.
2. ✔ `modules/shop-export/shop-exporter.js` + `formats.js` im Slot `order-detail-actions`: Vorschau und CSV-Download (Menge = `qty_ordered − qty_cancelled`), Formate in ARCHITECTURE Kap. 6.
3. ✔ Button „Exportiert & auf ‚Bestellt‘ setzen“ (mit interner Bestellnummer, optional `supplier_order_no`) über die Status-Route; angehalten, wenn sich der Warenkorb seit dem Download geändert hat.
4. Tests: `tests/shop-export.test.mjs` (Formate), `tests/e2e-shop-export.mjs` (Browser).

**Nachtrag 11/2026 (Branch `lieferanten-tme-wuerth`, vor Phase 5 eingeschoben):**
1. ✔ TME und Würth Elektronik als feste Lieferanten (`tme`, `wuerth`); bestehende „sonstige“ Bestellungen per Migration (`pb_migrations/`, erstmals genutzt) umgestellt.
2. ✔ Würth wird per Mail bestellt (meist Muster): Export als Liste „Menge × Artikelnummer“ zum Kopieren in die Mail – Erweiterung der Entscheidung „nur CSV“ für Lieferanten ohne Shop-Upload.
3. ✔ „Ohne interne Bestellnummer“ beim Bestellen ausdrücklich wählbar und gespeichert (`orders.without_internal_order_no`), bei Würth vorausgewählt.
4. Tests: `tests/migration.test.mjs` (eigene PocketBase-Instanz), Erweiterungen in `status`, `shop-export`, `e2e-shop-export`.

**Nachtrag 11/2026 (Branch `lieferant-printus`):**
1. ✔ Printus (Bürobedarf, Webshop mit interner Bestellnummer) als fester Lieferant `printus`; keine Migration (keine Altbestellungen), vorerst kein Scanner-Profil.
2. ✔ Export als **Abhakliste** (Printus nimmt je Eingabe nur eine Nummer ohne Menge an): je Position Haken für Nummer und Menge, Stand im Browser, „Bestellt“ erst bei vollständiger Liste (ARCHITECTURE Kap. 6). Tests in `shop-export.test.mjs` und `e2e-shop-export.mjs`.
3. Später (Phase 6): Erfassung über den Printus-Produktlink (Nummer aus der URL übernehmen).

## Favoriten (Branch `favoriten`, eingeschoben 11/2026)
**Status:** umgesetzt, Abnahme durch den Nutzer ausstehend. Entscheidungen in ARCHITECTURE Kap. 2 (Rechte) und 4.7.
1. ✔ Schema: `favorite_lists`, `favorite_items` (Rechte: alle lesen, nur Besitzer ändert), Record-Hooks (Nummer normalisieren, Lieferant/Shop-Name, Preisstand).
2. ✔ Route `POST /api/lab/favorite-lists/from-order` (`lib/favorites.js`, transaktional); Sammel-Import gibt `price_unit` weiter.
3. ✔ Oberfläche: Menüpunkt „Favoriten“ (Übersicht mit Filter „nur eigene und öffentliche“), Listenansicht (bearbeiten, in den Warenkorb legen), Knopf „In Favoriten“ in der Bestellung (`modules/favorites/`).
4. ✔ Tests: Rechte, Übernahme (Auswahl, Lieferant, Dubletten, Preis), Browser-Durchlauf (`tests/favorites.test.mjs`, `tests/e2e-favorites.mjs`).
5. Später: Liste kopieren.

## UI-Überarbeitung (eingeschoben 11/2026)
Ziel: Bedienbarkeit und Orientierung am tatsächlichen Ablauf; Schwerpunkt UX, nicht visuelles Design. Ausgangslage (Rückmeldung des Nutzers): Hauptnutzer ist der Laboringenieur, gearbeitet wird am PC, das Handy dient fast nur zum Einscannen; Lieferscheine werden beim Auspacken gesammelt. Häufigste Aufgaben: Lieferungen buchen, Bestellungen auslösen. Schmerzpunkte: Übersicht auf der Startseite, Darstellung der Positionen. Der Verwaltungsweg (Formular, Unterschrift, Freigabe, Rechnung) wurde bisher in einer eigenen Tabelle geführt.
Vorgehen: **Ansicht für Ansicht, jede in einem eigenen Branch**, nach jedem Branch Abnahme.

### Verwaltungsschritte (Branch `prozessschritte`)
**Status:** abgenommen (22.11.2026). Entscheidungen in ARCHITECTURE Kap. 4.3 und 7, Deploy-Hinweis in `docs/DEPLOYMENT.md`.
1. Schema: Collection `order_steps` (erledigt = Datensatz, Datum leer = unbekannt, kein „übersprungen“-Feld), `orders.subject` („Was“), `orders.delivered_at`; Phasen `angefragt|freigabe|bestellt|teilgeliefert|geliefert|abgeschlossen` statt `geprueft`/`abgerechnet`.
2. Migration der Altbestellungen (Schritte bis zum Stand ohne Datum, Freigabe nicht, `geprueft`/`abgerechnet` auf Lieferstand zurück).
3. Hooks: Route `POST /api/lab/orders/{id}/steps` ersetzt `/status`; Phase serverseitig abgeleitet; Lieferschein-Bestellung legt `ordered` (+ Formularschritte ohne Datum) an.
4. Oberfläche: Schritte in der Bestellung (abhaken mit Datum, zurücknehmen, übersprungen grau), Shop-Export setzt „bestellt“, Phasen in Filtern und Ablage.
5. Tests: Schritte, Phase, Rechte, Migration, Lieferschein, Browser-Durchläufe.

### Startseite (Branch `ui-startseite`)
**Status:** abgenommen (22.11.2026). Entscheidungen in ARCHITECTURE Kap. 7 (Startseite, „Handeln statt fragen“, keine Beträge) und 4.1/4.3 (`closed_at`).
1. Toasts mit Aktionen („Rückgängig“, „Datum ändern“), verzögertes Löschen (`deferredAction`).
2. `orders.closed_at` (Hook), `date: null` = Datum unbekannt in der Schritt-Route; Tests.
3. Startseite: Tabelle mit Schritt-Checkboxen (PC), kompakte aufklappbare Tabelle und „Lieferschein scannen“ (Smartphone/Tablet), Filter (Phase, Zeitraum, Lieferant, Gruppe), Suche; abgeschlossene ausgegraut.
4. Verwaltungsschritte in der Bestellung ebenfalls ohne Rückfrage (gemeinsame Logik); Ablage „Lieferscheine ohne Bestellung“: Löschen mit „Rückgängig“; Preisfeld im Formular „Position erfassen“ entfällt.
5. Browser-Tests angepasst.

### Warenkorb-Symbol (Branch `ui-warenkorb`, auf `ui-startseite`)
**Status:** abgenommen (22.11.2026). Entscheidung in ARCHITECTURE Kap. 7 (Warenkorb-Symbol) und Kap. 5 (Slot `header-actions`).
1. Symbol mit Zahl der offenen Positionen in der Kopfzeile; Ausklappfeld (höchstens 5 Positionen je Korb), auf dem Smartphone Seite `#/carts`.
2. „+ Position erfassen“ rechtsbündig unter den Warenkörben, Moodle-Import als Symbol links neben dem Warenkorb (Slot `header-actions`); Warenkorb-Leiste und Erfassen-Knöpfe der Startseite entfallen.
3. Smartphone: Warenkorb als fester Knopf unten rechts, Seite Warenkörbe mit ✕ zurück; Navigation und Logout im Hamburger-Menü.
4. Browser-Tests angepasst (Startseite, Merge, Moodle-Import, Ausklappfeld am PC, Menü und Knopf auf dem Smartphone).

### Bestellansicht (Branch `ui-bestellung`)
**Status:** abgenommen (23.11.2026). Fragen geklärt (`samples/prozess/Fragen_UI_Bestellung.md`); Entscheidungen in ARCHITECTURE Kap. 4.4 und 7.
1. ✔ Ablauf (22.11.2026): verbundene Kästchen mit Abzweig ab „Bestellt“, nächste Schritte, Tooltip/Stift/Lupe, Vorschau-Häkchen, keine Hauptknöpfe; „Geliefert“ bucht den Rest (`POST …/deliveries/rest`, Rückgängig über `DELETE /api/lab/deliveries/{id}`). Entscheidungen in ARCHITECTURE Kap. 4.4 und 7.
2. ✔ Positionen (23.11.2026): Tabelle am PC mit einer Zeile je Gruppe, Liefermenge bzw. Kästchen „Rest“ je Zeile (gesammelt zu einer Buchung), Storno über „Bestellt“, Eingabezeile im Warenkorb, Löschen mit „Rückgängig“; Abschnitt „Kosten“, Link und „+1“ entfallen.
3. ✔ Kopf (Felder als Text, per Klick editierbar), Bearbeiten je Zelle (Storno/Geliefert im Rahmen mit Minus/Plus, Haken „alles geliefert“), Scanner-Knopf und „Lieferung mit Beleg“ entfernt, Anhänge eingeklappt mit PDF-Vorschau, Fußzeile mit Version, Lieferhistorie entfällt (Belege unter Anhänge, Lieferdaten im Tooltip an „Geliefert“), abgeschlossen nur lesbar; „Handeln statt fragen“ für Warenkorb und Anhang löschen sowie „Exportiert & bestellt“ im Shop-Export.

### Startseite, Nachbesserung (Branch `ui-startseite-2`)
**Status:** abgenommen (23.11.2026). Entwickelt auf `ui-bestellung`, per Cherry-Pick ohne den Stand der Bestellansicht nach `main` übernommen.
1. ✔ Hintergrund Karopapier mit Kaffeeflecken und Bleistift-Bauteilen (Experiment, übernommen); Rahmen als `border` statt 1-px-`ring` (ARCHITECTURE Kap. 7).
2. ✔ „Lieferschein scannen“ ab 640 px als Symbol in der Kopfzeile; Suche rechts in der Filterzeile; Auswahlfelder so hoch wie Eingabefelder.
3. ✔ Nebenbei (Branch `cache-control`): Oberfläche mit `Cache-Control: no-cache` (ARCHITECTURE Kap. 9).

### Smartphone-Ansicht (Branch `ui-mobil`)
**Status:** abgenommen (24.11.2026). Entscheidungen in ARCHITECTURE Kap. 5 (Slot `bottom-bar`) und 7 (Hauptnavigation, Fußzeile).
1. ✔ Feste Leiste unten: Pille mit Bestellungen, Favoriten, Warenkorb (nur Symbole) und runder Scanner-Knopf (Slot `bottom-bar`); ausgeblendet bei offener Tastatur. Ersetzt den Warenkorb-Knopf unten rechts und „Lieferschein scannen“ oben auf der Startseite.
2. ✔ Hamburger-Menü nur noch mit Gruppen/Projekte, Name/Logout und Version; Fußzeile auf dem Smartphone entfällt. Symbole auch in der Kopfzeile am PC.
3. ✔ Scanner und Moodle-Import unter der Kopfzeile, ✕ oben rechts, schließen beim Navigieren; Pille mit gleitender Markierung und Rückmeldung beim Antippen (CSS). Bestellansicht auf dem Handy so belassen.

## Rückmeldungen aus dem Betrieb (11/2026, je Thema ein Branch)
### Scanner: Auslösen von Hand (Branch `scanner-manuell`)
**Status:** abgenommen (25.11.2026; Test auf älteren Handys nach dem Deploy). Anlass: Scanner-Meldung 25.11.2026 („Papierkanten nicht richtig erkannt“, helles Blatt auf hellem Tisch) und Bedienung auf älteren Handys. Entscheidungen in ARCHITECTURE Kap. 6 (delivery-scanner, Schritte 2 und 3).
1. ✔ Live-Eckenerkennung und automatisches Auslösen entfernt; jedes Foto geht nach „Fertig“ durch die Eckenprüfung.
2. ✔ Eckensuche: Masken aus Helligkeit, Sättigung und beidem, Auswahl nach Überdeckung; Vierecke in den Bildecken verworfen (auch bei der Kantenkontur). Synthetischer Testfall „helles Blatt auf hellem Tisch“ in `tests/e2e-scanner.mjs`.

### „Geliefert“ zurücksetzen (Branch `geliefert-zuruecksetzen`, Issue #1)
**Status:** abgenommen (25.11.2026). Entscheidungen in ARCHITECTURE Kap. 4.4 und 7.
1. ✔ Route `POST /api/lab/orders/{id}/deliveries/reset`: alle Buchungen löschen, Mengen 0, Belege in die Ablage „Lieferscheine ohne Bestellung“.
2. ✔ Haken „Geliefert“ im Ablauf (und auf der Startseite) entfernen: roter Toast 12 s mit „Rückgängig“, erst danach ausgeführt.

### Neue Bestellung von Hand (Branch `neue-bestellung`, Issue #2)
**Status:** abgenommen (25.11.2026). Entscheidungen in ARCHITECTURE Kap. 4.8.
1. ✔ Route `POST /api/lab/orders/manual` mit wählbarem Stand, Herkunft `manuell` (neuer Wert in `pb_schema.json`, keine Datenmigration); Prüfung gemeinsam mit „Bestellung aus Lieferschein“ (`lib/new-orders.js`).
2. ✔ Knopf „+ Neue Bestellung“ rechts unter der Tabelle der Startseite (PC), Maske mit Positionstabelle; Testdaten in `dev-seed.mjs`.

### Bestellung abschließen (Branch `bestellung-abschliessen`)
**Status:** abgenommen (05.12.2026) durch den Nutzer. Anlass: Der Warenkorb wurde bisher nebenbei durch den ersten Verwaltungsschritt geschlossen; künftig ein ausdrücklicher Schritt wie beim Checkout eines Shops. Bezug: Issue #6 (bestellt ohne Formular).
Entscheidungen des Nutzers: eigene Warenkorb-Seite mit „Bestellung abschließen“ (ersetzt die Bestellansicht für offene Körbe), danach eine Abschluss-Seite (interne Bestellnummer optional oder „Muster“ = ohne interne Bestellnummer, „Was“ und Notizen optional); neue Phase **„Neue Bestellung“** vor „Formular geschrieben“; „bestellt“ kommt immer später (auch bei Mustern); der Abschluss ist zurücknehmbar.
1. **Schema + Migration:** Schritt `cart_closed` „Warenkorb abgeschlossen“ (neuer Wert in `order_steps.step`), erster Schritt der Bestell-Spur; Phase `neu` „Neue Bestellung“ (neuer Wert in `orders.status`) zwischen `angefragt` und `freigabe`. Bestehende Bestellungen mit einem Schritt der Bestell-Spur bekommen `cart_closed` als erledigt **ohne Datum und Nutzer** (Phase unverändert).
2. **Hooks:**
   * Phase: kein Schritt der Bestell-Spur → `angefragt`; nur `cart_closed` → `neu`; weiterer Schritt außer `ordered` → `freigabe`; Rest wie bisher.
   * Route `POST /api/lab/orders/{id}/checkout` `{internal_order_no?, without_internal_order_no?, subject?, notes?}`: in einer Transaktion Felder setzen und `cart_closed` anlegen (leerer Korb abgelehnt, Nummer und „Muster“ zugleich abgelehnt). `cart_closed` lässt sich über die Schritt-Route nicht abhaken, nur zurücknehmen.
   * Alle übrigen Schritte der Bestell-Spur erst nach `cart_closed` (im offenen Korb abgelehnt) – damit auch kein „bestellt“ direkt aus dem Korb mehr (Muster: über die Abschluss-Seite, dann „bestellt“).
   * Zurücknehmen von `cart_closed` nur, solange kein weiterer Schritt der Bestell-Spur erledigt ist und es keinen anderen offenen Korb für den Lieferanten gibt (wie bisher beim Wiederöffnen).
   * „Bestellung aus Lieferschein“ und „Bestellung übernehmen“ legen `cart_closed` ohne Datum mit an.
3. **Oberfläche:**
   * Warenkorb-Seite (`views/cart-view.js`, `#/carts/{id}`): Positionen wie bisher im Korb (bearbeiten, „+ Position“, löschen), „Warenkorb löschen“, unten rechts „Bestellung abschließen“; keine Verwaltungsschritte. Warenkorb-Symbol, Seite Warenkörbe und Startseite verlinken dorthin; `#/orders/{id}` leitet bei einem offenen Korb dorthin um (und umgekehrt).
   * Abschluss-Seite (`#/carts/{id}/abschliessen`): Lieferant und Positionen zur Kontrolle (nur lesbar), interne Bestellnummer oder „Muster (ohne interne Bestellnummer)“ (bei Würth vorausgewählt), „Was“, Notizen; „Bestellung abschließen“ → Bestellansicht, Toast mit „Rückgängig“.
   * Bestellansicht/Ablauf: erstes Kästchen „Warenkorb abgeschlossen“ (nur zurücknehmbar); Phase „Neue Bestellung“ in Kennzeichnung, Filter und Sortierung der Startseite (vor „In Freigabe“). Keine eigene Checkbox-Spalte auf der Startseite (dort ist der Schritt bei jeder Zeile erledigt).
   * Shop-Export sichtbar ab „Neue Bestellung“ statt im Warenkorb (Muster) bzw. ab „In Freigabe“.
   * Knopf „+ Neue Bestellung“ der Startseite heißt künftig „+ Bestellung erfassen“ (Verwechslung mit der Phase).
4. **Dokumentation:** ARCHITECTURE Kap. 4.1, 4.3, 4.6, 4.8, 6 (shop-export), 7.
5. **Tests:** Phase, Checkout-Route (Nummer/Muster/leer/doppelt), Reihenfolge, Zurücknehmen, Migration, Lieferschein/Übernahme, Browser-Durchlauf (Korb → abschließen → Formular geschrieben, Rückgängig); Testdaten in `dev-seed.mjs` um eine „Neue Bestellung“ ergänzen.

### Formulare nachholen (Issue #6, Branch `issue-6-formulare-nachholen`)
**Status:** abgenommen (05.12.2026). Entscheidungen des Nutzers: Mit interner Bestellnummer werden die Formularschritte immer erledigt; fehlen sie nach „Bestellt“, sind sie nachzuholen (orange mit Fragezeichen) statt übersprungen; „Abgeschlossen“ wartet nicht darauf; kein eigener Filter.
1. ✔ Zustand `pending` in `trackStates` (`config.js`), Kästchen, Ablauf („(nachholen)“), Toast „Formulare nachholen: …“ beim Abhaken von „Bestellt“ und im Shop-Export. Keine Server-/Schemaänderung.
2. ✔ Browser-Tests (Ablauf, Startseite, Shop-Export, Muster weiter übersprungen); Testdaten: Conrad ist vor dem Formular bestellt.

### Texte in Bestelldetails kopieren (Issue #4, Branch `issue-4-texte-kopieren`)
**Status:** abgenommen (05.12.2026). Ursache: Die Zellen der Positionstabelle waren Buttons (auch gesperrte, als `disabled`), deren Text sich nicht markieren lässt. Entscheidungen des Nutzers: Nicht bearbeitbare Zellen werden markierbarer Text; Art.-Nr. und Bezeichnung bekommen ein Kopiersymbol, auch im Warenkorb; es erscheint nach Verweilen wie ein Tooltip.
1. ✔ `order-items.js`: gesperrte Zellen als Text, Kopiersymbol mit Haken als Rückmeldung (ohne Zwischenablage: Text markiert, Hinweis). Gemeinsame Hilfen in `core/ui.js`: `copyToClipboard()` (auch im Shop-Export), `createHoverReveal()`/`x-reveal` (Verweil-Logik der Tooltips, auch für „Datum ändern“ im Ablauf).
2. ✔ Browser-Tests (markierbar, Kopieren ab „bestellt“ und im Warenkorb, Verzögerung, Rückfall ohne Zwischenablage).
3. ✔ Nachtrag nach Durchsicht: Hand-Cursor am Kopiersymbol; Smartphone ab „bestellt“ langes Drücken im Zeilenkopf kopiert Art.-Nr./Bezeichnung mit kurzer Meldung (Browser-Test mit Touch-Ereignissen, `touch()` in `tests/browser.mjs`).

### Löschen im Warenkorb sofort (Issue #8, Branch `issue-8-sofort-loeschen`)
**Status:** abgenommen (06.12.2026). Entscheidung des Nutzers: Variante C – der Server löscht Position bzw. Warenkorb sofort, „Rückgängig“ stellt über eine Hook-Route wieder her (statt A: vor dem Erfassen ausstehende Löschungen ausführen, B: Löschen abbrechen und Mengen addieren).
1. ✔ `pb_hooks/lib/cart.js`: Zusammenführen als `mergeIntoCart()` herausgelöst (Erfassen und Wiederherstellen), `restoreCartItems()` und Route `POST /api/lab/cart-items/restore`. Keine Schemaänderung.
2. ✔ Oberfläche: `cartSnapshot()`/`restoreCartItems()` in `core/api.js`; „Position löschen“ (`order-items.js`) und „Warenkorb löschen“ (`cart-view.js`) sofort, Toast mit „Rückgängig“ (wiederhergestellter Korb wird geöffnet). Ausblenden über `hiddenItems`/`visibleItems()` entfällt.
3. ✔ Tests: Unit (Szenario aus #8, Korb mit Ersteller, abweichende Menge, gelöschte Gruppe, alles oder nichts), Browser (sofort gelöscht, neu erfasst bleibt, „Rückgängig“ führt zusammen bzw. öffnet neuen Korb).

### Foto drehen (Issue #9, Branch `issue-9-foto-drehen`)
**Status:** abgenommen (07.12.2026). Entscheidungen des Nutzers: ein Knopf „↻“ (90° im Uhrzeigersinn), Drehen im Ecken-Schritt **und** je Seite in der Übersicht.
1. ✔ `vision.js`: `rotateCanvas90()` (exakte Matrix, verlustfrei) und `rotateCorners90()` (Eckpunkte und ihre Namen drehen mit).
2. ✔ `scanner-modal.js`: „Drehen“ im Ecken-Schritt (Foto, Ecken, automatische Ecken für die Meldung); ↻ je Seite in der Übersicht (Seitenbild, Beleg-JPEG und Vorschau neu, OCR der Seite verworfen); Vorschau `object-contain` statt `object-cover`.
3. ✔ Problem-Meldung: `rotation`/`pageRotation` je Seite, `REPORT_VERSION` 3.
4. ✔ Ecken-Schritt füllt die Fensterhöhe (Spaltenlayout statt fester Höhe `100dvh − 13rem`), keine Scrollleiste am PC.
5. ✔ Tests: Unit (`scanner-vision.test.mjs`: Eckpunkte drehen), Browser (Ecken-Schritt und Übersicht: hoch ↔ quer, viermal gedreht = vorher, Erkennung danach unverändert; vier Knöpfe auf Handy-Breite sichtbar).
6. Bewusst weggelassen, siehe Issue #10: Browser-Test „quer fotografiert, einmal gedreht, erkannt“. Dabei zeigte sich, dass die Erkennung schon bei 2–4 px Eckenversatz kippt, auch durch einen festen Versatz in `detectCorners`, der beim Drehen die Richtung wechselt.

### Erkennung robust gegen kleinen Eckenversatz (Issue #10, Branch `issue-10-eckenversatz`)
**Status:** umgesetzt und abgenommen (07.12.2026). Befund aus #9: Schon 1–4 px Verschiebung der Ecken kippten die Erkennung der synthetischen Testbelege. Untersucht mit einem Diagnoseskript (Ecken gezielt verschoben, nur lokal unter `samples/testbelege/regression/`), Gegenprobe mit den echten Belegen (`regress.mjs`).
1. ✔ **Mouser-Mengen:** Ursache war ein Streifen Untergrund am Seitenrand, den die Linienerkennung als senkrechte Tabellenlinie zählte; die von rechts gezählten Mengenspalten verschoben sich, keine Zeile wurde gelesen. `prepareForOcr` liefert keine Linien im Randstreifen mehr.
2. ✔ **Logo „reichelt“:** Die Seiten-OCR (PSM 6, ein Textblock) ließ das große Logo schon bei 1 px Verschiebung aus. PSM 3 für die ganze Seite las das Logo immer, verschlechterte aber die echten Mouser-Belege (interne Nummer, 7 statt 9 Mengen) → verworfen. Stattdessen `ocr.recognizeHeader()`: nur wenn kein Lieferant erkannt wird, Kopfbereich von Seite 1 nochmals mit PSM 3 (~0,3–0,6 s).
3. ✔ `detectCorners`: Pixelmitte (+0,5) beim Hochrechnen; Ecken nach dem Drehen jetzt gleich wie ohne Drehen.
4. ✔ Ergebnis: Synthetische Reichelt- und Mouser-Belege bei Verschiebungen bis 3 px in jede Richtung vollständig erkannt (vorher nur ohne Versatz). Echte Belege: unverändert (TME, Würth, Reichelt, Mouser), Mouser-Nachbauten leicht besser.
5. ✔ Tests: Browser – Direktkauf quer fotografiert und Mouser hochkant fotografiert, je einmal im Scanner gedreht, werden erkannt (aus #9 nachgeholt). Testbelege in `tests/scanner-fixtures.mjs` ausgelagert.

### Folgende Branches (Reihenfolge vorläufig)
1. Danach Scanner (mehrere gesammelte Lieferscheine nacheinander), Favoriten (Preise entfernen), Gruppen – jeweils mit „Handeln statt fragen“.

## Phase 5: Word-Export (Branch `phase-5-word-export`)
1. Vorab: `.docx`-Vorlage der Hochschule beschaffen.
2. Hinweis: Beträge werden in der Oberfläche nicht mehr erfasst (ARCHITECTURE 4.1) – Summen-Platzhalter entfallen bzw. bleiben leer; vor Umsetzung mit dem Nutzer klären.
3. `modules/word-export/docx-generator.js` (PizZip + docxtemplater aus `vendor/`) im Slot `order-detail-actions`; Zusatzfelder in `orders.custom_fields`; erzeugtes Formular hakt „Formular geschrieben“ ab (ARCHITECTURE 4.3); Platzhalter u. a. `{supplier}`, `{total_net}`, `{total_gross}`, `{shipping_cost}`, Loop `{#items}…{/items}`.

## Phase 6: Prüfung der Bestellnummern (Branch `phase-6-part-number-check`)
1. Vorab: Formatregeln der Shop-Bestellnummern zusammentragen und mit dem Nutzer abstimmen (z. B. Mouser `NNN-…`); klären, ob Online-Abfragen bei den Shops gewünscht/zulässig sind.
2. `modules/part-number-check/` im Slot `order-detail-actions` (und als Prüfschritt im Moodle-Import nutzbar): auffällige Nummern markieren, Korrekturvorschläge interaktiv bestätigen.

## Hilfe (Branch `help-system`, vor dem Rollout an weitere Nutzer; geplant 11/2026)
Grundsatz: Hilfe dort, wo Fehlbedienung teuer ist oder Regeln nicht offensichtlich sind – geschrieben für tatsächlich beobachtete Probleme (Beta-Rückmeldungen, Scanner-Meldungen), nicht auf Vorrat. Ausführliche Texte erst, wenn die Abläufe stabil sind, damit sie nicht veralten.
1. **Stufe 1 – Hilfe im Kontext** (sobald die Beta-Rückmeldungen zeigen, wo Nutzer hängen bleiben): „?“ neben der Überschrift öffnet einen kurzen Hilfetext als Bottom-Sheet (gleicher Stil wie der Bestätigungsdialog). Module bringen ihre Hilfetexte selbst mit (Plugin-Architektur), damit Text und Funktion zusammen geändert werden. Kandidaten:
   * Lieferschein-Scanner: Fotografieren, Ecken, Prüfmaske, „Problem melden“
   * Moodle-Import: Zuordnung, Vorschläge, „je Zeile wählen“
   * Shop-Export: welche Datei bzw. Liste wohin, wann „Bestellt“ setzen
   * Regeln: interne Bestellnummer bzw. „ohne interne Bestellnummer“, löschen (offener Korb) oder stornieren (ab „bestellt“), ein offener Korb je Lieferant, Status und automatischer Lieferstatus
2. **Stufe 2 – zentrale Hilfeseite** (nach Phase 5/6): Route `#/hilfe` mit dem Gesamtablauf von Warenkorb bis Abrechnung und den Status; die „?“ der Stufe 1 verlinken dorthin.
3. Offen bei Umsetzung: Ablage der Texte (im Modul als JS-Konstante oder als Markdown/HTML unter `pb_public/`), Pflege der Texte bei Änderungen (in der Definition of Done jeder Phase), Prüfung im E2E-Test (jedes „?“ öffnet einen Text).

## Phase 7: Zugriff für Claude Code per MCP (Branch `phase-7-mcp`)
1. Datengrundlage: Es werden nur Bestelldaten und Daten der Labor-Nutzer übermittelt. Labor-Nutzer (Name, E-Mail) sind öffentlich (Homepage der TH); Daten von Studierenden werden im System gar nicht gespeichert (Gruppen ohne Kontaktfeld). Belege und Anhänge werden nur als Dateiname genannt, nicht inhaltlich übertragen.
2. Dienst-Nutzer „KI-Assistent“ in `users`; langlebiges Token wird vom Admin ausgestellt (Impersonate) und ist durch Zurücksetzen des `tokenKey` sofort widerrufbar. Es gelten dieselben API-Rules; Ersteller/Bucher ist sichtbar „KI-Assistent“.
3. MCP-Server als Route `/mcp` in `pb_hooks` (Streamable HTTP, JSON-RPC: `initialize`, `tools/list`, `tools/call`), Authentifizierung per `Authorization`-Header.
4. Werkzeuge – lesend: Bestellungen suchen/anzeigen, Rückstände je Gruppe/Veranstaltung, Kosten einer Bestellung, Gruppen auflisten; schreibend: Position in den Sammelkorb legen (über die vorhandene Transaktionslogik), Notiz setzen. **Nicht** enthalten: Lieferungen buchen, Status ändern, Löschen (Schutz vor manipulierten Eingaben, z. B. aus Moodle-Daten).
5. Einrichtung in Claude Code dokumentieren (`claude mcp add --transport http …` mit Header) in `docs/DEPLOYMENT.md`.
6. Tests: Protokoll-Handshake, Werkzeugliste, Rechte (ohne/mit ungültigem Token), Schreibwerkzeuge nur im erlaubten Umfang, keine Dateiinhalte in Antworten.

## Phase 8: Lager (Branch `phase-8-stock`, Entscheidungen 11/2026, Umsetzung nach den übrigen Phasen)
1. **Was ins Lager kommt:** der Anteil einer Position ohne Gruppe – also „ohne Gruppe“ zugeordnete Mengen und was über den Bedarf der Gruppen hinaus bestellt wurde (bestellt > Σ Gruppenanteile).
2. **Wann:** bei **jeder Lieferbuchung**. Bei Teillieferungen gilt **Gruppen zuerst**: die gelieferte Menge deckt zunächst den Bedarf der Gruppen, erst was darüber hinausgeht, kommt ins Lager. Korrekturbuchungen (negativ) nehmen zuerst aus dem Lager zurück.
3. **Datenmodell:** Lagerartikel und Lagerbewegungen als Journal (Zugang aus Lieferung, Entnahme für Gruppe, Korrektur) mit Herkunft und Nutzer; Bestand = Summe der Bewegungen – nachvollziehbar wie bei den Lieferungen.
4. **Funktionen:** Bestandsübersicht mit Suche (Bestand, Herkunft, Verlauf); **Entnahme für eine Gruppe**, erscheint im Projekt-Status der Gruppe. Lagerort, Mindestbestand und Hinweis beim Erfassen vorerst nicht.
5. Offen bei Umsetzung: Zuordnung gleicher Artikel verschiedener Lieferanten (Bestellnummer je Shop), Umgang mit bestehendem Bestand bei Einführung.
