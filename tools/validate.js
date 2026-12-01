// Validation: does the small model behave like the full sim on stations it was not
// fitted on, for every station type? Compares the pooled model (one behaviour model
// for all types) and per-type models against held-out full-sim runs.
// Writes data/validation.json and prints tables.
//
//   node tools/validate.js            (uses data/holdout.json if present)
//   node tools/validate.js --fresh
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { runMany } from './runs.js';
import { SCENARIOS, TYPE_NAMES } from '../core/rules.js';
import { createCoarse, runCoarse, saveCoarse } from '../core/coarse.js';
import { PARAMS } from '../core/coarse-params.js';

const DAYS = 120, FULL_SEEDS = [11, 12], COARSE_SEEDS = Array.from({ length: 30 }, (_, i) => 1000 + i);
const METRICS = { pop: 104, morale: 1000, food: 2400, water: 4500, o2: 700, condition: 1000, credits: 300_000, left: 104 };
const BY_TYPE = JSON.parse(readFileSync('data/fit-by-type.json', 'utf8'));

mkdirSync('data', { recursive: true });
let full;
if (existsSync('data/holdout.json') && !process.argv.includes('--fresh')) full = JSON.parse(readFileSync('data/holdout.json', 'utf8'));
else {
  const jobs = TYPE_NAMES.flatMap((type) => Object.keys(SCENARIOS).flatMap((scenario) => FULL_SEEDS.map((seed) => ({ type, scenario, seed }))));
  console.log(`Running held-out full sims: ${jobs.length} runs x ${DAYS} days`);
  full = await runMany(jobs, DAYS);
  writeFileSync('data/holdout.json', JSON.stringify(full));
}

const val = (h, k) => h?.[k] ?? h?.stocks?.[k] ?? 0;
const avg = (histories, k) => Array.from({ length: DAYS }, (_, d) => histories.reduce((a, h) => a + val(h[d], k), 0) / histories.length);
const compare = (fh, ch) => {
  const row = {};
  for (const [k, scale] of Object.entries(METRICS)) {
    const a = avg(fh, k), b = avg(ch, k);
    row[k] = { full: Math.round(a[DAYS - 1]), coarse: Math.round(b[DAYS - 1]), error: +((a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / DAYS / scale) * 100).toFixed(1) };
  }
  row.abandoned = { full: fh.filter((h) => h[DAYS - 1].pop === 0).length / fh.length, coarse: ch.filter((h) => h[DAYS - 1].pop === 0).length / ch.length };
  return row;
};

const out = {};
let ms = 0, n = 0;
for (const type of TYPE_NAMES) {
  out[type] = {};
  for (const scenario of Object.keys(SCENARIOS)) {
    const fh = full.filter((r) => r.type === type && r.scenario === scenario).map((r) => r.history);
    const opts = { type, ...SCENARIOS[scenario] };
    const t0 = performance.now();
    const pooled = COARSE_SEEDS.map((seed) => runCoarse(createCoarse(seed, opts, PARAMS), DAYS).history);
    ms += performance.now() - t0; n += COARSE_SEEDS.length * DAYS;
    const own = COARSE_SEEDS.map((seed) => runCoarse(createCoarse(seed, opts, BY_TYPE[type]), DAYS).history);
    out[type][scenario] = { pooled: compare(fh, pooled), own: compare(fh, own) };
  }
}

// Average error per type, over scenarios.
const summary = {};
for (const type of TYPE_NAMES) {
  summary[type] = {};
  for (const which of ['pooled', 'own']) {
    summary[type][which] = Object.fromEntries(Object.keys(METRICS).map((k) => [k, +(Object.values(out[type]).reduce((a, r) => a + r[which][k].error, 0) / Object.keys(SCENARIOS).length).toFixed(1)]));
    const ab = Object.values(out[type]).map((r) => r[which].abandoned);
    summary[type][which].abandonedFull = +(ab.reduce((a, x) => a + x.full, 0) / ab.length * 100).toFixed(0);
    summary[type][which].abandonedCoarse = +(ab.reduce((a, x) => a + x.coarse, 0) / ab.length * 100).toFixed(0);
  }
}
const meta = { coarseMicrosecondsPerStationDay: +((ms * 1000) / n).toFixed(1), stateBytes: saveCoarse(runCoarse(createCoarse(1), 30)).length, fullSeeds: FULL_SEEDS, coarseSeeds: COARSE_SEEDS.length, days: DAYS };
writeFileSync('data/validation.json', JSON.stringify({ meta, summary, detail: out }, null, 2));

const cols = Object.keys(METRICS);
for (const which of ['pooled', 'own']) {
  console.log(`\n${which === 'pooled' ? 'One behaviour model for all types' : 'A behaviour model per type'}: average trajectory error over 11 scenarios (% of range)`);
  console.log('type      ' + cols.map((c) => c.padStart(10)).join('') + '   abandoned full→coarse');
  for (const type of TYPE_NAMES) {
    const s = summary[type][which];
    console.log(type.padEnd(10) + cols.map((c) => `${s[c]}%`.padStart(10)).join('') + `   ${s.abandonedFull}%→${s.abandonedCoarse}%`);
  }
}
console.log('\n' + JSON.stringify(meta));
