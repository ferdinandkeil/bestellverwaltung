// Positionen einer Bestellung (ARCHITECTURE.md Kap. 7): Tabelle am PC, aufklappbare Liste auf Smartphone/Tablet,
// Bearbeiten je Zelle, Löschen und „+ Position“ im offenen Warenkorb, „+ Position nachtragen“, Storno und Lieferung.
// Gemeinsam genutzt von der Bestellansicht und der Warenkorb-Seite:
//   Template `orderItemsSection` einbinden, Komponente um `...orderItemsMixin()` erweitern.
//   Die Komponente stellt `order`, `items`, `deliveries`, `busy` und `reload()` bereit.
import { groupsByCourse, DELIVERY_STATUSES } from '../core/config.js';
import {
  updateItem, deleteItem, cartSnapshot, restoreCartItems, bookDelivery, cancelDelivery, backlogOf, errorMessage, addLateItem, listGroups,
} from '../core/api.js';
import { fmt, toast, copyToClipboard } from '../core/ui.js';
import { itemFormFields } from './item-form.js';

/** Phasen, in denen Positionen bearbeitet werden (vor „bestellt“); danach nur noch Storno. */
const CART_STATUSES = ['angefragt', 'neu', 'freigabe'];
/** Langes Drücken (Smartphone): so lange halten, bis das Feld zum Kopieren hervorgehoben wird. */
const LONG_PRESS_MS = 500;

const TRASH = '<svg viewBox="0 0 20 20" fill="currentColor" class="size-4" aria-hidden="true"><path fill-rule="evenodd" d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.44c-.8.08-1.58.18-2.36.3a.75.75 0 1 0 .22 1.49l.15-.03.8 10.1A2.75 2.75 0 0 0 7.55 18.6h4.9a2.75 2.75 0 0 0 2.74-2.54l.8-10.1.15.03a.75.75 0 1 0 .22-1.49c-.78-.12-1.57-.22-2.36-.3v-.44A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.67.03 2.5.08v-.33c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.33C8.33 4.03 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z" clip-rule="evenodd"/></svg>';
const CHEVRON = '<svg viewBox="0 0 20 20" fill="currentColor" class="size-5 shrink-0 text-slate-400 transition-transform" :class="openRow === it.id && \'rotate-180\'" aria-hidden="true"><path fill-rule="evenodd" d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" clip-rule="evenodd"/></svg>';

/**
 * Eine Zelle einer Position bearbeiten: als Text, ein Klick macht nur diese Zelle editierbar; Enter bzw. Verlassen
 * speichert (Toast mit „Rückgängig“), Escape bricht ab. Im Warenkorb Art.-Nr., Bezeichnung und Gesamtmenge,
 * ab „bestellt“ nur die stornierte Menge (Klick auf die bestellte Menge).
 */
/** Gemeinsamer Rahmen (sieht aus wie ein Eingabefeld) und das rahmenlose Feld darin. */
const FRAME_CLASS = 'input flex w-auto items-center gap-1.5 py-1 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/30';
const FRAMED_INPUT_CLASS = 'min-w-0 border-0 bg-transparent p-0 text-right text-sm text-slate-900 outline-none';

/**
 * Ganze Tabellenzelle klickbar: öffnet die Bearbeitung des Feldes (field = JS-Ausdruck), Hover über die Zelle.
 */
function cellClick(field) {
  return `@click="startCell(it, ${field})" :class="canEditCell(${field}, it) && !isEditing(it, ${field}) && 'cursor-text hover:bg-slate-50'"`;
}

const COPY_ICON = '<svg viewBox="0 0 20 20" fill="currentColor" class="size-4" aria-hidden="true"><path d="M7 3.5A1.5 1.5 0 0 1 8.5 2h3.88a1.5 1.5 0 0 1 1.06.44l3.12 3.12A1.5 1.5 0 0 1 17 6.62V12.5a1.5 1.5 0 0 1-1.5 1.5h-1v-3.38a2.5 2.5 0 0 0-.73-1.77l-3.12-3.12A2.5 2.5 0 0 0 8.88 5H7V3.5Z"/><path d="M4.5 6A1.5 1.5 0 0 0 3 7.5v9A1.5 1.5 0 0 0 4.5 18h7a1.5 1.5 0 0 0 1.5-1.5v-5.88a1.5 1.5 0 0 0-.44-1.06L9.44 6.44A1.5 1.5 0 0 0 8.38 6H4.5Z"/></svg>';
const COPIED_ICON = '<svg viewBox="0 0 20 20" fill="currentColor" class="size-4" aria-hidden="true"><path fill-rule="evenodd" d="M16.7 4.15a.75.75 0 0 1 .15 1.05l-8 10.5a.75.75 0 0 1-1.13.08l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.9 3.9 7.47-9.82a.75.75 0 0 1 1.05-.15Z" clip-rule="evenodd"/></svg>';

