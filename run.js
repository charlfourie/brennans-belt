// Headless runner: node run.js [--seed N] [--days N] [--check]
import { createSim, runDays, hash, snapshot, restore } from './core/sim.js';
import { act } from './core/actions.js';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : def; };
const seed = arg('seed', 1), days = arg('days', 60);

const t0 = Date.now();
const sim = createSim(seed);
runDays(sim, days);
const ms = Date.now() - t0;

const cols = ['day', 'pop', 'morale', 'food', 'water', 'o2', 'parts', 'medicine', 'credits', 'condition', 'deaths', 'left', 'arrived', 'friendships', 'rivalries', 'shortHours'];
console.log(`\n${sim.station.name}, seed ${seed}, ${days} days (${ms} ms)\n`);
console.log(cols.map((c) => c.slice(0, 8).padStart(8)).join(' '));
for (const h of sim.history) if (h.day % Math.max(1, Math.floor(days / 15)) === 0 || h.day === days) console.log(cols.map((c) => String(h[c]).padStart(8)).join(' '));

console.log('\nLedger (cr):');
for (const [k, v] of Object.entries(sim.ledger.in)) console.log(`  + ${k.padEnd(32)} ${v.toLocaleString('en').padStart(12)}`);
for (const [k, v] of Object.entries(sim.ledger.out)) console.log(`  - ${k.padEnd(32)} ${v.toLocaleString('en').padStart(12)}`);
console.log(`  untracked: ${sim.ledger.untracked}`);

console.log('\nLast events:');
for (const e of sim.events.slice(-20)) console.log(`  d${Math.floor(e.t / 1440)} ${String(Math.floor(e.t / 60) % 24).padStart(2, '0')}:${String(e.t % 60).padStart(2, '0')}  ${e.text}`);

if (process.argv.includes('--check')) {
  const a = hash(sim);
  const b = hash(runDays(createSim(seed), days));
  const half = createSim(seed); runDays(half, Math.floor(days / 2));
  const resumed = restore(snapshot(half)); runDays(resumed, days - Math.floor(days / 2));
  console.log(`\nDeterminism: rerun ${a === b ? 'OK' : 'MISMATCH'} (${a}), save/restore mid-run ${hash(resumed) === a ? 'OK' : 'MISMATCH'}`);
  // Player actions: the same visit replayed, and saved and restored after the visit, must match.
  const visit = (s) => { act(s, 'listen'); act(s, 'deliver', { good: 'water', qty: 500 }); return s; };
  const p1 = createSim(seed); runDays(p1, Math.floor(days / 2)); visit(p1); runDays(p1, days - Math.floor(days / 2));
  const p2 = createSim(seed); runDays(p2, Math.floor(days / 2)); visit(p2);
  const p3 = restore(snapshot(p2)); runDays(p3, days - Math.floor(days / 2));
  console.log(`Player visit: replay ${hash(p1) === hash(p3) ? 'OK' : 'MISMATCH'}, changes the run ${hash(p1) !== a ? 'yes' : 'no'}`);
}
