// Bestell-Detail (ARCHITECTURE.md Kap. 7): Kopf, Ablauf, Positionen (Lieferungen und Storno in der Tabelle),
// Anhänge (inkl. Lieferschein-Belege), Plugin-Slot. Beträge werden nicht angezeigt (Kap. 4.1).
// Ab „Neue Bestellung“; ein offener Warenkorb hat seine eigene Seite (cart-view.js).
import { supplierLabel, statusMeta, stepMeta, INTERNAL_ORDER_NO_RE } from '../core/config.js';
import {
  getOrder, listOrderItems, listDeliveries, listOrderSteps, updateOrder, uploadAttachments, removeAttachment, fileUrl,
  subscribe, errorMessage,
} from '../core/api.js';
import { getPlugins } from '../core/plugin-registry.js';
import { fmt, toast, deferredAction } from '../core/ui.js';
import { orderItemsSection, orderItemsMixin } from './order-items.js';
import { orderStepsSection } from './order-steps.js';
import { pdfPreview } from '../core/pdf-preview.js';

/**
 * Feld im Kopf: als Text, ein Klick macht es editierbar; Enter bzw. Verlassen speichert, Escape bricht ab.
 * Bei Notizen (mehrzeilig) speichert nur das Verlassen.
 */
function headField(key, label, { id, mono = false, maxlength = 100, placeholder = '', multiline = false, attrs = '' } = {}) {
  const input = multiline
    ? `<textarea id="${id}" class="input" rows="3" maxlength="${maxlength}" x-model="orderForm.${key}" placeholder="${placeholder}"
         x-init="$nextTick(() => $el.focus())" @keydown.escape.prevent.stop="cancelField()" @blur="finishField('${key}')"></textarea>`
    : `<input id="${id}" class="input py-1 ${mono ? 'font-mono' : ''}" maxlength="${maxlength}" x-model="orderForm.${key}" placeholder="${placeholder}" ${attrs}
         x-init="$nextTick(() => { $el.focus(); $el.select(); })" @keydown.enter.prevent="finishField('${key}')"
         @keydown.escape.prevent.stop="cancelField()" @blur="finishField('${key}')">`;
  return /* html */ `
<div class="min-w-0" data-field="${key}">
  <label class="label" for="${id}">${label}</label>
  <template x-if="editField !== '${key}'">
    <button type="button" class="-mx-1 block max-w-full rounded px-1 py-0.5 text-left ${mono ? 'font-mono' : ''}"
            :class="isClosed() ? 'cursor-default' : 'cursor-text hover:bg-slate-100'" :disabled="isClosed()"
            @click="startField('${key}')" data-field-value>
      <span x-show="order.${key}" class="break-words whitespace-pre-wrap" x-text="order.${key}"></span>
      <span x-show="!order.${key}" class="text-slate-400">–</span>
    </button>
  </template>
  <template x-if="editField === '${key}'">${input}</template>
</div>`;
}