/**
 * Kopiersymbol (Issue #4): nach Verweilen über der Zelle (`x-reveal`, wie Tooltips) oder per Tastaturfokus sichtbar, kopiert den
 * vollständigen Text (expr = JS-Ausdruck) und zeigt kurz einen Haken.
 */
function copyButton(field, expr, label) {
  return /* html */ `
<button type="button" class="shrink-0 cursor-pointer rounded p-0.5 hover:bg-slate-100" x-show="${expr}" data-copy="${field}"
        :class="isCopied(it, '${field}') ? 'text-emerald-600' : 'text-slate-400 opacity-0 hover:text-slate-700 focus-visible:opacity-100 group-data-[revealed]/copy:opacity-100'"
        :aria-label="'${label} ' + it.part_number + ' kopieren'" x-tip="isCopied(it, '${field}') ? 'Kopiert' : '${label} kopieren'"
        @click.stop="copyCell(it, '${field}', ${expr}, $el)">
  <span x-show="!isCopied(it, '${field}')" class="inline-flex">${COPY_ICON}</span><span x-show="isCopied(it, '${field}')" class="inline-flex">${COPIED_ICON}</span>
</button>`;
}

/**
 * Anzeige einer Zelle: bearbeitbar als Button (Klick öffnet das Feld), sonst als markierbarer Text (Issue #4).
 * copy = { expr, label } blendet daneben das Kopiersymbol ein.
 */
function cellDisplay(field, display, align, copy) {
  const block = align === 'left' ? 'block' : '';
  const shown = /* html */ `
<template x-if="canEditCell('${field}', it)">
  <button type="button" class="max-w-full min-w-0 cursor-text text-${align} ${block}" data-cell="${field}" @click.stop="startCell(it, '${field}')">${display}</button>
</template>
<template x-if="!canEditCell('${field}', it)">
  <span class="max-w-full min-w-0 text-${align} ${block}" data-cell="${field}">${display}</span>
</template>`;
  if (!copy) return `<span class="contents">${shown}</span>`;
  return /* html */ `<span class="flex min-w-0 items-center gap-1">${shown}${copyButton(field, copy.expr, copy.label)}</span>`;
}

function cellEdit(field, display, { input = '', align = 'left', prefix = '', suffix = '', copy = null } = {}) {
  // Ein umschließendes Element: der Baustein steht auch als einziger Inhalt eines x-if-Templates.
  return /* html */ `
<span class="${align === 'left' ? 'block' : 'inline-flex justify-end'}" data-cell-wrap>
<template x-if="!isEditing(it, '${field}')">${cellDisplay(field, display, align, copy)}</template>
<template x-if="isEditing(it, '${field}')">
  <!-- Mit prefix umfasst ein gemeinsamer Rahmen Vorspann, Feld und ggf. suffix (z. B. „10 − [2]“, „30 + [5] ✓✓“). -->
  <label class="${prefix ? FRAME_CLASS : 'flex items-center gap-1'}" @click.stop>${prefix}
    <input class="${prefix ? FRAMED_INPUT_CLASS : 'input py-1 text-sm text-slate-900'} ${input}" x-model="cellValue" data-cell-input="${field}"
           x-init="$nextTick(() => { $el.focus(); $el.select(); })"
           @keydown.enter.prevent="saveCell(it)" @keydown.escape.prevent.stop="cancelCell()" @blur="saveCell(it)">${suffix}
  </label>
</template>
</span>`;
}

/** Bestellte Menge mit Storno („10 −2“); ab „bestellt“ öffnet ein Klick das Feld „storniert“. */
const ORDERED_CELL = cellEdit('qty_cancelled',
  `<span class="tabular-nums whitespace-nowrap"><span x-text="it.qty_ordered"></span><span x-show="it.qty_cancelled" class="ml-1 text-red-700" x-text="'−' + it.qty_cancelled"></span></span>`,
  {
    align: 'right',
    input: 'w-12" type="number" min="0" step="1" inputmode="numeric" aria-label="Stornierte Menge',
    // Links die ursprünglich bestellte Menge und ein rotes Minus, rechts das Feld für die stornierte Menge: „10 − [2]“
    prefix: '<span class="tabular-nums" x-text="it.qty_ordered"></span>'
      + '<svg viewBox="0 0 20 20" fill="currentColor" class="size-4 shrink-0 text-red-600" aria-hidden="true"><path fill-rule="evenodd" d="M4 10a.75.75 0 0 1 .75-.75h10.5a.75.75 0 0 1 0 1.5H4.75A.75.75 0 0 1 4 10Z" clip-rule="evenodd"/></svg>',
  });

