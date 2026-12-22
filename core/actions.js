// What a visiting player can do to a station, and what the station remembers of it.
//
// The player is a passing ship's crew (in The Charted Dark, the tender Tern). Actions
// are applied between minutes, from outside the sim: act(sim, 'treat') then keep
// stepping. They never draw on the sim's random generator, so the only reason a
// run with an action differs from one without is what the action changed.
//
// Colonists forget quickly (eight memories). What the player did is kept separately,
// per person, in sim.player.ties: it survives the person's short memory, their
// leaving or their death, and it is what a later visit (or a family met at another
// station) can be built on. sim.player is part of the save.

import { log, JOB_LABEL } from './sim.js';
import { flow } from './policy.js';
import { witness } from './echo.js';
import * as R from './rules.js';

const clamp = (v, lo = 0, hi = 1000) => (v < lo ? lo : v > hi ? hi : v);
const living = (sim) => sim.colonists.filter((c) => c.alive && !c.gone);
const day = (sim) => Math.floor(sim.tick / R.DAY);

function remember(sim, c, text) {
  c.memory.unshift({ t: sim.tick, text });
  if (c.memory.length > 8) c.memory.pop();
}

function playerOf(sim) {
  sim.player ??= { name: 'Tern', visits: [], ties: {} };
  return sim.player;
}

// Record what the player did to one person. weight > 0 helped, < 0 harmed.
function tie(sim, c, what, weight) {
  const p = playerOf(sim);
  const t = (p.ties[c.id] ??= { name: c.name, helped: 0, harmed: 0, notes: [] });
  if (weight > 0) t.helped += weight; else t.harmed -= weight;
  t.notes.push({ day: day(sim), what });
  if (t.notes.length > 6) t.notes.shift();
  remember(sim, c, what);
  witness(sim, c, weight, p.visits.length);
}

// ---------- the actions ----------
// Each returns a short summary of what it did. All of them are deterministic.

