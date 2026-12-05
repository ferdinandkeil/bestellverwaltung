// Abschluss-Seite (ARCHITECTURE.md Kap. 4.3 und 7, `#/carts/{id}/abschliessen`): Warenkorb zur „Neuen Bestellung“
// machen. Positionen zur Kontrolle (nur lesbar), interne Bestellnummer oder „Muster“ (ohne interne Bestellnummer),
// „Was“ und Notizen – alles optional. Danach Bestellansicht mit Toast „Rückgängig“ (öffnet den Korb wieder).
import { supplierLabel, statusMeta, INTERNAL_ORDER_NO_RE, defaultWithoutInternalOrderNo } from '../core/config.js';
import { getOrder, listOrderItems, checkoutOrder, setOrderStep, errorMessage } from '../core/api.js';
import { toast } from '../core/ui.js';

const template = /* html */ `
<div x-data="checkoutView">
  <a :href="'#/carts/' + orderId" class="mb-3 inline-block text-sm text-blue-700 hover:underline">← Zurück zum Warenkorb</a>

  <p x-show="error" x-text="error" class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"></p>
  <p x-show="!order && !error" class="py-8 text-center text-sm text-slate-500">Lade …</p>

  <template x-if="order">
    <form class="space-y-4" @submit.prevent="submit()" novalidate data-checkout-form>
      <section class="card p-4">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-xl font-semibold">Bestellung abschließen</h1>
          <span class="text-slate-400">·</span>
          <span class="text-lg font-medium" x-text="supplierLabel(order)"></span>
        </div>
        <p class="mt-1 text-sm text-slate-600">Der Warenkorb wird zur neuen Bestellung; neue Positionen landen danach in einem neuen Warenkorb.</p>

        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label class="label" for="checkout-number">Interne Bestellnummer <span class="font-normal text-slate-500">(optional)</span></label>
            <input id="checkout-number" class="input font-mono" x-model="form.internal_order_no" maxlength="11" placeholder="z. B. 2026IW01047"
                   autocapitalize="characters" spellcheck="false" autocomplete="off" :disabled="form.without_internal_order_no">
            <p class="hint">Spätestens beim Formular eintragen.</p>
            <label class="mt-2 flex items-center gap-2 text-sm" data-checkout-without>
              <input type="checkbox" x-model="form.without_internal_order_no" @change="form.without_internal_order_no && (form.internal_order_no = '')">
              Muster (ohne interne Bestellnummer, kein Formular)
            </label>
          </div>
          <div>
            <label class="label" for="checkout-subject">Was <span class="font-normal text-slate-500">(optional)</span></label>
            <input id="checkout-subject" class="input" x-model="form.subject" maxlength="100" placeholder="z. B. Kleinteile, Messgerät">
          </div>
          <div class="sm:col-span-2">
            <label class="label" for="checkout-notes">Notizen <span class="font-normal text-slate-500">(optional)</span></label>
            <textarea id="checkout-notes" class="input" rows="3" maxlength="2000" x-model="form.notes"></textarea>
          </div>
        </div>
      </section>

      <section class="card overflow-x-auto" data-checkout-items>
        <table class="w-full text-sm">
          <thead class="text-xs text-slate-500">
            <tr>
              <th class="px-3 py-2 text-left font-semibold whitespace-nowrap">Art.-Nr.</th>
              <th class="w-full px-3 py-2 text-left font-semibold">Bezeichnung</th>
              <th class="hidden px-3 py-2 text-left font-semibold sm:table-cell">Gruppe</th>
              <th class="px-3 py-2 text-right font-semibold">Menge</th>
            </tr>
          </thead>
          <tbody>
            <template x-for="it in items" :key="it.id">
              <tr class="border-t border-slate-100" data-item :data-part="it.part_number">
                <td class="px-3 py-1.5 font-mono font-semibold whitespace-nowrap" x-text="it.part_number"></td>
                <td class="max-w-0 truncate px-3 py-1.5" :class="it.name ? 'text-slate-600' : 'italic text-slate-400'" x-text="it.name || 'ohne Bezeichnung'"></td>
                <td class="hidden px-3 py-1.5 whitespace-nowrap text-slate-700 sm:table-cell" x-text="it.group_allocation_note || '–'"></td>
                <td class="px-3 py-1.5 text-right tabular-nums" x-text="it.qty_ordered"></td>
              </tr>
            </template>
          </tbody>
        </table>
      </section>

      <div class="flex justify-end gap-2">
        <a :href="'#/carts/' + order.id" class="btn btn-secondary">Zurück</a>
        <button type="submit" class="btn btn-primary" :disabled="busy || !items.length" data-checkout-submit>Bestellung abschließen</button>
      </div>
    </form>
  </template>
</div>`;

function component() {
  return {
    supplierLabel, statusMeta,
    order: null,
    items: [],
    error: '',
    busy: false,
    form: { internal_order_no: '', without_internal_order_no: false, subject: '', notes: '' },

    get orderId() {
      return this.$store.route.params.id;
    },

    async init() {
      try {
        const [order, items] = await Promise.all([getOrder(this.orderId), listOrderItems(this.orderId)]);
        if (order.status !== 'angefragt') { location.replace('#/orders/' + order.id); return; }
        this.order = order;
        this.items = items;
        this.form = {
          internal_order_no: order.internal_order_no || '',
          // Muster vorausgewählt, wenn der Lieferant meist ohne Formular bestellt wird (Würth) und keine Nummer da ist
          without_internal_order_no: !order.internal_order_no && defaultWithoutInternalOrderNo(order),
          subject: order.subject || '',
          notes: order.notes || '',
        };
        this.$nextTick(() => document.getElementById(this.form.without_internal_order_no ? 'checkout-subject' : 'checkout-number')?.focus());
      } catch (err) {
        this.error = err?.status === 404 ? 'Warenkorb nicht gefunden.' : errorMessage(err);
      }
    },

    async submit() {
      const number = this.form.internal_order_no.trim().toUpperCase();
      if (number && !INTERNAL_ORDER_NO_RE.test(number)) {
        toast.error('Die interne Bestellnummer hat das Format JJJJIW##### (z. B. 2026IW01047).');
        document.getElementById('checkout-number')?.focus();
        return;
      }
      const data = { subject: this.form.subject, notes: this.form.notes };
      if (this.form.without_internal_order_no) data.without_internal_order_no = true;
      else if (number) data.internal_order_no = number;
      this.busy = true;
      try {
        const order = await checkoutOrder(this.order.id, data);
        const id = order.id;
        location.hash = '#/orders/' + id;
        toast.done(`Bestellung ${supplierLabel(order)} abgeschlossen.`, [{
          label: 'Rückgängig',
          icon: 'undo',
          run: async () => {
            try {
              await setOrderStep(id, 'cart_closed', { done: false });
            } catch (err) {
              toast.error(errorMessage(err));
            }
            // Die Bestellansicht wechselt bei offenem Korb von selbst zur Warenkorb-Seite (Realtime/Neuladen).
            window.dispatchEvent(new CustomEvent('order-steps-changed', { detail: { orderId: id } }));
          },
        }]);
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        this.busy = false;
      }
    },
  };
}

export default { dataName: 'checkoutView', template, component };