const template = /* html */ `
<div x-data="orderDetailView" @order-steps-changed.window="$event.detail.orderId === orderId && reload()">
  <a href="#/" class="mb-3 inline-block text-sm text-blue-700 hover:underline">← Alle Bestellungen</a>

  <p x-show="error" x-text="error" class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"></p>
  <p x-show="!order && !error" class="py-8 text-center text-sm text-slate-500">Lade …</p>

  <template x-if="order">
    <div class="space-y-4" x-data="orderSteps">
      <!-- Kopf: Lieferant, Phase und Nummern kompakt; Felder als Text, ein Klick macht sie editierbar -->
      <section class="card p-4" data-order-head>
        <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div class="mr-auto min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-xl font-semibold" x-text="supplierLabel(order)"></h1>
              <span class="badge text-sm" data-status-badge :class="statusMeta(order.status).badge" x-text="statusMeta(order.status).label"></span>
              <span x-show="order.origin === 'lieferschein'" class="badge border-violet-200 bg-violet-50 text-violet-800">aus Lieferschein angelegt</span>
              <span x-show="order.origin === 'manuell'" class="badge border-violet-200 bg-violet-50 text-violet-800" data-origin-manual>von Hand angelegt</span>
            </div>
            <p class="mt-1.5 text-xs text-slate-500">
              Angelegt <span x-text="fmt.dateTime(order.created)"></span>
              <span x-show="order.expand?.created_by" x-text="'von ' + (order.expand?.created_by?.name || order.expand?.created_by?.email)"></span>
            </p>
          </div>
          <!-- Aktionen: Module (Verwaltungsschritte werden im Ablauf abgehakt) -->
          <div class="flex flex-wrap gap-2">
            <template x-for="p in plugins()" :key="p.id">
              <button type="button" class="btn btn-secondary btn-sm" @click="runPlugin(p)" x-text="p.label"></button>
            </template>
          </div>
        </div>

        <div class="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-[minmax(9rem,auto)_minmax(9rem,auto)_minmax(9rem,auto)_1fr]">
          <div>
            ${headField('internal_order_no', 'Interne Bestellnummer', { id: 'internal-order-no', mono: true, maxlength: 11, placeholder: 'z. B. 2026IW01047', attrs: 'autocapitalize="characters" spellcheck="false"' })}
            <p class="hint" x-show="order.without_internal_order_no">Ohne interne Bestellnummer (z. B. Muster).</p>
          </div>
          ${headField('supplier_order_no', 'Auftragsnummer des Shops', { id: 'supplier-order-no', placeholder: 'aus der Bestellbestätigung' })}
          ${headField('subject', 'Was', { id: 'order-subject', placeholder: 'z. B. Kleinteile, Messgerät' })}
          ${headField('notes', 'Notizen', { id: 'order-notes', maxlength: 2000, multiline: true })}
        </div>
      </section>

      ${orderStepsSection}

      ${orderItemsSection}

      <!-- Anhänge: eigene Dateien der Bestellung und die Lieferschein-Belege der Lieferbuchungen (gespeichert an der
           Buchung, hier nur angezeigt, nicht löschbar). Eine eigene Lieferhistorie gibt es nicht (Tooltip an „Geliefert“). -->
      <section class="card p-4" data-attachments>
        <div class="flex items-center gap-2">
          <!-- Standardmäßig eingeklappt; Vorschauen (auch PDF, erste Seite) werden erst beim Aufklappen geladen -->
          <button type="button" class="flex flex-1 cursor-pointer items-center gap-1 self-stretch text-left" @click="toggleAttachments()"
                  :aria-expanded="attachmentsOpen" data-attachments-toggle>
            <h2 class="text-lg font-semibold">Anhänge <span class="text-sm font-normal text-slate-500" x-text="'(' + attachmentEntries().length + ')'"></span></h2>
            <svg viewBox="0 0 20 20" fill="currentColor" class="size-5 shrink-0 text-slate-400 transition-transform" :class="attachmentsOpen && 'rotate-180'" aria-hidden="true"><path fill-rule="evenodd" d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" clip-rule="evenodd"/></svg>
          </button>
          <label class="btn btn-secondary btn-sm cursor-pointer" x-show="!isClosed()">
            Datei hinzufügen
            <input type="file" class="hidden" multiple accept="image/jpeg,image/png,image/webp,application/pdf" @change="upload($event)">
          </label>
        </div>
        <ul class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6" x-show="attachmentsOpen && attachmentEntries().length">
          <template x-for="a in attachmentEntries()" :key="a.key">
            <li class="relative overflow-hidden rounded-lg border border-slate-200" :data-attachment="a.kind">
              <a :href="a.url" target="_blank" rel="noopener" class="block">
                <template x-if="!a.pdf">
                  <img :src="a.thumb" :alt="a.label" class="aspect-square w-full object-cover" loading="lazy">
                </template>
                <template x-if="a.pdf && pdfThumbs[a.key]">
                  <img :src="pdfThumbs[a.key]" :alt="a.label" class="aspect-square w-full bg-white object-cover object-top" data-pdf-thumb>
                </template>
                <template x-if="a.pdf && !pdfThumbs[a.key]">
                  <div class="flex aspect-square items-center justify-center bg-slate-50 text-sm font-semibold text-slate-500">PDF</div>
                </template>
                <div class="truncate px-2 py-1 text-xs" x-text="a.label" x-tip="a.title"></div>
              </a>
              <button type="button" class="absolute right-1 top-1 rounded bg-white/90 px-1.5 text-xs text-red-700 shadow" x-show="a.file && !isClosed()"
                      @click="removeFile(a.file)" aria-label="Anhang löschen" data-attachment-delete>✕</button>
            </li>
          </template>
        </ul>
        <p x-show="attachmentsOpen && !attachmentEntries().length" class="mt-3 text-sm text-slate-500">Noch keine Anhänge.</p>
      </section>
    </div>
  </template>
</div>`;