const ACTIONS = {
  // Unload goods free of charge.
  deliver(sim, { good = 'medicine', qty = 40 } = {}) {
    const cap = sim.caps[good] ?? Infinity;
    const added = Math.max(0, Math.min(qty, cap - sim.stocks[good]));
    sim.stocks[good] += added;
    const word = good === 'o2' ? 'oxygen' : good;
    for (const c of living(sim)) tie(sim, c, `saw the ${playerOf(sim).name} unload ${word} at no charge`, 1);
    log(sim, `The ${playerOf(sim).name} docked and unloaded ${Math.round(added)} ${word}, no charge.`, 'ship');
    return `+${Math.round(added)} ${word}`;
  },

  // The player's engineer repairs the most worn modules, with the player's own parts.
  repair(sim, { modules = 3, to = 900 } = {}) {
    const worn = sim.station.rooms.filter((r) => R.WEARS.includes(r.type) && r.condition < to)
      .sort((a, b) => a.condition - b.condition || a.id - b.id).slice(0, modules);
    for (const r of worn) r.condition = to;
    const crew = new Set(worn.map((r) => r.type));
    for (const c of living(sim)) if (c.job === 'eng' || crew.has(c.job)) tie(sim, c, `watched the ${playerOf(sim).name}'s engineer fix ${worn.map((r) => r.name).join(', ')}`, 1);
    log(sim, `The ${playerOf(sim).name}'s engineer overhauled ${worn.map((r) => r.name).join(', ') || 'nothing'}.`, 'station');
    return `${worn.length} modules to ${to}`;
  },

  // The player's medic sees everyone who is unwell.
  treat(sim, { below = 750, to = 950 } = {}) {
    const sick = living(sim).filter((c) => c.needs.health < below);
    for (const c of sick) { c.needs.health = Math.max(c.needs.health, to); tie(sim, c, `was treated by the ${playerOf(sim).name}'s medic`, 2); }
    log(sim, `The ${playerOf(sim).name}'s medic saw ${sick.length} patient${sick.length === 1 ? '' : 's'}.`, 'station');
    return `${sick.length} treated`;
  },

  // Pay money into the station's books (covers late wages, or the next order).
  fund(sim, { amount = 15_000 } = {}) {
    sim.credits += amount;
    flow(sim, 'in', 'player gifts', amount);
    for (const c of living(sim)) if (c.job === 'admin') tie(sim, c, `took ${amount.toLocaleString('en')} cr from the ${playerOf(sim).name} for the books`, 1);
    log(sim, `The ${playerOf(sim).name} paid ${amount.toLocaleString('en')} cr into the station's books.`, 'station');
    return `+${amount} cr`;
  },

  // The crew spends an evening with the unhappiest people on the station.
  listen(sim, { n = 8 } = {}) {
    const low = living(sim).sort((a, b) => a.morale - b.morale || a.id - b.id).slice(0, n);
    for (const c of low) {
      c.morale = clamp(c.morale + 200); c.needs.social = clamp(c.needs.social + 300); c.lowDays = 0;
      tie(sim, c, `spent an evening talking with the ${playerOf(sim).name}'s crew`, 1);
    }
    log(sim, `The ${playerOf(sim).name}'s crew spent the evening in the commons with ${low.length} people.`, 'friend');
    return `${low.length} people`;
  },

  // Hire people away: the player takes the station's most diligent workers.
  recruit(sim, { n = 4 } = {}) {
    const best = living(sim).filter((c) => c.job !== 'none').sort((a, b) => b.p.c - a.p.c || a.id - b.id).slice(0, n);
    for (const c of best) {
      tie(sim, c, `signed on with the ${playerOf(sim).name}`, 1);
      c.gone = true; c.act = null; sim.counters.left++; sim.acc.left++;
      flow(sim, 'out', 'savings leaving with emigrants', c.money);
      for (const fid of c.friends) {
        const f = sim.colonists[fid];
        if (f.alive && !f.gone) tie(sim, f, `lost ${c.first} to the ${playerOf(sim).name}`, -1);
      }
    }
    log(sim, `${best.map((c) => `${c.name} (${JOB_LABEL[c.job].toLowerCase()})`).join(', ')} signed on with the ${playerOf(sim).name}.`, 'warn');
    return `${best.length} hired away`;
  },

  // Outbid the next tender for its cargo: it arrives days late.
  // With echoes on, the people who handle orders and cargo know who did it (`seen` caps how many).
  divert(sim, { days = 3, seen = Infinity } = {}) {
    if (sim.ship) return 'no effect (a tender is already docked)';
    sim.nextShip += days * R.DAY;
    if (sim.opts.echo) {
      const first = ['admin', 'store', 'dock'];
      const who = living(sim).sort((a, b) => (first.includes(b.job) - first.includes(a.job)) || a.id - b.id);
      const n = seen === Infinity ? who.filter((c) => first.includes(c.job)).length : seen;
      for (const c of who.slice(0, n)) tie(sim, c, `saw the ${playerOf(sim).name} buy up the station's cargo`, -2);
    }
    log(sim, `Word on the comms: the ${playerOf(sim).name} bought up the next tender's cargo. It will be ${days} days late.`, 'warn');
    return `next tender +${days} days`;
  },

  // A change too small to matter: one person is one point less full.
  // Used to measure how far a run drifts from noise alone.
  placebo(sim) {
    const c = living(sim)[0];
    if (c) c.needs.full = clamp(c.needs.full - 1);
    return 'one point of hunger';
  },
};

export const ACTION_NAMES = Object.keys(ACTIONS);

export function act(sim, name, args = {}) {
  const fn = ACTIONS[name];
  if (!fn) throw new Error(`unknown action ${name}`);
  const result = fn(sim, args);
  if (name !== 'placebo') playerOf(sim).visits.push({ day: day(sim), tick: sim.tick, action: name, args, result });
  return result;
}

// Who on the station still has a reason to remember the player.
export function remembered(sim) {
  const ties = sim.player?.ties ?? {};
  return Object.entries(ties).map(([id, t]) => {
    const c = sim.colonists[id];
    return { ...t, id: +id, status: !c.alive ? 'dead' : c.gone ? 'gone' : 'here', net: t.helped - t.harmed };
  });
}
