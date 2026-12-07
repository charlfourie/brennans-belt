// What difference does the player make? Run the same station twice from the same
// moment, once without the player and once with one action, and compare: the
// station's numbers, who is still here, who is friends with whom, and what people
// are doing hour by hour.
//
// A placebo branch (one point of hunger on one person) runs alongside. The sim is
// chaotic, so any change at all eventually reshuffles the details; the placebo
// shows how much of a difference is just that reshuffling, and how much is the
// action itself.
//
//   node tools/impact.js [--type ice] [--scenario baseline] [--seeds 1-8]
//                        [--day 10] [--after 40] [--actions treat,deliver,...]
//                        [--when day|crisis|shortage] [--md out.md] [--json out.json]
//
// An action can carry arguments: --actions treat,deliver:good=water:qty=1500,recruit:n=8

import { writeFileSync } from 'node:fs';
import { createSim, step, snapshot, restore, DAY } from '../core/sim.js';
import { act, ACTION_NAMES, remembered } from '../core/actions.js';
import { worry } from '../core/policy.js';
import { SCENARIOS } from '../core/rules.js';

const argv = process.argv;
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i > 0 ? argv[i + 1] : def; };
const type = opt('type', 'ice');
const scenario = opt('scenario', 'baseline');
const [s0, s1] = opt('seeds', '1-8').split('-').map(Number);
const seeds = Array.from({ length: (s1 ?? s0) - s0 + 1 }, (_, i) => s0 + i);
const forkDay = Number(opt('day', 10));
const after = Number(opt('after', 40));
const when = opt('when', 'day');
const actions = opt('actions', ACTION_NAMES.filter((a) => a !== 'placebo').join(',')).split(',');
const CHECK = [1, 7, 30, after].filter((d, i, a) => d <= after && a.indexOf(d) === i);

const here = (c) => c.alive && !c.gone;
const statusOf = (c) => (!c ? 'none' : !c.alive ? 'dead' : c.gone ? 'gone' : 'here');

// Run up to the moment the player arrives.
function prefix(seed) {
  const sim = createSim(seed, { type, ...SCENARIOS[scenario] });
  const at = forkDay * DAY + 18 * 60; // evening, when a tender would dock
  if (when === 'day') { while (sim.tick < at) step(sim); return sim; }
  // 'crisis': the first hour after day 3 when people are afraid (low cover or a recent death).
  // 'shortage': the first hour after day 3 when food, water or air is actually running out.
  const limit = at + 30 * DAY;
  while (sim.tick < limit) {
    step(sim);
    if (sim.tick > 3 * DAY && sim.tick % 60 === 0) {
      const pop = sim.colonists.filter(here).length;
      if (!pop) return null;
      const s = sim.stocks;
      if (when === 'crisis' && worry(s, pop, sim.recentDeaths.length) > 0) return sim;
      if (when === 'shortage' && (s.food < 50 || s.water < 80 || s.o2 < 60)) return sim;
    }
  }
  return null;
}

// Run a branch for `after` days, recording what people do each hour on checkpoint days.
function branch(snap, nOrig, action) {
  const sim = restore(snap);
  const start = sim.tick;
  let result = '';
  // 'deliver:good=water:qty=1500' -> act(sim, 'deliver', { good: 'water', qty: 1500 })
  // 'repair:every=5' repeats the action every five days (a regular run).
  let name = null, args = {}, every = 0;
  if (action) {
    const [n, ...kv] = action.split(':');
    name = n;
    args = Object.fromEntries(kv.map((p) => { const [k, v] = p.split('='); return [k, isNaN(+v) ? v : +v]; }));
    every = args.every ?? 0; delete args.every;
    result = act(sim, name, args);
  }
  const routines = {};
  const end = start + after * DAY;
  while (sim.tick < end) {
    if (every && sim.tick > start && (sim.tick - start) % (every * DAY) === 0) act(sim, name, args);
    const t = sim.tick - start;
    const k = Math.floor(t / DAY) + 1; // day after the fork, 1-based
    if (CHECK.includes(k) && t % 60 === 0) {
      (routines[k] ??= []).push(sim.colonists.slice(0, nOrig).map((c) => (here(c) ? (c.moving ? 'walk' : c.act?.type ?? '-') : statusOf(c))));
    }
    step(sim);
  }
  const hist = sim.history.filter((h) => h.day * DAY > start);
  const orig = sim.colonists.slice(0, nOrig);
  const pairs = new Set();
  for (const c of orig) for (const f of c.friends) if (f < nOrig && f > c.id) pairs.add(`${c.id}-${f}`);
  const last = hist[hist.length - 1];
  const pop = sim.colonists.filter(here).length;
  const mem = remembered(sim);
  return {
    sim, result, routines, pairs,
    fates: orig.map(statusOf),
    pop, deaths: last.deaths, left: last.left, arrived: last.arrived, shortHours: last.shortHours,
    morale: hist.reduce((a, h) => a + h.morale, 0) / hist.length,
    credits: last.credits,
    dark: hist.find((h) => h.pop === 0)?.day ?? null,
    memory: { here: mem.filter((m) => m.status === 'here').length, gone: mem.filter((m) => m.status === 'gone').length, dead: mem.filter((m) => m.status === 'dead').length },
  };
}