function component() {
  return {
    ...orderItemsMixin(),
    supplierLabel, statusMeta, stepMeta, fileUrl, fmt,
    order: null,
    items: [],
    deliveries: [],
    steps: {},
    error: '',
    busy: false,
    orderForm: {},
    /** Feld im Kopf, das gerade bearbeitet wird. */
    editField: null,
    hiddenFiles: {},
    attachmentsOpen: false,
    /** Vorschaubilder der PDFs (Object-URLs) je Eintrag; fehlt eins, bleibt die Kachel „PDF“. */
    pdfThumbs: {},
    unsubscribe: null,

    get orderId() {
      return this.$store.route.params.id;
    },

    async init() {
      await this.reload();
      try {
        this.unsubscribe = await subscribe(['orders', 'order_items', 'deliveries', 'order_steps'], () => this.reload());
      } catch (err) {
        console.warn('Realtime nicht verfügbar', err);
      }
    },

    destroy() {
      this.unsubscribe?.();
    },

    async reload() {
      try {
        const [order, items, deliveries, steps] = await Promise.all([
          getOrder(this.orderId), listOrderItems(this.orderId), listDeliveries(this.orderId), listOrderSteps(this.orderId),
        ]);
        // Offener Warenkorb: eigene Seite (z. B. nach „Warenkorb abgeschlossen“ zurückgenommen)
        if (order.status === 'angefragt') { location.replace('#/carts/' + order.id); return; }
        this.order = order;
        this.items = items;
        this.deliveries = deliveries;
        if (this.attachmentsOpen) this.$nextTick(() => this.loadPdfThumbs());
        this.steps = steps;
        this.orderForm = {
          internal_order_no: order.internal_order_no || '',
          subject: order.subject || '',
          supplier_order_no: order.supplier_order_no || '',
          notes: order.notes || '',
        };
        this.error = '';
      } catch (err) {
        this.error = err?.status === 404 ? 'Bestellung nicht gefunden.' : errorMessage(err);
        this.order = null;
      }
    },

    // ---- Plugins -----------------------------------------------------------
    plugins() {
      void this.$store.plugins.version;
      return getPlugins('order-detail-actions', this.order, this.items);
    },
    runPlugin(p) {
      try {
        p.onClick(this.order, this.items);
      } catch (err) {
        toast.error(errorMessage(err));
      }
    },

    // ---- Bestellung --------------------------------------------------------
    startField(key) {
      if (this.isClosed()) return;
      this.orderForm[key] = this.order[key] || '';
      this.editField = key;
    },
    cancelField() {
      if (this.editField) this.orderForm[this.editField] = this.order[this.editField] || '';
      this.editField = null;
    },
    /** Enter bzw. Verlassen: speichern, wenn sich etwas geändert hat (Enter und anschließendes blur nur einmal). */
    async finishField(key) {
      if (this.editField !== key) return;
      this.editField = null;
      const value = String(this.orderForm[key] ?? '').trim();
      if (value === (this.order[key] || '')) return;
      if (!(await this.saveOrder(key))) this.orderForm[key] = this.order[key] || '';
    },

    async saveOrder(field) {
      let value = this.orderForm[field];
      if (field === 'internal_order_no') {
        value = value.trim().toUpperCase();
        this.orderForm.internal_order_no = value;
        if (value && !INTERNAL_ORDER_NO_RE.test(value)) {
          toast.error('Die interne Bestellnummer hat das Format JJJJIW##### (z. B. 2026IW01047).');
          return false;
        }
      }
      if (typeof value === 'string') value = value.trim();
      try {
        this.order = { ...this.order, ...(await updateOrder(this.order.id, { [field]: value })) };
        toast.success('Gespeichert.');
        return true;
      } catch (err) {
        toast.error(errorMessage(err));
        return false;
      }
    },

    // ---- Anhänge -----------------------------------------------------------
    async upload(event) {
      const files = [...event.target.files];
      event.target.value = '';
      if (!files.length) return;
      try {
        await uploadAttachments(this.order.id, files);
        this.attachmentsOpen = true; // das Neue soll sichtbar sein
        await this.reload();
        toast.success(files.length === 1 ? 'Anhang hochgeladen.' : `${files.length} Anhänge hochgeladen.`);
      } catch (err) {
        toast.error(errorMessage(err));
      }
    },

    visibleAttachments() { return (this.order?.attachments || []).filter((f) => !this.hiddenFiles[f]); },

    toggleAttachments() {
      this.attachmentsOpen = !this.attachmentsOpen;
      if (this.attachmentsOpen) this.loadPdfThumbs();
    },

    /** PDF-Vorschauen der sichtbaren Anhänge nachladen (nur wenn aufgeklappt). */
    loadPdfThumbs() {
      for (const a of this.attachmentEntries()) {
        if (!a.pdf || this.pdfThumbs[a.key]) continue;
        pdfPreview(a.url).then((src) => { this.pdfThumbs = { ...this.pdfThumbs, [a.key]: src }; })
          .catch((err) => console.warn('PDF-Vorschau nicht möglich', a.label, err));
      }
    },

    /** Lieferschein-Belege (an den Buchungen) und eigene Anhänge der Bestellung in einer Liste. */
    attachmentEntries() {
      const isPdf = (f) => f.toLowerCase().endsWith('.pdf');
      const receipts = this.deliveries.filter((d) => d.receipt).map((d) => ({
        key: 'r-' + d.id, kind: 'receipt', file: null, pdf: isPdf(d.receipt),
        url: fileUrl(d, d.receipt), thumb: fileUrl(d, d.receipt, '200x200'),
        label: 'Lieferschein ' + fmt.date(d.created), title: d.note || '',
      }));
      const own = this.visibleAttachments().map((f) => ({
        key: 'a-' + f, kind: 'file', file: f, pdf: isPdf(f),
        url: fileUrl(this.order, f), thumb: fileUrl(this.order, f, '200x200'), label: f, title: '',
      }));
      return [...receipts, ...own];
    },

    /** Anhang sofort ausblenden, nach Ablauf des Toasts löschen; „Rückgängig“ blendet wieder ein. */
    async removeFile(name) {
      this.hiddenFiles = { ...this.hiddenFiles, [name]: true };
      const show = () => { const { [name]: _, ...rest } = this.hiddenFiles; this.hiddenFiles = rest; };
      const orderId = this.order.id;
      try {
        if (await deferredAction({ message: `Anhang „${name}“ gelöscht.`, run: () => removeAttachment(orderId, name), undo: show })) {
          if (this.order?.id === orderId) await this.reload();
          show();
        }
      } catch (err) {
        toast.error(errorMessage(err));
      }
    },
  };
}

export default { dataName: 'orderDetailView', template, component };
