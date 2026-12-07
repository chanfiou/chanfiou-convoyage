import { escapeHtml, html, icon, onClick } from '../../core/dom.js';
import { formatDate, formatEuro, formatPercent } from '../../core/format.js';
import { getState } from '../../core/store.js';
import { openSheet, showToast } from '../../core/ui.js';
import { VAT_EXEMPT } from '../../config/pricing.js';
import { isConfigured, isSignedIn, uploadReportPhoto } from '../../data/api.js';
import {
  EXPENSE_CATEGORIES,
  addExpense,
  businessDay,
  categoryLabel,
  computeMargin,
  currentMonthKey,
  expensesToCsv,
  missionExpenses,
  normalizeExpense,
  removeExpense,
} from '../../domain/expenses.js';
import { updateMission } from '../../domain/mission.js';
import { readImageAsThumbnail } from './report-sheet.js';

const findMission = (missionId) => getState().missions.find((mission) => mission.id === missionId);

const marginOptions = () => {
  const { invoices = [], creditNotes = [] } = getState();
  return { invoices, creditNotes };
};

// Un justificatif n'est un lien cliquable que s'il pointe vers http(s) : on
// n'injecte jamais une valeur synchronisée telle quelle dans un href.
const receiptMarkup = (receipt) => {
  if (!receipt) return '';
  if (/^https?:\/\//.test(receipt)) {
    return html`<a class="text-small text-accent" href="${escapeHtml(receipt)}" target="_blank" rel="noopener">
      ${icon('camera', 16)} Justificatif
    </a>`;
  }
  return html`<span class="text-small text-muted">${icon('camera', 16)} Justificatif sur cet appareil</span>`;
};

const summaryMarkup = (mission) => {
  const result = computeMargin(mission, marginOptions());
  if (result.expenseCount === 0) {
    return html`<p class="text-small text-muted">
      Aucun frais saisi. Prix de la mission : ${formatEuro(result.revenue)}.
    </p>`;
  }
  return html`
    <div class="card card--flat stack-sm">
      <div class="row row--between">
        <span class="text-muted">Prix de la mission</span><strong>${formatEuro(result.revenue)}</strong>
      </div>
      <div class="row row--between">
        <span class="text-muted">Frais réels</span><strong>${formatEuro(result.costs)}</strong>
      </div>
      <div class="row row--between">
        <span>Marge nette</span>
        <strong>${formatEuro(result.margin)} (${formatPercent(result.marginRate)})</strong>
      </div>
      ${result.overBudget
        ? html`<p class="field__error">
            ${icon('alert', 16)} Les frais dépassent ${formatPercent(result.threshold)} du prix de cette
            mission.
          </p>`
        : ''}
    </div>
  `;
};

const listMarkup = (mission) => {
  const expenses = missionExpenses(mission);
  if (expenses.length === 0) return '';
  return html`
    <ul class="stack-sm">
      ${[...expenses]
        .sort((first, second) => second.date.localeCompare(first.date))
        .map(
          (expense) => html`
            <li class="card card--flat">
              <div class="row row--between">
                <div class="stack-sm">
                  <strong>${escapeHtml(categoryLabel(expense.category))}</strong>
                  <span class="text-small text-muted">
                    ${formatDate(expense.date)}${expense.note ? ` — ${escapeHtml(expense.note)}` : ''}
                  </span>
                  ${receiptMarkup(expense.receipt)}
                </div>
                <div class="stack-sm" style="align-items: flex-end">
                  <strong>${formatEuro(expense.amountIncludingVat)}</strong>
                  <button type="button" class="button button--xs button--danger" data-remove-expense="${escapeHtml(expense.id)}">
                    Retirer
                  </button>
                </div>
              </div>
            </li>
          `,
        )}
    </ul>
  `;
};