// How far one branch has moved from the run without the player.
function compare(base, b) {
  const routine = {};
  for (const k of CHECK) {
    let diff = 0, n = 0;
    const A = base.routines[k], B = b.routines[k];
    for (let h = 0; h < A.length; h++) for (let i = 0; i < A[h].length; i++) { n++; if (A[h][i] !== B[h][i]) diff++; }
    routine[k] = n ? diff / n : 0;
  }
  let fateChanged = 0, saved = 0, lost = 0;
  base.fates.forEach((f, i) => {
    if (f === b.fates[i]) return;
    fateChanged++;
    if (b.fates[i] === 'here') saved++; else if (f === 'here') lost++;
  });
  const union = new Set([...base.pairs, ...b.pairs]);
  let shared = 0; for (const p of base.pairs) if (b.pairs.has(p)) shared++;
  return {
    routine, fateChanged, netHere: saved - lost,
    friendsChanged: union.size ? 1 - shared / union.size : 0,
    pop: b.pop - base.pop, deaths: b.deaths - base.deaths, left: b.left - base.left, arrived: b.arrived - base.arrived,
    shortHours: b.shortHours - base.shortHours, morale: b.morale - base.morale, credits: b.credits - base.credits,
    dark: [base.dark, b.dark],
    memory: b.memory, result: b.result,
  };
}

const t0 = Date.now();
const rows = {}; // action -> per-seed comparisons
const used = [];
for (const seed of seeds) {
  const sim = prefix(seed);
  if (!sim) { console.error(`seed ${seed}: no ${when} within 30 days of day ${forkDay}, skipped`); continue; }
  used.push({ seed, day: +(sim.tick / DAY).toFixed(2) });
  const nOrig = sim.colonists.length;
  const snap = snapshot(sim);
  const base = branch(snap, nOrig, null);
  for (const a of ['placebo', ...actions]) {
    (rows[a] ??= []).push({ seed, ...compare(base, branch(snap, nOrig, a)) });
  }
  console.error(`seed ${seed}: forked on day ${used.at(-1).day}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

// ---------- report ----------
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const f1 = (v) => (v > 0 ? '+' : '') + v.toFixed(1);
const pct = (v) => `${Math.round(v * 100)}%`;

const lines = [];
lines.push(`${type} station, scenario ${scenario}, seeds ${seeds[0]}–${seeds.at(-1)} (${used.length} used), player arrives ${when === 'crisis' ? 'at the first sign of fear after day 3' : when === 'shortage' ? 'when food, water or air first runs short after day 3' : `on day ${forkDay} at 18:00`}, compared over ${after} days.`);
lines.push('');
lines.push(`Routine change = share of person-hours where someone is doing something different from the run without the player, on day ${CHECK.join(' / ')} after the visit.`);
lines.push('');
lines.push('| Action | Routine change | Fates changed | Net still here | Friendships changed | Δ pop | Δ deaths | Δ left | Δ shortage h | Δ morale | Remember the player (here / gone / dead) |');
lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
for (const [a, r] of Object.entries(rows)) {
  lines.push(`| ${a} | ${CHECK.map((k) => pct(mean(r.map((x) => x.routine[k])))).join(' / ')} | ${mean(r.map((x) => x.fateChanged)).toFixed(1)} | ${f1(mean(r.map((x) => x.netHere)))} | ${pct(mean(r.map((x) => x.friendsChanged)))} | ${f1(mean(r.map((x) => x.pop)))} | ${f1(mean(r.map((x) => x.deaths)))} | ${f1(mean(r.map((x) => x.left)))} | ${f1(mean(r.map((x) => x.shortHours)))} | ${f1(mean(r.map((x) => x.morale)))} | ${a === 'placebo' ? '–' : `${mean(r.map((x) => x.memory.here)).toFixed(0)} / ${mean(r.map((x) => x.memory.gone)).toFixed(0)} / ${mean(r.map((x) => x.memory.dead)).toFixed(0)}`} |`);
}
lines.push('');
lines.push('Per seed, Δ pop at the end (action vs no player):');
lines.push('');
lines.push(`| Action | ${used.map((u) => `s${u.seed}`).join(' | ')} |`);
lines.push(`|---|${used.map(() => '---').join('|')}|`);
for (const [a, r] of Object.entries(rows)) lines.push(`| ${a} | ${r.map((x) => f1(x.pop).replace('.0', '')).join(' | ')} |`);
const darks = Object.entries(rows).flatMap(([a, r]) => r.filter((x) => x.dark[0] !== x.dark[1]).map((x) => `${a} on seed ${x.seed}: dark on day ${x.dark[0] ?? '–'} without the player, ${x.dark[1] ?? '–'} with`));
if (darks.length) { lines.push(''); lines.push('Stations going dark:'); for (const d of darks) lines.push(`- ${d}`); }
lines.push('');
lines.push(`_${((Date.now() - t0) / 1000).toFixed(0)} s._`);

const md = lines.join('\n');
console.log(md);
const mdOut = opt('md'), jsonOut = opt('json');
if (mdOut) writeFileSync(mdOut, md + '\n');
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ type, scenario, when, forkDay, after, used, rows: Object.fromEntries(Object.entries(rows).map(([a, r]) => [a, r.map(({ seed, routine, fateChanged, netHere, friendsChanged, pop, deaths, left, arrived, shortHours, morale, credits, dark, memory, result }) => ({ seed, routine, fateChanged, netHere, friendsChanged, pop, deaths, left, arrived, shortHours, morale, credits, dark, memory, result }))])) }, null, 1));
