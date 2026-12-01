// Distillation: run the full sim across station types, scenarios and seeds, then fit
// the behaviour the small model needs. Fits one pooled model (all types together,
// written to core/coarse-params.js) and one model per type (data/fit-by-type.json),
// so we can see what transfers between station types.
//
//   node tools/distill.js            (uses data/train.json if present)
//   node tools/distill.js --fresh    (re-runs the full sim first)
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { runMany } from './runs.js';
import { ols, binTable, mean } from './fit.js';
import { SCENARIOS, TYPE_NAMES, RATE } from '../core/rules.js';
import { worry } from '../core/policy.js';

const DAYS = 120;
const SEEDS = [1, 2, 3];
const JOBS = ['hydro', 'ice', 'life', 'eng', 'galley', 'med', 'dock', 'store', 'admin', ...Object.keys(RATE).filter((j) => !['hydro', 'ice', 'life'].includes(j))];

mkdirSync('data', { recursive: true });
let runs;
if (existsSync('data/train.json') && !process.argv.includes('--fresh')) {
  runs = JSON.parse(readFileSync('data/train.json', 'utf8'));
  console.log(`Loaded ${runs.length} training runs from data/train.json`);
} else {
  const jobs = TYPE_NAMES.flatMap((type) => Object.keys(SCENARIOS).flatMap((scenario) => SEEDS.map((seed) => ({ type, scenario, seed }))));
  console.log(`Running the full sim: ${jobs.length} runs x ${DAYS} days`);
  runs = await runMany(jobs, DAYS);
  writeFileSync('data/train.json', JSON.stringify(runs));
}

