// Speed and accuracy of the ways to run many stations:
//   1. coarse.js (one object per station)        — the reference small model
//   2. fleet, daily, one thread (column by column) — must match coarse.js exactly
//   3. fleet, daily, split across worker threads  — must match 2 exactly
//   4. fleet, catch-up jumps (dormant stations)    — statistically like 2
// Writes data/bench.json and prints a summary.   node tools/bench.js [stations] [days]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCoarse, runCoarse } from '../core/coarse.js';
import { createFleet, stepFleet, catchUp, stationSummary, bytesPerStation } from '../core/fleet.js';
import { SCENARIOS } from '../core/rules.js';

const NAMES = Object.keys(SCENARIOS);
const specsFor = (n, offset = 0) => Array.from({ length: n }, (_, i) => ({ seed: 10_000 + offset + i, opts: SCENARIOS[NAMES[(offset + i) % NAMES.length]] }));
const checksum = (F) => { let h = 0; for (let i = 0; i < F.n; i++) { const s = stationSummary(F, i); h = (h * 31 + s.pop * 7 + s.credits + s.food * 3 + s.deaths) % 1e15; } return h; };

if (!isMainThread) {
  const { n, offset, days } = workerData;
  const F = createFleet(specsFor(n, offset));
  const t0 = performance.now();
  stepFleet(F, days);
  parentPort.postMessage({ ms: performance.now() - t0, summaries: Array.from({ length: n }, (_, i) => stationSummary(F, i)) });
} else {
  const N = Number(process.argv[2] ?? 1000), DAYS = Number(process.argv[3] ?? 365);
  const res = { stations: N, days: DAYS, cores: availableParallelism() };
  const per = (ms) => +((ms * 1000) / (N * DAYS)).toFixed(2); // microseconds per station-day

  // 1. coarse.js objects
  let t0 = performance.now();
  for (const s of specsFor(N)) runCoarse(createCoarse(s.seed, s.opts), DAYS);
  res.objects = { ms: Math.round(performance.now() - t0) };
  res.objects.usPerStationDay = per(res.objects.ms);

  // 2. fleet daily, one thread
  const F = createFleet(specsFor(N));
  t0 = performance.now();
  stepFleet(F, DAYS);
  res.fleet = { ms: Math.round(performance.now() - t0), bytesPerStation: bytesPerStation(F) };
  res.fleet.usPerStationDay = per(res.fleet.ms);
  const single = Array.from({ length: N }, (_, i) => stationSummary(F, i));

  // 3. fleet daily, split across worker threads
  const T = Math.max(1, Math.min(res.cores, 8));
  const shard = Math.ceil(N / T);
  t0 = performance.now();
  const parts = await Promise.all(Array.from({ length: T }, (_, w) => new Promise((resolve, reject) => {
    const n = Math.max(0, Math.min(shard, N - w * shard));
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { n, offset: w * shard, days: DAYS } });
    worker.on('message', resolve); worker.on('error', reject);
  })));
  res.threads = { threads: T, ms: Math.round(performance.now() - t0) };
  res.threads.usPerStationDay = per(res.threads.ms);
  const threaded = parts.flatMap((p) => p.summaries);
  res.threads.identicalToSingleThread = JSON.stringify(threaded) === JSON.stringify(single);

  // Exactness: the fleet must match coarse.js station by station (first 110 stations, every day).
  {
    const n = Math.min(N, 110), specs = specsFor(n), keys = ['pop', 'morale', 'food', 'water', 'o2', 'parts', 'credits', 'condition', 'deaths', 'left', 'arrived'];
    const E = createFleet(specs), hist = specs.map(() => []);
    stepFleet(E, DAYS, (X) => { for (let i = 0; i < n; i++) hist[i].push(stationSummary(X, i)); });
    let mismatched = 0;
    specs.forEach((sp, i) => {
      const c = runCoarse(createCoarse(sp.seed, sp.opts), DAYS);
      if (c.history.some((h, d) => keys.some((k) => h[k] !== hist[i][d][k]))) mismatched++;
    });
    res.exactness = { stations: n, days: DAYS, mismatched };
  }

  // 4. catch-up: every station dormant, brought forward in one call
  for (const [label, cut] of [['catchUp', true], ['catchUpCoarse', false]]) {
    const G = createFleet(specsFor(N));
    t0 = performance.now();
    for (let i = 0; i < N; i++) catchUp(G, i, DAYS, 14, cut);
    res[label] = { ms: Math.round(performance.now() - t0) };
    res[label].usPerStationDay = per(res[label].ms);
  }

  // Accuracy of catch-up against daily stepping: 40 stations per scenario, 120 days,
  // compared every 10 days (catch-up called in 10-day jumps, as a game might when Tern is away).
  const ACC_DAYS = 120, SEEDS = 40, KEYS = { pop: 104, morale: 1000, food: 2400, water: 4500, o2: 700, condition: 1000, credits: 150_000, left: 104 };
  res.accuracy = {};
  for (const name of NAMES) {
    const specs = Array.from({ length: SEEDS }, (_, i) => ({ seed: 20_000 + i, opts: SCENARIOS[name] }));
    const D = createFleet(specs), C = createFleet(specs.map((s) => ({ ...s, seed: s.seed + 777 })));
    const sumD = {}, sumC = {};
    for (let step = 10; step <= ACC_DAYS; step += 10) {
      stepFleet(D, 10);
      for (let i = 0; i < SEEDS; i++) catchUp(C, i, 10);
      for (const k of Object.keys(KEYS)) {
        const mean = (X) => Array.from({ length: SEEDS }, (_, i) => stationSummary(X, i)[k]).reduce((a, b) => a + b, 0) / SEEDS;
        (sumD[k] ??= []).push(mean(D)); (sumC[k] ??= []).push(mean(C));
      }
    }
    const row = {};
    for (const [k, scale] of Object.entries(KEYS)) {
      const err = sumD[k].reduce((a, v, j) => a + Math.abs(v - sumC[k][j]), 0) / sumD[k].length / scale;
      row[k] = { daily: Math.round(sumD[k].at(-1)), catchUp: Math.round(sumC[k].at(-1)), error: +(err * 100).toFixed(1) };
    }
    const abandoned = (X) => Array.from({ length: SEEDS }, (_, i) => stationSummary(X, i).pop === 0).filter(Boolean).length / SEEDS;
    row.abandoned = { daily: abandoned(D), catchUp: abandoned(C) };
    res.accuracy[name] = row;
  }

  mkdirSync('data', { recursive: true });
  writeFileSync('data/bench.json', JSON.stringify(res, null, 2));
  const line = (label, r) => `${label.padEnd(34)} ${String(r.ms).padStart(7)} ms   ${String(r.usPerStationDay).padStart(7)} µs per station-day`;
  console.log(`\n${N} stations x ${DAYS} days\n`);
  console.log(line('coarse.js, one object per station', res.objects));
  console.log(line('fleet, daily, 1 thread', res.fleet) + `   (${res.fleet.bytesPerStation} bytes per station)`);
  console.log(line(`fleet, daily, ${T} threads`, res.threads) + `   identical: ${res.threads.identicalToSingleThread}`);
  console.log(line('fleet, catch-up (default)', res.catchUp));
  console.log(line('  ...steps end at tenders only', res.catchUpCoarse));
  console.log(`\nExactness: ${res.exactness.mismatched} of ${res.exactness.stations} stations differ from coarse.js over ${DAYS} days`);
  console.log('\nCatch-up vs daily (40 stations per scenario, 120 days, % of range):');
  for (const [name, row] of Object.entries(res.accuracy)) {
    console.log(`  ${name.padEnd(10)} ` + Object.keys(KEYS).map((k) => `${k} ${row[k].error}%`).join('  ') + `  abandoned ${row.abandoned.daily * 100}%→${row.abandoned.catchUp * 100}%`);
  }
}