const formMarkup = () => html`
  <form class="stack-lg" data-expense-form>
    <div class="field">
      <label class="field__label" for="expenseCategory">Catégorie</label>
      <select class="select" id="expenseCategory" name="category">
        ${EXPENSE_CATEGORIES.map(
          (category) => html`<option value="${category.id}">${escapeHtml(category.label)}</option>`,
        )}
      </select>
    </div>
    <div class="field">
      <label class="field__label" for="expenseAmount">Montant TTC (€)</label>
      <input class="input" id="expenseAmount" name="amountIncludingVat" type="text" inputmode="decimal" placeholder="12,50" autocomplete="off" />
    </div>
    ${VAT_EXEMPT
      ? ''
      : html`<div class="field">
          <label class="field__label" for="expenseVat">TVA récupérable (€)</label>
          <input class="input" id="expenseVat" name="recoverableVat" type="text" inputmode="decimal" placeholder="0" autocomplete="off" />
          <p class="field__hint">Ne saisissez que la part de TVA que vous pouvez récupérer.</p>
        </div>`}
    <div class="field">
      <label class="field__label" for="expenseDate">Date</label>
      <input class="input" id="expenseDate" name="date" type="date" value="${businessDay(new Date())}" />
    </div>
    <div class="field">
      <label class="field__label" for="expenseNote">Note (facultatif)</label>
      <input class="input" id="expenseNote" name="note" type="text" maxlength="120" placeholder="Aire de Beaune, A6" />
    </div>
    <div class="field">
      <span class="field__label">Justificatif</span>
      <label class="button button--s button--stroke">
        ${icon('camera', 24)} Photographier le ticket
        <input class="visually-hidden" type="file" accept="image/*" capture="environment" name="receiptFile" data-receipt-input />
      </label>
      <p class="field__hint" data-receipt-name>Aucune photo choisie.</p>
    </div>
    <p class="field__error" data-expense-error hidden></p>
    <button type="submit" class="button button--m button--primary button--full">
      ${icon('check', 24)} Ajouter ce frais
    </button>
  </form>
`;

const bodyMarkup = (mission) => html`
  <div class="stack-lg">
    ${summaryMarkup(mission)} ${listMarkup(mission)} ${formMarkup()}
  </div>
`;

// Le justificatif part vers le stockage distant comme les photos du PV. Hors
// connexion, la photo reste sur l'appareil : le frais est enregistré quand même,
// car un convoyeur sans réseau sur une aire d'autoroute ne doit pas être bloqué.
const prepareReceipt = async (file, mission) => {
  if (!file || file.size === 0) return { receipt: null };
  let dataUrl;
  try {
    dataUrl = await readImageAsThumbnail(file);
  } catch (error) {
    return { receipt: null, warning: error.message };
  }
  if (!isConfigured() || !isSignedIn()) return { receipt: dataUrl };
  const { data, error } = await uploadReportPhoto(mission.reference, dataUrl);
  if (error || !data?.url) {
    return { receipt: dataUrl, warning: 'Justificatif gardé sur cet appareil (hors-ligne ?).' };
  }
  return { receipt: data.url };
};

export const openExpenseSheet = (missionId, onChanged) => {
  const initial = findMission(missionId);
  if (!initial) return;

  const sheet = openSheet(`Frais — ${initial.reference}`, bodyMarkup(initial));
  const root = sheet.element;
  const body = root.querySelector('.sheet__body');

  const render = () => {
    const mission = findMission(missionId);
    if (mission) body.innerHTML = bodyMarkup(mission);
  };

  // Les écouteurs sont posés une seule fois sur le conteneur : ils survivent
  // au rendu qui remplace le contenu après chaque ajout ou suppression.
  body.addEventListener('change', (event) => {
    if (!event.target.matches('[data-receipt-input]')) return;
    const label = body.querySelector('[data-receipt-name]');
    label.textContent = event.target.files?.[0]?.name ?? 'Aucune photo choisie.';
  });

  body.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const mission = findMission(missionId);
    const errorLine = form.querySelector('[data-expense-error]');
    const submitButton = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form));

    const { expense, error } = normalizeExpense(data);
    if (error) {
      errorLine.hidden = false;
      errorLine.innerHTML = `${icon('alert', 16)} ${escapeHtml(error)}`;
      return;
    }

    submitButton.disabled = true;
    const { receipt, warning } = await prepareReceipt(data.receiptFile, mission);
    updateMission(mission.id, { expenses: addExpense(mission, { ...expense, receipt }) });
    showToast(warning ?? 'Frais ajouté.', warning ? 'danger' : 'success');
    onChanged?.();
    render();
  });

  onClick(body, '[data-remove-expense]', (target) => {
    const mission = findMission(missionId);
    if (!window.confirm('Retirer ce frais ? La marge de la mission sera recalculée.')) return;
    updateMission(mission.id, { expenses: removeExpense(mission, target.dataset.removeExpense) });
    showToast('Frais retiré.');
    onChanged?.();
    render();
  });
};

export const exportExpensesCsv = (missions) => {
  const month = currentMonthKey();
  const csv = expensesToCsv(missions, { month });
  if (csv.split('\r\n').length < 2) return false;

  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `chanfiou-frais-${month}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  return true;
};
