// Runs the full sim for a set of scenarios and seeds, in parallel worker processes,
// and returns compact daily records. Used by distill.js and validate.js.
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createSim, runDays } from '../core/sim.js';
import { SCENARIOS } from '../core/rules.js';

export function runOne(scenario, seed, days, type = 'ice') {
  const t0 = performance.now();
  const sim = createSim(seed, { type, ...SCENARIOS[scenario] });
  runDays(sim, days);
  const ms = performance.now() - t0;
  const daysOut = sim.history.map((h) => {
    const { deaths, left, arrived, ...d } = h.d;
    return {
      ...d, day: h.day, pop: h.pop, morale: h.morale, credits: h.credits, condition: h.condition,
      deaths: h.deaths, left: h.left, arrived: h.arrived, // running totals
      deathsShort: deaths.short, deathsNatural: deaths.natural, deathsOther: deaths.other, leftToday: left, arrivedToday: arrived,
      stocks: Object.fromEntries(Object.entries(d.stocks).map(([k, v]) => [k, Math.round(v * 10) / 10])),
    };
  });
  return { type, scenario, seed, days, ms, history: daysOut, departures: sim.departures };
}

// Parallel map over jobs using child processes (one per core).
export async function runMany(jobs, days) {
  const n = Math.max(1, Math.min(availableParallelism(), jobs.length));
  const results = [];
  let next = 0, done = 0;
  await new Promise((resolve, reject) => {
    for (let w = 0; w < n; w++) {
      const child = fork(fileURLToPath(import.meta.url), ['--worker']);
      const feed = () => {
        if (next >= jobs.length) { child.kill(); return; }
        const job = jobs[next++];
        child.send({ ...job, days });
      };
      child.on('message', (r) => {
        results.push(r); done++;
        process.stderr.write(`\r  ${done}/${jobs.length} runs`);
        if (done === jobs.length) { process.stderr.write('\n'); resolve(); }
        feed();
      });
      child.on('error', reject);
      feed();
    }
  });
  return results.sort((a, b) => (a.type ?? '').localeCompare(b.type ?? '') || a.scenario.localeCompare(b.scenario) || a.seed - b.seed);
}

if (process.argv.includes('--worker')) {
  process.on('message', ({ scenario, seed, days, type }) => process.send(runOne(scenario, seed, days, type)));
}