export function fitBehaviour(runs) {
  const report = { runs: runs.length };
  const P = {};
  const pairs = [];
  for (const r of runs) for (let i = 1; i < r.history.length; i++) {
    const a = r.history[i - 1], b = r.history[i];
    if (a.pop > 0 && b.pop > 0) pairs.push([a, b, r]);
  }
  const days = runs.flatMap((r) => r.history.filter((h) => h.pop > 0));

  // 1. Attendance: minutes worked per assigned worker per day, by job, against morale.
  P.attendance = {}; report.attendance = {};
  for (const j of JOBS) {
    const X = [], y = [];
    for (const h of days) if ((h.staff[j] ?? 0) > 0) { X.push([1, h.morale / 1000]); y.push((h.workMin[j] ?? 0) / h.staff[j]); }
    if (X.length < 30) continue;
    const f = ols(X, y);
    P.attendance[j] = f.beta.map((v) => +v.toFixed(2));
    report.attendance[j] = { meanMinutes: +mean(y).toFixed(1), r2: +f.r2.toFixed(3), n: f.n };
  }

  // 2. Per-person consumption and spending (on days without that shortage).
  const pc = (sel, keep) => mean(days.filter(keep).map((h) => sel(h) / h.pop));
  P.perCapita = {
    food: +pc((h) => h.use.eat, (h) => h.outH.food === 0).toFixed(3),
    drink: +pc((h) => h.use.drink, (h) => h.outH.water === 0).toFixed(3),
    meals: +pc((h) => h.meals, (h) => h.outH.food === 0).toFixed(3),
    tabs: +pc((h) => h.tabs, () => true).toFixed(3),
  };

  // 3. Health tomorrow from today's health and hours without air, water or food.
  {
    const X = [], y = [], fever = [];
    for (const [a, b] of pairs) {
      const x = [1, a.health, b.outH.o2, b.outH.water, b.outH.food];
      if (b.incidents.includes('fever') || b.incidents.includes('strike')) { fever.push([x, b.health]); continue; }
      X.push(x); y.push(b.health);
    }
    const f = ols(X, y);
    P.health = f.beta.map((v) => +v.toFixed(5));
    const resid = fever.map(([x, v]) => v - x.reduce((s, xi, i) => s + xi * f.beta[i], 0));
    P.feverDrop = +(-mean(resid)).toFixed(1);
    report.health = { r2: +f.r2.toFixed(3), rmse: +f.rmse.toFixed(1), n: f.n };
  }

  // 4. Morale tomorrow from today's, fear, late wages, health and friendships.
  {
    const X = [], y = [];
    for (const [a, b] of pairs) {
      X.push([1, a.morale, worry(b.stocks, b.pop, b.recentDeaths), b.late, b.health, b.friends, b.rivals]);
      y.push(b.morale);
    }
    const f = ols(X, y);
    P.morale = f.beta.map((v) => +v.toFixed(5));
    report.morale = { r2: +f.r2.toFixed(3), rmse: +f.rmse.toFixed(1), n: f.n, settlesAt: +(f.beta[0] / (1 - f.beta[1])).toFixed(0) };
  }

  // 5. Friendships and rivalries per person drift toward a ceiling.
  for (const k of ['friends', 'rivals']) {
    const f = ols(pairs.map(([a]) => [1, a[k]]), pairs.map(([, b]) => b[k]));
    P[k] = f.beta.map((v) => +v.toFixed(5));
    report[k] = { r2: +f.r2.toFixed(3), ceiling: +(f.beta[0] / (1 - f.beta[1])).toFixed(2) };
  }

  // 6. Leaving, by average morale when a tender departs (calm vs crisis; evacuations excluded).
  {
    const deps = runs.flatMap((r) => r.departures.filter((d) => d.pop > 0 && !d.evac));
    const calm = deps.filter((d) => !d.crisis), crisis = deps.filter((d) => d.crisis);
    P.leave = binTable(calm.map((d) => d.morale), calm.map((d) => d.left / d.pop), 0, 1000, 50, 'down');
    P.leaveCrisis = binTable(crisis.map((d) => d.morale), crisis.map((d) => d.left / d.pop), 0, 1000, 50, 'down');
    report.leave = { departures: calm.length, crisisDepartures: crisis.length, leavers: deps.reduce((a, d) => a + d.left, 0) };
  }

  // 7. Deaths: shortage deaths by health; natural deaths per person-day.
  {
    const xs = [], ys = [];
    for (const [, b] of pairs) { xs.push(b.health); ys.push(b.deathsShort / b.pop); }
    P.shortageDeaths = binTable(xs, ys, 0, 1000, 50, 'down');
    const natural = days.reduce((a, h) => a + h.deathsNatural, 0), personDays = days.reduce((a, h) => a + h.pop, 0);
    P.naturalDeathRate = +(natural / personDays).toFixed(7);
  }

  P.start = { morale: Math.round(mean(runs.map((r) => r.history[0].morale))), health: 1000 };
  return { P, report };
}

const pooled = fitBehaviour(runs);
const byType = Object.fromEntries(TYPE_NAMES.map((t) => [t, fitBehaviour(runs.filter((r) => r.type === t))]));

const header = '// Generated by tools/distill.js from runs of the full sim across all station types. Do not edit by hand.\n';
writeFileSync('core/coarse-params.js', `${header}export const PARAMS = ${JSON.stringify(pooled.P, null, 2)};\n`);
writeFileSync('data/fit-report.json', JSON.stringify({ fittedAt: new Date().toISOString(), days: DAYS, seeds: SEEDS, types: TYPE_NAMES, scenarios: Object.keys(SCENARIOS), pooled, byType }, null, 2));
writeFileSync('data/fit-by-type.json', JSON.stringify(Object.fromEntries(Object.entries(byType).map(([t, f]) => [t, f.P]))));

console.log('\nWhat each station type learned (pooled in the last row):');
console.log('type       morale R²  settles  health R²  food/head  water/head  friends  leavers');
for (const [t, f] of [...Object.entries(byType), ['pooled', pooled]]) {
  const r = f.report, p = f.P;
  console.log(`${t.padEnd(10)} ${String(r.morale.r2).padStart(9)} ${String(r.morale.settlesAt).padStart(8)} ${String(r.health.r2).padStart(10)} ${String(p.perCapita.food).padStart(10)} ${String(p.perCapita.drink).padStart(11)} ${String(r.friends.ceiling).padStart(8)} ${String(r.leave.leavers).padStart(8)}`);
}