const PLUS = '<svg viewBox="0 0 20 20" fill="currentColor" class="size-4 shrink-0 text-emerald-600" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg>';
/**
 * Haken „alles geliefert“, immer sichtbar: grau = noch offen (Klick bucht den ganzen Rest), grün = vollständig geliefert.
 * mousedown.prevent: im offenen Rahmen behält das Mengenfeld den Fokus, sonst schlösse blur den Rahmen vor dem Klick.
 */
const DELIVER_ALL = /* html */ `
<button type="button" class="shrink-0 rounded p-0.5" data-deliver-all x-show="canDeliver() || !backlogOf(it)"
        :class="backlogOf(it) ? 'cursor-pointer text-slate-400 hover:bg-emerald-50 hover:text-emerald-600' : 'cursor-default text-emerald-600'"
        :disabled="!backlogOf(it) || !canDeliver()" :aria-label="'Alles von ' + it.part_number + ' geliefert'"
        x-tip="backlogOf(it) ? 'Alles geliefert' : ''" @mousedown.prevent @click.stop="deliverAll(it)">
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="size-5" aria-hidden="true"><path d="M4.5 12.5l5 5 10-10.5"/></svg>
</button>`;

/** Geliefert: Klick in die Zelle öffnet „Gesamtstand + [Menge dieser Lieferung] ✓“; Enter bucht sofort (Toast mit „Rückgängig“). */
const DELIVERED_CELL = cellEdit('delivered',
  `<span class="tabular-nums whitespace-nowrap" x-text="it.qty_delivered" x-tip="deliveryTip(it)"></span>`,
  {
    align: 'right',
    input: 'w-12" type="number" min="1" step="1" inputmode="numeric" :max="backlogOf(it)" placeholder="0" aria-label="Gelieferte Menge',
    prefix: `<span class="tabular-nums" x-text="it.qty_delivered"></span>${PLUS}`,
    suffix: `<span class="ml-1.5 inline-flex">${DELIVER_ALL}</span>`,
  });
/** Zelle mit immer sichtbarem Haken rechts (im offenen Rahmen sitzt er darin). */
const DELIVERED_WITH_CHECK = /* html */ `
<span class="inline-flex items-center justify-end gap-3">${DELIVERED_CELL}<span x-show="!isEditing(it, 'delivered')" class="inline-flex">${DELIVER_ALL}</span></span>`;

/** Bezeichnung (wird kaum genutzt: schmal, gekürzt, voll im Tooltip) und Kennzeichen „nachgetragen“. */
const NAME_TEXT = /* html */ `
<span class="flex min-w-0 items-center gap-1.5">
  <span class="truncate" :class="it.name ? 'text-slate-600' : 'italic text-slate-400'" x-text="it.name || 'ohne Bezeichnung'" x-tip="it.name"></span>
  <span x-show="it.added_later_at" class="badge shrink-0 border-violet-200 bg-violet-50 text-violet-800" x-tip="lateLabel(it)">nachgetragen</span>
</span>`;

const PART_CELL = cellEdit('part_number', '<span x-text="it.part_number"></span>',
  { input: 'w-48 font-mono" maxlength="100" autocapitalize="characters" spellcheck="false" aria-label="Bestellnummer des Shops',
    copy: { expr: 'it.part_number', label: 'Art.-Nr.' } });
const NAME_CELL = cellEdit('name', NAME_TEXT, { input: 'w-full" maxlength="300" placeholder="Bezeichnung" aria-label="Bezeichnung',
  copy: { expr: 'it.name', label: 'Bezeichnung' } });
const QTY_CELL = cellEdit('qty_ordered', '<span class="tabular-nums" x-text="it.qty_ordered"></span>',
  { align: 'right', input: 'w-20 text-right" type="number" min="1" step="1" inputmode="numeric" aria-label="Gesamtmenge' });

