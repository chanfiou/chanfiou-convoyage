import { VAT_EXEMPT } from '../config/pricing.js';
import { BUSINESS_TIME_ZONE } from '../core/format.js';

// Module pur : aucune dépendance au store ni au DOM, pour rester testable
// sous Node. Tous les montants sont calculés en centimes entiers, puis
// reconvertis en euros, afin qu'aucune erreur d'arrondi flottant ne fausse
// une marge.

export const EXPENSE_CATEGORIES = [
  { id: 'peage', label: 'Péage' },
  { id: 'carburant', label: 'Carburant' },
  { id: 'transport-retour', label: 'Train, bus ou taxi de retour' },
  { id: 'repas', label: 'Repas' },
  { id: 'stationnement', label: 'Stationnement' },
  { id: 'autre', label: 'Autre frais' },
];

// Les frais fixes (retour, approche) pèsent plus lourd sur un court trajet :
// un seuil unique déclencherait des alertes à chaque petite mission.
export const SHORT_MISSION_KILOMETERS = 100;
export const ALERT_RATIO_SHORT = 0.5;
export const ALERT_RATIO_STANDARD = 0.35;

// Garde-fou contre une virgule mal placée (1250 au lieu de 12,50).
export const MAX_EXPENSE_AMOUNT = 5000;
const MAX_NOTE_LENGTH = 120;

export const categoryLabel = (id) =>
  EXPENSE_CATEGORIES.find((category) => category.id === id)?.label ?? 'Autre frais';

export const toCents = (amount) => Math.round(Number(amount) * 100);
const fromCents = (cents) => cents / 100;

// Saisie à la française : « 12,50 » ou « 1 250,5 ».
export const parseAmount = (value) =>
  Number(String(value ?? '').replace(/\s/g, '').replace(',', '.'));

