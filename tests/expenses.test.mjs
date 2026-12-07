import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ALERT_RATIO_SHORT,
  ALERT_RATIO_STANDARD,
  addExpense,
  alertThresholdFor,
  businessMonth,
  computeMargin,
  expensesToCsv,
  missionExpenses,
  monthlySummary,
  netCostCents,
  normalizeExpense,
  parseAmount,
  removeExpense,
  revenueCents,
  toCents,
} from '../src/js/domain/expenses.js';

const NOW = new Date('2026-12-05T10:00:00Z');

const expense = (overrides = {}) => ({
  id: 'e1',
  category: 'peage',
  amountIncludingVat: 40,
  recoverableVat: 0,
  date: '2026-12-04',
  note: '',
  receipt: null,
  ...overrides,
});

const mission = (overrides = {}) => ({
  id: 'm1',
  reference: 'CHF-2612-001',
  status: 'livree',
  pickupDate: '2026-12-04',
  quote: { totalExcludingVat: 300, kilometers: 270 },
  expenses: [],
  ...overrides,
});

test('les montants se calculent en centimes entiers, sans dérive flottante', () => {
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents(19.99), 1999);
  assert.equal(toCents(1.005 * 100) / 100, 100.5);
});

test('la saisie à la française est comprise', () => {
  assert.equal(parseAmount('12,50'), 12.5);
  assert.equal(parseAmount('1 250,5'), 1250.5);
  assert.ok(Number.isNaN(parseAmount('abc')));
});

test('un frais valide est normalisé et arrondi au centime', () => {
  const { expense: saved, error } = normalizeExpense(
    { category: 'carburant', amountIncludingVat: '58,499', date: '2026-12-05', note: '  plein  ' },
    { vatExempt: true, now: NOW },
  );
  assert.equal(error, undefined);
  assert.equal(saved.amountIncludingVat, 58.5);
  assert.equal(saved.note, 'plein');
  assert.equal(saved.receipt, null);
});

test('les saisies incohérentes sont refusées avec un message clair', () => {
  const base = { category: 'peage', amountIncludingVat: '10', date: '2026-12-05' };
  const options = { vatExempt: false, now: NOW };
  assert.match(normalizeExpense({ ...base, category: 'inconnue' }, options).error, /catégorie/);
  assert.match(normalizeExpense({ ...base, amountIncludingVat: '0' }, options).error, /supérieur à 0/);
  assert.match(normalizeExpense({ ...base, amountIncludingVat: '-5' }, options).error, /supérieur à 0/);
  assert.match(normalizeExpense({ ...base, amountIncludingVat: '9999' }, options).error, /vérifiez/);
  assert.match(normalizeExpense({ ...base, recoverableVat: '11' }, options).error, /dépasser/);
  assert.match(normalizeExpense({ ...base, date: '2026-02-31' }, options).error, /date valide/);
  assert.match(normalizeExpense({ ...base, date: '2026-12-06' }, options).error, /futur/);
});

test('en franchise de TVA, la TVA saisie est ignorée et le coût réel est le TTC', () => {
  const { expense: saved } = normalizeExpense(
    { category: 'peage', amountIncludingVat: '40', recoverableVat: '6,67', date: '2026-12-05' },
    { vatExempt: true, now: NOW },
  );
  assert.equal(saved.recoverableVat, 0);
  assert.equal(netCostCents(expense({ amountIncludingVat: 40, recoverableVat: 6.67 }), true), 4000);
});

test('assujetti à la TVA, seule la TVA récupérable est déduite du coût', () => {
  assert.equal(netCostCents(expense({ amountIncludingVat: 40, recoverableVat: 6.67 }), false), 3333);
  assert.equal(netCostCents(expense({ amountIncludingVat: 40 }), false), 4000);
});

test('une mission sans champ expenses ne casse rien (anciennes données)', () => {
  const legacy = { id: 'old', reference: 'CHF-2501-001', quote: { totalExcludingVat: 200, kilometers: 100 } };
  assert.deepEqual(missionExpenses(legacy), []);
  const result = computeMargin(legacy, { vatExempt: true });
  assert.equal(result.expenseCount, 0);
  assert.equal(result.margin, 200);
  assert.equal(result.overBudget, false);
});

test('ajouter et retirer un frais ne modifie pas la mission d’origine', () => {
  const original = mission({ expenses: [expense({ id: 'a' })] });
  const added = addExpense(original, expense({ id: 'b' }));
  assert.equal(added.length, 2);
  assert.equal(original.expenses.length, 1);
  assert.deepEqual(removeExpense({ ...original, expenses: added }, 'a').map((entry) => entry.id), ['b']);
});

test('la marge = chiffre d’affaires HT − frais réels', () => {
  const result = computeMargin(
    mission({ expenses: [expense({ amountIncludingVat: 40 }), expense({ id: 'e2', amountIncludingVat: 58.5 })] }),
    { vatExempt: true },
  );
  assert.equal(result.revenue, 300);
  assert.equal(result.costs, 98.5);
  assert.equal(result.margin, 201.5);
  assert.equal(Math.round(result.marginRate * 1000), 672);
  assert.equal(result.costPerKm, 0.36);
  assert.equal(result.overBudget, false);
});

test('la facture émise prime sur le devis et les avoirs viennent en déduction', () => {
  const target = mission();
  const invoices = [{ id: 'i1', missionIds: ['m1'], totals: { taxBasis: 280 } }];
  assert.equal(revenueCents(target, { invoices }), 28000);
  const creditNotes = [{ invoiceId: 'i1', totals: { taxBasis: 30 } }];
  assert.equal(revenueCents(target, { invoices, creditNotes }), 25000);
});

