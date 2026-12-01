// Validation: does the small model behave like the full sim on stations it was not fitted on?
// Runs held-out seeds of the full sim and many seeds of the coarse model per scenario,
// then compares the average trajectories. Writes data/validation.json and prints a table.
//
//   node tools/validate.js            (uses data/holdout.json if present)
//   node tools/validate.js --fresh
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { runMany } from './runs.js';
import { SCENARIOS } from '../core/rules.js';
import { createCoarse, runCoarse, saveCoarse } from '../core/coarse.js';

const DAYS = 120, FULL_SEEDS = [11, 12, 13, 14], COARSE_SEEDS = Array.from({ length: 40 }, (_, i) => 1000 + i);
const METRICS = { pop: 104, morale: 1000, food: 2400, water: 4500, o2: 700, condition: 1000, credits: 150_000, deaths: 104, left: 104, arrived: 104 };

mkdirSync('data', { recursive: true });
let full;
if (existsSync('data/holdout.json') && !process.argv.includes('--fresh')) full = JSON.parse(readFileSync('data/holdout.json', 'utf8'));
else {
  const jobs = Object.keys(SCENARIOS).flatMap((scenario) => FULL_SEEDS.map((seed) => ({ scenario, seed })));
  console.log(`Running held-out full sims: ${jobs.length} runs x ${DAYS} days`);
  full = await runMany(jobs, DAYS);
  writeFileSync('data/holdout.json', JSON.stringify(full));
}

// Average a metric across runs, day by day.
const val = (h, k) => h?.[k] ?? h?.stocks?.[k] ?? 0;
const avg = (histories, k) => Array.from({ length: DAYS }, (_, d) => histories.reduce((a, h) => a + val(h[d], k), 0) / histories.length);

const out = {};
let coarseMs = 0, coarseDays = 0;
for (const scenario of Object.keys(SCENARIOS)) {
  const fh = full.filter((r) => r.scenario === scenario).map((r) => r.history);
  const t0 = performance.now();
  const ch = COARSE_SEEDS.map((seed) => runCoarse(createCoarse(seed, SCENARIOS[scenario]), DAYS).history);
  coarseMs += performance.now() - t0; coarseDays += COARSE_SEEDS.length * DAYS;
  const row = {};
  for (const [k, scale] of Object.entries(METRICS)) {
    const a = avg(fh, k), b = avg(ch, k);
    const err = a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / DAYS / scale;
    row[k] = { full: Math.round(a[DAYS - 1]), coarse: Math.round(b[DAYS - 1]), error: +(err * 100).toFixed(1) };
  }
  // How often stations end up abandoned (nobody aboard) by the last day.
  row.abandoned = { full: fh.filter((h) => h[DAYS - 1].pop === 0).length / fh.length, coarse: ch.filter((h) => h[DAYS - 1].pop === 0).length / ch.length };
  out[scenario] = row;
}

const fullMsPerDay = full.reduce((a, r) => a + r.ms, 0) / (full.length * DAYS);
const coarseUsPerDay = (coarseMs * 1000) / coarseDays;
const state = saveCoarse(runCoarse(createCoarse(1), 30)).length;
const summary = {
  fullMsPerStationDay: +fullMsPerDay.toFixed(1), coarseMicrosecondsPerStationDay: +coarseUsPerDay.toFixed(1),
  speedup: Math.round((fullMsPerDay * 1000) / coarseUsPerDay), coarseStateBytes: state,
  fullSeeds: FULL_SEEDS, coarseSeeds: COARSE_SEEDS.length, days: DAYS,
};
writeFileSync('data/validation.json', JSON.stringify({ summary, scenarios: out }, null, 2));

console.log(`\nTrajectory error (% of scale, averaged over ${DAYS} days); day-${DAYS} averages full → coarse\n`);
const cols = ['pop', 'morale', 'food', 'water', 'o2', 'condition', 'credits', 'deaths', 'left'];
console.log('scenario   ' + cols.map((c) => c.padStart(17)).join(''));
for (const [s, row] of Object.entries(out)) {
  console.log(s.padEnd(11) + cols.map((c) => `${row[c].error}% ${row[c].full}→${row[c].coarse}`.padStart(17)).join('')
    + `   abandoned ${Math.round(row.abandoned.full * 100)}%→${Math.round(row.abandoned.coarse * 100)}%`);
}
console.log('\n' + JSON.stringify(summary));