// Un mois se découpe à l'heure de Paris, pas en UTC : une livraison à
// 00 h 30 le 1er du mois est datée de la veille en UTC.
const BUSINESS_DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const businessDay = (value) => {
  if (typeof value === 'string' && DATE_ONLY.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    BUSINESS_DAY_FORMATTER.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

export const businessMonth = (value) => businessDay(value).slice(0, 7);

export const currentMonthKey = (now = new Date()) => businessMonth(now);

const isRealDate = (day) =>
  DATE_ONLY.test(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;

export const normalizeExpense = (input, { vatExempt = VAT_EXEMPT, now = new Date() } = {}) => {
  if (!EXPENSE_CATEGORIES.some((category) => category.id === input?.category)) {
    return { error: 'Choisissez une catégorie de frais.' };
  }

  const amount = parseAmount(input.amountIncludingVat);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { error: 'Indiquez un montant supérieur à 0 €.' };
  }
  if (amount > MAX_EXPENSE_AMOUNT) {
    return { error: `Montant supérieur à ${MAX_EXPENSE_AMOUNT} € : vérifiez la saisie.` };
  }
  const amountCents = toCents(amount);

  // En franchise en base de TVA, la TVA payée sur un achat n'est jamais
  // récupérable : elle reste un coût réel et on ignore toute saisie.
  const rawVat =
    vatExempt || input.recoverableVat === '' || input.recoverableVat == null
      ? 0
      : parseAmount(input.recoverableVat);
  if (!Number.isFinite(rawVat) || rawVat < 0) {
    return { error: 'La TVA récupérable doit être un montant positif.' };
  }
  const vatCents = toCents(rawVat);
  if (vatCents > amountCents) {
    return { error: 'La TVA récupérable ne peut pas dépasser le montant TTC.' };
  }

  const day = String(input.date ?? '');
  if (!isRealDate(day)) return { error: 'Indiquez une date valide.' };
  if (day > businessDay(now)) return { error: 'La date du frais ne peut pas être dans le futur.' };

  return {
    expense: {
      id: input.id ?? `expense-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      category: input.category,
      amountIncludingVat: fromCents(amountCents),
      recoverableVat: fromCents(vatCents),
      date: day,
      note: String(input.note ?? '').trim().slice(0, MAX_NOTE_LENGTH),
      receipt: input.receipt ?? null,
      createdAt: now.toISOString(),
    },
  };
};

// Les missions créées avant cette fonctionnalité n'ont pas de champ
// `expenses` : une valeur par défaut évite tout crash et toute migration.
export const missionExpenses = (mission) =>
  Array.isArray(mission?.expenses) ? mission.expenses : [];

export const addExpense = (mission, expense) => [...missionExpenses(mission), expense];

export const removeExpense = (mission, expenseId) =>
  missionExpenses(mission).filter((expense) => expense.id !== expenseId);

export const netCostCents = (expense, vatExempt = VAT_EXEMPT) => {
  const gross = toCents(expense.amountIncludingVat);
  return vatExempt ? gross : gross - toCents(expense.recoverableVat ?? 0);
};

export const alertThresholdFor = (kilometers) =>
  kilometers > 0 && kilometers < SHORT_MISSION_KILOMETERS ? ALERT_RATIO_SHORT : ALERT_RATIO_STANDARD;

// Le chiffre d'affaires lit la facture émise quand elle existe : une facture
// est figée, alors que le devis peut évoluer. Les avoirs viennent en déduction.
// Une facture groupée ne se ventile pas par mission : on retombe alors sur le devis.
export const revenueCents = (mission, { invoices = [], creditNotes = [] } = {}) => {
  const invoice = invoices.find((candidate) => {
    const ids = candidate.missionIds ?? [candidate.missionId];
    return ids.length === 1 && ids[0] === mission.id;
  });
  if (!invoice) return toCents(mission.quote?.totalExcludingVat ?? 0);
  const credited = creditNotes
    .filter((note) => note.invoiceId === invoice.id)
    .reduce((sum, note) => sum + toCents(note.totals?.taxBasis ?? 0), 0);
  return toCents(invoice.totals?.taxBasis ?? 0) - credited;
};

export const computeMargin = (mission, options = {}) => {
  const { vatExempt = VAT_EXEMPT } = options;
  const expenses = missionExpenses(mission);
  const revenue = revenueCents(mission, options);
  const costs = expenses.reduce((sum, expense) => sum + netCostCents(expense, vatExempt), 0);
  const margin = revenue - costs;
  const kilometers = Number(mission.quote?.kilometers) || 0;
  const threshold = alertThresholdFor(kilometers);

  return {
    expenseCount: expenses.length,
    revenue: fromCents(revenue),
    costs: fromCents(costs),
    margin: fromCents(margin),
    marginRate: revenue > 0 ? margin / revenue : 0,
    costRatio: revenue > 0 ? costs / revenue : costs > 0 ? 1 : 0,
    costPerKm: kilometers > 0 ? Math.round(costs / kilometers) / 100 : 0,
    threshold,
    overBudget: costs > 0 && (revenue <= 0 || costs / revenue > threshold),
  };
};

const deliveryMonth = (mission) =>
  businessMonth(mission.arrivalReport?.completedAt ?? mission.pickupDate ?? mission.createdAt);

// Seules les missions livrées comptent, et seules celles dont les frais sont
// saisis entrent dans la marge : une mission sans frais afficherait 100 % de
// marge et gonflerait le résultat. On signale celles qui manquent.
export const monthlySummary = (missions, options = {}) => {
  const { month = currentMonthKey() } = options;
  const delivered = missions.filter(
    (mission) => mission.status === 'livree' && deliveryMonth(mission) === month,
  );
  const tracked = delivered
    .map((mission) => ({ mission, result: computeMargin(mission, options) }))
    .filter(({ result }) => result.expenseCount > 0);

  const sum = (pick) => tracked.reduce((total, entry) => total + toCents(pick(entry.result)), 0);
  const revenue = sum((result) => result.revenue);
  const costs = sum((result) => result.costs);
  const kilometers = tracked.reduce(
    (total, { mission }) => total + (Number(mission.quote?.kilometers) || 0),
    0,
  );

  const worst = tracked.reduce(
    (lowest, entry) =>
      lowest === null || entry.result.marginRate < lowest.result.marginRate ? entry : lowest,
    null,
  );

  return {
    month,
    deliveredCount: delivered.length,
    trackedCount: tracked.length,
    missingExpenses: delivered.length - tracked.length,
    revenue: fromCents(revenue),
    costs: fromCents(costs),
    margin: fromCents(revenue - costs),
    marginRate: revenue > 0 ? (revenue - costs) / revenue : 0,
    costPerKm: kilometers > 0 ? Math.round(costs / kilometers) / 100 : 0,
    worst: worst
      ? {
          reference: worst.mission.reference,
          margin: worst.result.margin,
          marginRate: worst.result.marginRate,
        }
      : null,
  };
};

export const CSV_HEADER = [
  'Reference',
  'Date',
  'Categorie',
  'Note',
  'Montant TTC',
  'TVA recuperable',
  'Cout net',
  'Justificatif',
];

// Un tableur exécute une cellule qui commence par = + - ou @ : on la
// neutralise, car le libellé d'un frais vient d'une saisie libre.
const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

// Séparateur « ; » et virgule décimale : c'est ce qu'attend un Excel français.
const euros = (amount) => amount.toFixed(2).replace('.', ',');

const receiptLabel = (receipt) => {
  if (!receipt) return '';
  return String(receipt).startsWith('data:') ? 'Sur appareil' : receipt;
};

export const expensesToCsv = (missions, { month = null, vatExempt = VAT_EXEMPT } = {}) => {
  const rows = missions
    .flatMap((mission) =>
      missionExpenses(mission)
        .filter((expense) => !month || expense.date.slice(0, 7) === month)
        .map((expense) => ({ mission, expense })),
    )
    .sort(
      (first, second) =>
        first.expense.date.localeCompare(second.expense.date) ||
        first.mission.reference.localeCompare(second.mission.reference),
    )
    .map(({ mission, expense }) => [
      mission.reference,
      expense.date,
      categoryLabel(expense.category),
      expense.note,
      euros(expense.amountIncludingVat),
      euros(expense.recoverableVat ?? 0),
      euros(fromCents(netCostCents(expense, vatExempt))),
      receiptLabel(expense.receipt),
    ]);

  return [CSV_HEADER, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n');
};