test('une facture groupée ne se ventile pas : on retombe sur le devis', () => {
  const invoices = [{ id: 'i2', missionIds: ['m1', 'm2'], totals: { taxBasis: 900 } }];
  assert.equal(revenueCents(mission(), { invoices }), 30000);
});

test('le seuil d’alerte est plus tolérant sur les courts trajets', () => {
  assert.equal(alertThresholdFor(60), ALERT_RATIO_SHORT);
  assert.equal(alertThresholdFor(100), ALERT_RATIO_STANDARD);
  assert.equal(alertThresholdFor(270), ALERT_RATIO_STANDARD);
  assert.equal(alertThresholdFor(0), ALERT_RATIO_STANDARD);
});

test('l’alerte se déclenche selon la distance de la mission', () => {
  const costs = [expense({ amountIncludingVat: 55 })];
  const short = mission({ quote: { totalExcludingVat: 120, kilometers: 60 }, expenses: costs });
  const long = mission({ quote: { totalExcludingVat: 120, kilometers: 270 }, expenses: costs });
  assert.equal(computeMargin(short, { vatExempt: true }).overBudget, false);
  assert.equal(computeMargin(long, { vatExempt: true }).overBudget, true);
});

test('un chiffre d’affaires nul avec des frais est toujours en alerte', () => {
  const free = mission({ quote: { totalExcludingVat: 0, kilometers: 50 }, expenses: [expense()] });
  assert.equal(computeMargin(free, { vatExempt: true }).overBudget, true);
});

test('le mois se découpe à l’heure de Paris, pas en UTC', () => {
  assert.equal(businessMonth('2026-11-30T23:30:00Z'), '2026-12');
  assert.equal(businessMonth('2026-12-31T23:30:00Z'), '2027-01');
  assert.equal(businessMonth('2026-12-04'), '2026-12');
  assert.equal(businessMonth('pas une date'), '');
});

test('le résumé mensuel ne compte que les missions livrées dont les frais sont saisis', () => {
  const missions = [
    mission({ id: 'a', reference: 'CHF-2612-001', expenses: [expense({ amountIncludingVat: 50 })] }),
    mission({
      id: 'b',
      reference: 'CHF-2612-002',
      quote: { totalExcludingVat: 200, kilometers: 150 },
      expenses: [expense({ id: 'x', amountIncludingVat: 120 })],
    }),
    mission({ id: 'c', reference: 'CHF-2612-003', expenses: [] }),
    mission({ id: 'd', reference: 'CHF-2612-004', status: 'en-cours', expenses: [expense()] }),
    mission({ id: 'e', reference: 'CHF-2611-009', pickupDate: '2026-11-10', expenses: [expense()] }),
  ];
  const summary = monthlySummary(missions, { month: '2026-12', vatExempt: true });
  assert.equal(summary.deliveredCount, 3);
  assert.equal(summary.trackedCount, 2);
  assert.equal(summary.missingExpenses, 1);
  assert.equal(summary.revenue, 500);
  assert.equal(summary.costs, 170);
  assert.equal(summary.margin, 330);
  assert.equal(summary.worst.reference, 'CHF-2612-002');
});

test('un mois sans mission livrée renvoie un résumé vide et sans division par zéro', () => {
  const summary = monthlySummary([], { month: '2026-12', vatExempt: true });
  assert.equal(summary.margin, 0);
  assert.equal(summary.marginRate, 0);
  assert.equal(summary.worst, null);
});

test('l’export CSV est prêt pour un Excel français', () => {
  const missions = [
    mission({
      expenses: [
        expense({ id: 'a', date: '2026-12-04', amountIncludingVat: 12.5, note: 'Aire "Beaune"' }),
        expense({ id: 'b', date: '2026-12-02', category: 'carburant', amountIncludingVat: 58.5, receipt: 'data:image/jpeg;base64,AAAA' }),
        expense({ id: 'c', date: '2026-11-28', amountIncludingVat: 9 }),
      ],
    }),
  ];
  const lines = expensesToCsv(missions, { month: '2026-12', vatExempt: true }).split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('"Reference";"Date"'));
  assert.ok(lines[1].includes('"2026-12-02"') && lines[1].includes('"58,50"'));
  assert.ok(lines[1].includes('"Sur appareil"'));
  assert.ok(!lines.join('').includes('base64'));
  assert.ok(lines[2].includes('"Aire ""Beaune"""'));
});

test('l’export CSV neutralise les formules injectées par une saisie libre', () => {
  const missions = [mission({ expenses: [expense({ note: '=HYPERLINK("http://x.test")' }), expense({ id: 'z', note: '@cmd' })] })];
  const csv = expensesToCsv(missions, { vatExempt: true });
  assert.ok(csv.includes(`"'=HYPERLINK`));
  assert.ok(csv.includes(`"'@cmd"`));
});

test('les frais et marges ne sont jamais exposés au client dans sa vue de suivi', () => {
  const server = readFileSync(new URL('../server/src/index.js', import.meta.url), 'utf8');
  const block = server.match(/const CLIENT_VISIBLE_FIELDS = \[([\s\S]*?)\];/)?.[1] ?? '';
  assert.ok(block.length > 0, 'liste CLIENT_VISIBLE_FIELDS introuvable');
  assert.ok(!/expenses/.test(block), 'expenses ne doit jamais figurer dans la vue publique');
});
