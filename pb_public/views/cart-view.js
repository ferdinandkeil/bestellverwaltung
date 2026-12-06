// Warenkorb-Seite (ARCHITECTURE.md Kap. 7, `#/carts/{id}`): Positionen eines offenen Warenkorbs bearbeiten, Warenkorb
// löschen und „Bestellung abschließen“ (weiter zur Abschluss-Seite). Ersetzt die Bestellansicht für offene Körbe;
// ist der Korb abgeschlossen, geht es zur Bestellansicht.
import { supplierLabel, statusMeta } from '../core/config.js';
import { getOrder, listOrderItems, deleteOrder, cartSnapshot, restoreCartItems, subscribe, errorMessage } from '../core/api.js';
import { getPlugins } from '../core/plugin-registry.js';
import { fmt, toast } from '../core/ui.js';
import { orderItemsSection, orderItemsMixin } from './order-items.js';

const template = /* html */ `
<div x-data="cartView">
  <a href="#/" class="mb-3 inline-block text-sm text-blue-700 hover:underline">← Alle Bestellungen</a>

  <p x-show="error" x-text="error" class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"></p>
  <p x-show="!order && !error" class="py-8 text-center text-sm text-slate-500">Lade …</p>

  <template x-if="order">
    <div class="space-y-4" data-cart-view>
      <section class="card p-4" data-order-head>
        <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div class="mr-auto min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-xl font-semibold" x-text="supplierLabel(order)"></h1>
              <span class="badge text-sm" data-status-badge :class="statusMeta(order.status).badge" x-text="statusMeta(order.status).label"></span>
            </div>
            <p class="mt-1.5 text-xs text-slate-500">
              Angelegt <span x-text="fmt.dateTime(order.created)"></span>
              <span x-show="order.expand?.created_by" x-text="'von ' + (order.expand?.created_by?.name || order.expand?.created_by?.email)"></span>
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <template x-for="p in plugins()" :key="p.id">
              <button type="button" class="btn btn-secondary btn-sm" @click="runPlugin(p)" x-text="p.label"></button>
            </template>
            <button type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="removeOrder()">Warenkorb löschen</button>
          </div>
        </div>
      </section>

      ${orderItemsSection}

      <div class="flex justify-end">
        <a :href="'#/carts/' + order.id + '/abschliessen'" class="btn btn-primary" data-checkout
           :class="!items.length && 'pointer-events-none opacity-50'" :aria-disabled="!items.length">Bestellung abschließen</a>
      </div>
    </div>
  </template>
</div>`;

function component() {
  return {
    ...orderItemsMixin(),
    supplierLabel, statusMeta, fmt,
    order: null,
    items: [],
    deliveries: [],
    error: '',
    busy: false,
    unsubscribe: null,

    get orderId() {
      return this.$store.route.params.id;
    },

    async init() {
      await this.reload();
      try {
        this.unsubscribe = await subscribe(['orders', 'order_items'], () => this.reload());
      } catch (err) {
        console.warn('Realtime nicht verfügbar', err);
      }
    },

    destroy() {
      this.unsubscribe?.();
    },

    async reload() {
      try {
        const [order, items] = await Promise.all([getOrder(this.orderId), listOrderItems(this.orderId)]);
        // Abgeschlossen (auch von anderen): weiter in der Bestellansicht
        if (order.status !== 'angefragt') { location.replace('#/orders/' + order.id); return; }
        this.order = order;
        this.items = items;
        this.error = '';
      } catch (err) {
        this.error = err?.status === 404 ? 'Warenkorb nicht gefunden.' : errorMessage(err);
        this.order = null;
      }
    },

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

    /** Warenkorb sofort löschen und zur Startseite (Issue #8); „Rückgängig“ stellt ihn wieder her und öffnet ihn. */
    async removeOrder() {
      const snapshot = cartSnapshot(this.order, this.items);
      const name = supplierLabel(this.order);
      const id = this.order.id;
      location.hash = '#/';
      try {
        await deleteOrder(id);
      } catch (err) {
        toast.error(errorMessage(err));
        location.hash = '#/carts/' + id;
        return;
      }
      // Ein leerer Korb hat nichts zum Wiederherstellen
      toast.done(`Warenkorb ${name} gelöscht.`, snapshot.items.length ? [{
        label: 'Rückgängig',
        icon: 'undo',
        run: async () => {
          try {
            const { order } = await restoreCartItems(snapshot);
            location.hash = '#/carts/' + order.id;
          } catch (err) {
            toast.error(errorMessage(err));
          }
        },
      }] : []);
    },
  };
}

export default { dataName: 'cartView', template, component };