export const orderItemsSection = /* html */ `
      <!-- Positionen: am PC eine Tabelle mit einer Zeile je Gruppe (gleiche Artikelnummer zusammengefasst),
           auf Smartphone/Tablet eine kompakte Liste zum Aufklappen -->
      <section data-items>
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <h2 class="mr-auto text-lg font-semibold">
            Positionen <span class="text-sm font-normal text-slate-500" x-text="'(' + items.length + ')'"></span>
          </h2>
          <template x-if="canAddLate()">
            <button type="button" class="btn btn-secondary" @click="openLateForm()" data-add-late>+ Position nachtragen</button>
          </template>
          <template x-if="isOpenCart()">
            <button type="button" class="btn btn-primary" @click="showItemForm = true">+ Position</button>
          </template>
        </div>

        <!-- PC -->
        <div class="card hidden overflow-x-auto lg:block" x-show="items.length">
          <table class="w-full text-sm" data-items-table>
            <thead class="text-xs text-slate-500">
              <tr>
                <th class="px-3 py-2 text-left font-semibold whitespace-nowrap">Art.-Nr.</th>
                <th class="w-full px-3 py-2 text-left font-semibold">Bezeichnung</th>
                <th class="px-3 py-2 text-left font-semibold">Gruppe</th>
                <th class="px-3 py-2 text-right font-semibold">Menge</th>
                <th class="px-3 py-2 text-right font-semibold" x-text="isCart() ? 'Gesamt' : 'Bestellt'"></th>
                <template x-if="!isCart()"><th class="px-3 py-2 text-right font-semibold">Geliefert</th></template>
                <template x-if="!isCart()"><th class="px-3 py-2 text-right font-semibold">Offen</th></template>
                <template x-if="isOpenCart()"><th class="w-px"><span class="sr-only">Aktionen</span></th></template>
              </tr>
            </thead>
            <template x-for="it in items" :key="it.id">
              <tbody class="border-t border-slate-200" data-item :data-part="it.part_number">
                <template x-for="(g, gi) in groupRows(it)" :key="gi">
                  <tr>
                    <template x-if="gi === 0">
                      <td x-reveal="copy" class="group/copy px-3 py-1.5 align-middle font-mono font-semibold whitespace-nowrap" :rowspan="groupRows(it).length" ${cellClick("'part_number'")}>
                        ${PART_CELL}
                      </td>
                    </template>
                    <template x-if="gi === 0">
                      <td x-reveal="copy" class="group/copy max-w-0 px-3 py-1.5 align-middle" :rowspan="groupRows(it).length" ${cellClick("'name'")}>
                        ${NAME_CELL}
                      </td>
                    </template>
                    <td class="px-3 py-1.5 align-middle whitespace-nowrap" :class="g.none ? 'italic text-slate-400' : 'text-slate-700'"
                        x-text="g.name || '–'" data-group></td>
                    <td class="px-3 py-1.5 text-right align-middle tabular-nums" x-text="g.qty"></td>
                    <template x-if="gi === 0">
                      <td class="px-3 py-1.5 text-right align-middle tabular-nums" :rowspan="groupRows(it).length"
                          ${cellClick("isCart() ? 'qty_ordered' : 'qty_cancelled'")} data-ordered-cell>
                        <template x-if="isCart()">
                          <div class="flex flex-col items-end">
                            ${QTY_CELL}
                            <p x-show="isEditing(it, 'qty_ordered') && allocationSum(it) && allocationSum(it) !== Number(cellValue)"
                               class="hint whitespace-nowrap" x-text="'Gruppen ergeben ' + allocationSum(it)"></p>
                          </div>
                        </template>
                        <template x-if="!isCart()">${ORDERED_CELL}</template>
                      </td>
                    </template>
                    <template x-if="gi === 0 && !isCart()">
                      <td class="px-3 py-1.5 text-right align-middle whitespace-nowrap" :rowspan="groupRows(it).length"
                          ${cellClick("'delivered'")} data-delivered>${DELIVERED_WITH_CHECK}</td>
                    </template>
                    <template x-if="gi === 0 && !isCart()">
                      <td class="px-3 py-1.5 text-right align-middle tabular-nums" :rowspan="groupRows(it).length" data-open>
                        <span :class="backlogOf(it) ? 'rounded bg-amber-100 px-1.5 font-semibold text-amber-900' : 'text-slate-400'"
                              x-text="backlogOf(it) || '–'"></span>
                      </td>
                    </template>
                    <template x-if="gi === 0 && isOpenCart()">
                      <td class="px-2 py-1 align-middle whitespace-nowrap" :rowspan="groupRows(it).length">
                        <button type="button" class="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                @click="removeItem(it)" :aria-label="'Position ' + it.part_number + ' löschen'" x-tip="'Position löschen'"
                                data-item-delete>${TRASH}</button>
                      </td>
                    </template>
                  </tr>
                </template>
              </tbody>
            </template>
          </table>
        </div>

        <!-- Smartphone/Tablet: kompakt, Antippen klappt auf -->
        <ul class="card divide-y divide-slate-100 lg:hidden" x-show="items.length" data-items-list>
          <template x-for="it in items" :key="it.id">
            <li data-item :data-part="it.part_number">
              <div class="flex items-center gap-3 px-3 py-2">
                <!-- Ab „bestellt“: langes Drücken auf Art.-Nr. bzw. Bezeichnung kopiert sie (Issue #4) -->
                <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" @click="toggleRow(it)" :aria-expanded="openRow === it.id"
                        :class="!isCart() && 'select-none [-webkit-touch-callout:none]'" @contextmenu="!isCart() && $event.preventDefault()"
                        @pointerup="pressEnd(it)" @pointercancel="pressCancel()" @touchend="pressSwallow($event)">
                  <span class="min-w-0 flex-1">
                    <span class="block truncate rounded font-mono text-sm font-semibold transition-colors" x-text="it.part_number" data-press-copy="part_number"
                          :class="isPressed(it, 'part_number') && 'bg-blue-100'" @pointerdown="pressStart(it, 'part_number', $event)"></span>
                    <span class="block truncate rounded text-xs transition-colors" :class="[it.name ? 'text-slate-500' : 'italic text-slate-400', isPressed(it, 'name') && 'bg-blue-100']"
                          x-text="it.name || 'ohne Bezeichnung'" data-press-copy="name" @pointerdown="pressStart(it, 'name', $event)"></span>
                  </span>
                  <span class="text-sm whitespace-nowrap tabular-nums" data-item-summary
                        x-text="isCart() ? it.qty_ordered + ' Stk.' : it.qty_delivered + ' / ' + (it.qty_ordered - (it.qty_cancelled || 0))"></span>
                  ${CHEVRON}
                </button>
              </div>
              <div x-show="openRow === it.id" class="space-y-3 bg-slate-50 px-3 py-3 text-sm" data-item-details>
                <ul class="space-y-0.5">
                  <template x-for="(g, gi) in groupRows(it)" :key="gi">
                    <li class="flex justify-between gap-2"><span :class="g.none && 'italic text-slate-400'" x-text="g.name || 'ohne Gruppe'"></span><span class="tabular-nums" x-text="g.qty"></span></li>
                  </template>
                </ul>
                <p x-show="it.added_later_at" class="text-xs text-violet-800" x-text="'nachgetragen ' + lateLabel(it)"></p>
                <template x-if="!isCart()">
                  <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span class="flex items-center gap-1">Bestellt ${ORDERED_CELL}</span>
                    <span>Offen <span class="font-semibold" x-text="backlogOf(it)"></span></span>
                    <span class="flex items-center gap-1">Geliefert ${DELIVERED_WITH_CHECK}</span>
                  </div>
                </template>
                <template x-if="isCart()">
                  <dl class="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1">
                    <dt class="text-slate-500">Art.-Nr.</dt><dd class="min-w-0 font-mono">${PART_CELL}</dd>
                    <dt class="text-slate-500">Bezeichnung</dt><dd class="min-w-0">${NAME_CELL}</dd>
                    <dt class="text-slate-500">Menge</dt><dd>${QTY_CELL}</dd>
                  </dl>
                </template>
                <template x-if="isOpenCart()">
                  <button type="button" class="btn btn-danger btn-sm" @click="removeItem(it)">Position löschen</button>
                </template>
              </div>
            </li>
          </template>
        </ul>
        <p x-show="!items.length" class="card p-6 text-center text-sm text-slate-500">Keine Positionen.</p>
      </section>

      <!-- Modal: Position hinzufügen -->
      <div x-show="showItemForm" x-transition.opacity class="modal-backdrop" @click.self="showItemForm = false"
           @keydown.escape.window="showItemForm = false">
        <div class="modal-panel" @item-form-cancel="showItemForm = false" @item-added="reload()">
          <h2 class="mb-4 text-lg font-semibold">Position hinzufügen</h2>
          <template x-if="showItemForm">
            <div x-data="itemForm({ supplier: order.supplier, supplierCustomName: order.supplier_custom_name, lockSupplier: true })">${itemFormFields}</div>
          </template>
        </div>
      </div>

      <!-- Modal: Position nachtragen -->
      <div x-show="late.open" x-transition.opacity class="modal-backdrop" @click.self="late.open = false"
           @keydown.escape.window="late.open = false">
        <form class="modal-panel space-y-3" @submit.prevent="submitLate()">
          <h2 class="text-lg font-semibold">Position nachtragen</h2>
          <p class="text-sm text-slate-600">Für eine Position, die beim Erfassen vergessen wurde. Sie wird als „nachgetragen“ gekennzeichnet<span x-show="order.status === 'freigabe'"> und fehlt im schon geschriebenen Formular</span>.</p>
          <div>
            <label class="label" for="late-part">Bestellnummer des Shops</label>
            <input id="late-part" class="input font-mono" x-model="late.part_number" required maxlength="100" autocapitalize="characters" spellcheck="false">
          </div>
          <div>
            <label class="label">Bezeichnung <span class="font-normal text-slate-500">(empfohlen)</span></label>
            <input class="input" x-model="late.name" maxlength="300">
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="label" for="late-qty">Bestellte Menge</label>
              <input id="late-qty" class="input" type="number" min="1" step="1" x-model.number="late.qty" required>
            </div>
            <div>
              <label class="label">Gruppe <span class="font-normal text-slate-500">(optional)</span></label>
              <select class="input" x-model="late.group">
                <option value="">– ohne Gruppe –</option>
                <template x-for="c in late.courses" :key="c.label">
                  <optgroup :label="c.label">
                    <template x-for="g in c.groups" :key="g.id"><option :value="g.id" x-text="g.name"></option></template>
                  </optgroup>
                </template>
              </select>
            </div>
          </div>
          <label class="flex items-center gap-2 text-sm" x-show="canDeliver()">
            <input type="checkbox" x-model="late.delivered"> Menge gleich als geliefert buchen
          </label>
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" class="btn btn-secondary" @click="late.open = false">Abbrechen</button>
            <button type="submit" class="btn btn-primary" :disabled="busy">Nachtragen</button>
          </div>
        </form>
      </div>`;

