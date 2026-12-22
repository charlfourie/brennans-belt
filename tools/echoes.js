// Do echoes work? Three experiments on core/echo.js, each run on many seeds with a
// branch where the player never came and placebo branches that measure plain chaos.
//
//   last    does what people feel about the player outlast the random drift?
//   chain   when it turns into an event, what does the event itself change?
//   word    how far does it travel, and how few witnesses are enough?
//   edge    does it decide whether a struggling station lives?
//   tune    does any of it depend on the exact numbers in ECHO?
//
//   node tools/echoes.js last|chain|word|edge|tune [--seeds 1-20] [--part 0/2] --json out.json

import { writeFileSync } from 'node:fs';
import { createSim, step, runDays, snapshot, restore, DAY } from '../core/sim.js';
import { act } from '../core/actions.js';
import { reputation, welcome } from '../core/echo.js';
import { worry } from '../core/policy.js';
import { SCENARIOS } from '../core/rules.js';

const argv = process.argv, exp = argv[2];
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i > 0 ? argv[i + 1] : d; };
const [s0, s1] = opt('seeds', '1-20').split('-').map(Number);
const [part, parts] = opt('part', '0/1').split('/').map(Number);
const seeds = Array.from({ length: s1 - s0 + 1 }, (_, i) => s0 + i).filter((s) => s % parts === part);
const FORK = 10 * DAY + 18 * 60;
const ALL = { feel: true, gossip: true, events: true };
const here = (c) => c.alive && !c.gone;

// 'edge': a mine with too few engineers, visited at the first sign of fear after day 3.
function forkEdge(seed) {
  const sim = createSim(seed, { type: 'mine', ...SCENARIOS.neglect });
  while (sim.tick < 40 * DAY) {
    step(sim);
    if (sim.tick > 3 * DAY && sim.tick % 60 === 0) {
      const pop = sim.colonists.filter(here).length;
      if (!pop) return null;
      if (worry(sim.stocks, pop, sim.recentDeaths.length) > 0) return snapshot(sim);
    }
  }
  return null;
}
function fork(seed) { const sim = createSim(seed); while (sim.tick < FORK) step(sim); return snapshot(sim); }

function branch(snap, { echo = null, action = null, args = {}, days = 60, placebo = null }) {
  const sim = restore(snap);
  if (echo) sim.opts.echo = echo;
  const met = sim.colonists.length;
  if (action) act(sim, action, args);
  if (placebo !== null) { const c = sim.colonists.filter(here)[placebo]; c.needs.full = Math.max(0, c.needs.full - 1); }
  const start = { ...sim.counters };
  const d = { morale: [], pop: [], known: [], hearsay: [], never: [], work: [], mean: [] };
  for (let k = 0; k < days; k++) {
    runDays(sim, 1);
    const h = sim.history.at(-1), r = reputation(sim);
    d.morale.push(h.morale); d.pop.push(h.pop);
    d.known.push(r.known / Math.max(1, r.crew)); d.hearsay.push(r.hearsay / Math.max(1, r.crew));
    d.never.push(sim.colonists.filter((c) => here(c) && c.id >= met && Math.abs(sim.player?.opinions?.[c.id]?.v ?? 0) >= 2).length);
    d.mean.push(+r.mean.toFixed(2));
    d.work.push(Math.round(Object.values(h.d.workMin).reduce((a, b) => a + b, 0)));
  }
  return { d, left: sim.counters.left - start.left, deaths: sim.counters.deaths - start.deaths, friendships: sim.counters.friendships - start.friendships, rivalries: sim.counters.rivalries - start.rivalries,
    echoes: sim.player?.echoes ?? [], welcome: welcome(sim), hops: reputation(sim).hops };
}

const out = [];
const t0 = Date.now();
for (const seed of seeds) {
  const snap = exp === 'edge' ? forkEdge(seed) : fork(seed);
  if (!snap) continue;
  const add = (name, cfg) => out.push({ seed, name, ...branch(snap, cfg) });
  if (exp === 'last') {
    add('none', {});
    for (let i = 0; i < 3; i++) add(`placebo${i}`, { placebo: i });
    for (const a of ['listen', 'divert']) {
      add(`${a}/off`, { action: a });
      add(`${a}/feel`, { action: a, echo: { feel: true } });
      add(`${a}/feel+gossip`, { action: a, echo: { feel: true, gossip: true } });
      add(`${a}/all`, { action: a, echo: ALL });
    }
  } else if (exp === 'chain') {
    // Same visit, same feelings; only whether people act on them differs. spend0: events don't use feeling up.
    for (const a of ['divert', 'deliver']) {
      add(`${a}/quiet`, { action: a, echo: { feel: true, gossip: true } });
      add(`${a}/events`, { action: a, echo: ALL });
      add(`${a}/spend0`, { action: a, echo: { ...ALL, tune: { SPEND: 0 } } });
    }
  } else if (exp === 'word') {
    for (const seen of [1, 2, 4, 6, 8, 12, 16, 24, 32]) for (const gossip of [false, true]) {
      add(`${seen}/${gossip ? 'gossip' : 'silent'}`, { action: 'divert', args: { seen }, echo: { feel: true, gossip, events: true }, days: 30 });
    }
  } else if (exp === 'edge') {
    add('none', { days: 40 });
    for (let i = 0; i < 2; i++) add(`placebo${i}`, { placebo: i, days: 40 });
    for (const a of ['listen', 'deliver', 'divert']) {
      const args = a === 'deliver' ? { good: 'food', qty: 600 } : {};
      add(`${a}/off`, { action: a, args, days: 40 });
      add(`${a}/all`, { action: a, args, echo: ALL, days: 40 });
    }
  } else if (exp === 'tune') {
    add('none', {});
    for (const [n, tune] of Object.entries({ asis: {}, 'morale/2': { MORALE: 0.6 }, 'morale*2': { MORALE: 2.4 }, 'trust/2': { TRUST: { friends: 0.25, '': 0.1, rivals: 0 } }, 'trust/10': { TRUST: { friends: 0.05, '': 0.02, rivals: 0 } }, 'fade/2': { HALF_LIFE: 15 }, 'fade*2': { HALF_LIFE: 60 }, 'threshold*2': { SHARE_WALKOUT: 0.4 } })) {
      add(n, { action: 'divert', echo: { ...ALL, tune } });
    }
  }
  console.error(`${exp} seed ${seed}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
writeFileSync(opt('json', `/tmp/${exp}-${part}.json`), JSON.stringify(out));