export function orderItemsMixin() {
  return {
    backlogOf,
    /** Zelle in Bearbeitung: { id, field } und ihr Eingabewert. */
    editCell: null,
    cellValue: '',
    showItemForm: false,
    openRow: null,
    /** Positionen, deren Löschen läuft (ausgeblendet bis „Rückgängig“ oder Ablauf). */
    late: { open: false, part_number: '', name: '', qty: 1, group: '', delivered: false, courses: [] },

    // ---- Zustände ----------------------------------------------------------
    /** Warenkorb bzw. Freigabe: Positionen bearbeitbar; danach nur Storno und Lieferungen. */
    /** Positionen wie im Warenkorb bearbeitbar (auch in Freigabe, Kap. 4.3). */
    isCart() { return CART_STATUSES.includes(this.order?.status); },
    /** Offener Warenkorb: nur hier neue Positionen erfassen und löschen; danach nur nachtragen (Kap. 4.5). */
    isOpenCart() { return this.order?.status === 'angefragt'; },
    canAddLate() { return this.order?.status === 'neu' || this.order?.status === 'freigabe' || this.canDeliver(); },
    canDeliver() { return DELIVERY_STATUSES.includes(this.order?.status); },
    canCancel() { return DELIVERY_STATUSES.includes(this.order?.status); },
    /** Abgeschlossen: alles nur lesbar (wieder öffnen über den Ablauf). */
    isClosed() { return this.order?.status === 'abgeschlossen'; },
    /** Eine Zeile je Gruppe; ohne Aufteilung eine Zeile, nicht aufgeteilter Rest als „ohne Gruppe“. */
    groupRows(it) {
      const rows = (it.group_allocations || []).filter((a) => a.qty > 0).map((a) => ({ name: a.groupName || '', qty: a.qty }));
      if (!rows.length) return [{ name: '', qty: it.qty_ordered }];
      const rest = it.qty_ordered - rows.reduce((sum, r) => sum + r.qty, 0);
      if (rest > 0) rows.push({ name: 'ohne Gruppe', qty: rest, none: true });
      return rows;
    },
    maxCancel(it) { return Math.max(0, it.qty_ordered - (it.qty_delivered || 0)); },
    toggleRow(it) {
      if (this.openRow === it.id) {
        this.openRow = null;
      } else {
        this.openRow = it.id;
      }
    },
    allocationSum(it) { return (it.group_allocations || []).reduce((s, a) => s + (a.qty || 0), 0); },

    // ---- Position nachtragen ----------------------------------------------
    lateLabel(it) {
      const who = it.expand?.added_later_by?.name || it.expand?.added_later_by?.email;
      return 'am ' + fmt.date(it.added_later_at) + (who ? ' von ' + who : '');
    },

    async openLateForm() {
      this.late = { open: true, part_number: '', name: '', qty: 1, group: '', delivered: false, courses: [] };
      try {
        this.late.courses = groupsByCourse(await listGroups({ onlyActive: true }));
      } catch (err) {
        toast.error(errorMessage(err));
      }
      this.$nextTick(() => document.getElementById('late-part')?.focus());
    },

    async submitLate() {
      const data = { part_number: this.late.part_number, name: this.late.name, qty: this.late.qty, group: this.late.group };
      this.busy = true;
      try {
        if (this.late.delivered && this.canDeliver()) {
          await bookDelivery(this.order.id, [], { newItems: [data], note: 'Nachgetragene Position' });
          toast.success('Position nachgetragen und als geliefert gebucht.');
        } else {
          await addLateItem(this.order.id, data);
          toast.success('Position nachgetragen.');
        }
        this.late.open = false;
        await this.reload();
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        this.busy = false;
      }
    },

    // ---- Art.-Nr./Bezeichnung kopieren (Issue #4): Symbol zeigt kurz einen Haken ----
    copied: null, // { id, field } der zuletzt kopierten Zelle
    isCopied(it, field) {
      return this.copied?.id === it.id && this.copied.field === field;
    },
    async copyCell(it, field, text, button) {
      const cell = button.parentElement.querySelector('[data-cell]');
      if (!(await copyToClipboard(text, cell))) {
        toast.error('Kopieren war nicht möglich. Der Text ist markiert – bitte von Hand kopieren.');
        return;
      }
      const mark = { id: it.id, field };
      this.copied = mark;
      setTimeout(() => { if (this.copied === mark) this.copied = null; }, 1500);
    },

    // ---- Smartphone/Tablet: langes Drücken im Zeilenkopf kopiert (nur ab „bestellt“, Issue #4) ----
    // Kopiert wird erst beim Loslassen: Browser erlauben die Zwischenablage nur nach dem Loslassen, nicht beim Aufsetzen.
    press: null,          // { id, field, armed } – laufender Druck; armed = lang genug gehalten (Feld hervorgehoben)
    pressTimer: null,
    pressCopied: false,   // gerade per langem Druck kopiert: touchend unterdrückt den folgenden Klick (kein Aufklappen)
    pressStart(it, field, event) {
      this.pressCancel();
      if (this.isCart() || event.pointerType === 'mouse' || (field === 'name' && !it.name)) return;
      this.press = { id: it.id, field, armed: false };
      // über this.press (reaktiv), damit die Hervorhebung erscheint
      this.pressTimer = setTimeout(() => { if (this.press) this.press.armed = true; }, LONG_PRESS_MS);
    },
    isPressed(it, field) {
      return !!this.press?.armed && this.press.id === it.id && this.press.field === field;
    },
    pressCancel() {
      clearTimeout(this.pressTimer);
      this.press = null;
    },
    async pressEnd(it) {
      const press = this.press;
      this.pressCancel();
      if (!press?.armed || press.id !== it.id) return;
      this.pressCopied = true;
      const label = press.field === 'name' ? 'Bezeichnung' : 'Art.-Nr.';
      if (await copyToClipboard(it[press.field])) toast.success(`${label} kopiert.`);
      else toast.error('Kopieren war nicht möglich.');
    },
    /** Nach dem Kopieren: touchend abbrechen, damit der Browser keinen Klick erzeugt (Zeile bleibt, wie sie war). */
    pressSwallow(event) {
      if (!this.pressCopied) return;
      this.pressCopied = false;
      event.preventDefault();
    },

    // ---- Positionen: eine Zelle bearbeiten (Warenkorb: Art.-Nr., Bezeichnung, Menge; ab „bestellt“: Storno) ----
    canEditCell(field, it) {
      if (field === 'delivered') return this.canDeliver() && backlogOf(it) > 0;
      return field === 'qty_cancelled' ? this.canCancel() : this.isCart();
    },
    isEditing(it, field) {
      return this.editCell?.id === it.id && this.editCell.field === field;
    },
    startCell(it, field) {
      if (!this.canEditCell(field, it)) return;
      this.editCell = { id: it.id, field };
      this.cellValue = field === 'delivered' ? '' : field === 'qty_cancelled' ? (it.qty_cancelled || 0) : (it[field] ?? '');
    },
    cancelCell() {
      this.editCell = null;
    },

    /** Prüfen und speichern; Enter und das anschließende blur speichern nur einmal. */
    async saveCell(it) {
      if (this.editCell?.id !== it.id) return;
      const { field } = this.editCell;
      this.editCell = null;
      const raw = String(this.cellValue ?? '').trim();
      if (field === 'delivered') return this.saveDelivered(it, raw);
      const old = field === 'qty_cancelled' ? (it.qty_cancelled || 0) : (it[field] ?? '');
      let value = raw;
      if (field === 'part_number' && !raw) { toast.error('Die Bestellnummer des Shops darf nicht leer sein.'); return; }
      if (field === 'qty_ordered' || field === 'qty_cancelled') {
        value = Number(raw);
        const [min, max] = field === 'qty_ordered' ? [1, Infinity] : [0, this.maxCancel(it)];
        if (raw === '' || !Number.isInteger(value) || value < min || value > max) {
          toast.error(field === 'qty_ordered' ? 'Die Menge muss eine ganze Zahl ab 1 sein.'
            : `Stornierte Menge von ${it.part_number}: 0 bis ${max}.`);
          return;
        }
      }
      if (value === old) return;
      const message = field === 'qty_cancelled'
        ? (value ? `${it.part_number}: ${value} storniert.` : `${it.part_number}: Storno aufgehoben.`)
        : `${{ part_number: 'Bestellnummer', name: 'Bezeichnung', qty_ordered: 'Menge' }[field]} von ${it.part_number} gespeichert.`;
      try {
        await updateItem(it.id, { [field]: value });
        await this.reload();
        toast.done(message, [{
          label: 'Rückgängig',
          icon: 'undo',
          run: async () => {
            try {
              await updateItem(it.id, { [field]: old });
            } catch (err) {
              toast.error(errorMessage(err));
            }
            await this.reload();
          },
        }]);
      } catch (err) {
        toast.error(errorMessage(err));
      }
    },

    /** Sofort löschen (Issue #8); „Rückgängig“ bucht die gemerkte Position wieder in den Korb. */
    async removeItem(it) {
      this.editCell = null;
      const snapshot = cartSnapshot(this.order, [it]);
      const orderId = this.order.id;
      try {
        await deleteItem(it.id);
      } catch (err) {
        toast.error(errorMessage(err));
        return;
      }
      this.items = this.items.filter((i) => i.id !== it.id);
      toast.done(`Position ${it.part_number} gelöscht.`, [{
        label: 'Rückgängig',
        icon: 'undo',
        run: async () => {
          try {
            const { order } = await restoreCartItems(snapshot);
            // Wurde der Korb inzwischen abgeschlossen oder gelöscht, steht die Position im neuen Korb.
            if (order.id !== orderId) location.hash = '#/carts/' + order.id;
          } catch (err) {
            toast.error(errorMessage(err));
          }
          await this.reload();
        },
      }]);
      await this.reload();
    },

    // ---- Lieferung in der Zelle „Geliefert“: sofort buchen, „Rückgängig“ nimmt die Buchung zurück ----------
    async saveDelivered(it, raw) {
      if (raw === '') return;
      const qty = Number(raw);
      const max = backlogOf(it);
      if (!Number.isInteger(qty) || qty < 1 || qty > max) {
        toast.error(`Liefermenge von ${it.part_number}: 1 bis ${max}.`);
        return;
      }
      await this.bookLine(it, qty);
    },

    /** Haken „alles geliefert“: den ganzen Rest der Position buchen. */
    async deliverAll(it) {
      this.editCell = null;
      const max = backlogOf(it);
      if (max > 0) await this.bookLine(it, max);
    },

    async bookLine(it, qty) {
      try {
        const result = await bookDelivery(this.order.id, [{ item: it.id, qty }]);
        await this.reload();
        toast.done(`Lieferung gebucht: ${it.part_number} +${qty}.`, [{
          label: 'Rückgängig',
          icon: 'undo',
          run: async () => {
            try {
              await cancelDelivery(result.delivery.id);
            } catch (err) {
              toast.error(errorMessage(err));
            }
            await this.reload();
          },
        }]);
      } catch (err) {
        toast.error(errorMessage(err));
      }
    },

    /** Tooltip an „Geliefert“: Datum und Menge je Buchung, z. B. „23.11. +30 · 25.11. +20“. */
    deliveryTip(it) {
      const parts = [];
      for (const d of [...this.deliveries].sort((x, y) => x.created.localeCompare(y.created))) {
        for (const line of d.expand?.delivery_items_via_delivery ?? []) {
          if (line.order_item !== it.id) continue;
          const day = new Date(d.created.replace(' ', 'T')).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
          parts.push(`${day} ${line.qty > 0 ? '+' : ''}${line.qty}`);
        }
      }
      return parts.join(' · ');
    },
  };
}
