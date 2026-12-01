// The small station model: the same station with groups instead of people,
// ticking once a day. Fixed rules come from rules.js and policy.js (shared with
// the full sim); behaviour comes from PARAMS, fitted by tools/distill.js.
//
// State is a few dozen numbers, so every station in a galaxy can run one.

import { Rng } from './rng.js';
import * as R from './rules.js';
import { trade, worry, rosterMoves, inCrisis, evacuating, flow } from './policy.js';
import { PARAMS as P } from './coarse-params.js';

const DAY = R.DAY;
const clamp = (v, lo = 0, hi = 1000) => (v < lo ? lo : v > hi ? hi : v);
const dot = (beta, x) => beta.reduce((a, b, i) => a + b * x[i], 0);
const table = (t, x) => t.values[Math.max(0, Math.min(t.values.length - 1, Math.round((x - t.lo) / t.step)))];
const BUNKS = R.ROOMS.hab * R.BUNKS_PER_HAB;
const WEAR_ROOMS = R.WEARS.flatMap((t) => Array(R.ROOMS[t]).fill(t));
const STRIKE_ROOMS = Object.entries(R.ROOMS).filter(([t]) => !['hab', 'dock'].includes(t)).flatMap(([t, n]) => Array(n).fill(t));

export function createCoarse(seed = 1, opts = {}) {
  const rng = new Rng(seed ^ 0x5eed);
  const pop = Math.min(opts.pop ?? R.START.pop, BUNKS);
  const targets = opts.jobs ?? R.JOBS;
  const staff = { none: 0 };
  let assigned = 0;
  for (const [job, n] of Object.entries(targets)) { const k = Math.min(n, pop - assigned); staff[job] = k; assigned += k; }
  staff.none = pop - assigned;
  const st = {
    seed, rng, tick: 0, opts: { shipGap: 1, incidentRate: 1, fuelPrice: R.SELL.fuel, iceYield: 1, ...opts }, targets,
    staff, morale: P.start.morale, health: P.start.health, friends: 0, rivals: 0,
    stocks: { ...R.START.stocks, belt: opts.belt ?? R.START.stocks.belt }, caps: { ...R.START.caps },
    credits: opts.credits ?? R.START.credits, colMoney: pop * 425,
    cond: Object.fromEntries(R.WEARS.map((t) => [t, 1000])),
    mods: {}, nextShip: R.START.firstShip, flags: {}, recentDeaths: [],
    counters: { deaths: 0, left: 0, arrived: 0, shortHours: 0, ships: 0 },
    ledger: { in: {}, out: {}, untracked: 0, supply: 0 }, history: [], events: [],
  };
  st.ledger.supply = st.credits + st.colMoney;
  return st;
}

export const population = (st) => Object.values(st.staff).reduce((a, b) => a + b, 0);

function log(st, text, kind = 'info') {
  st.events.push({ t: st.tick, text, kind });
  if (st.events.length > 200) st.events.shift();
}

// Remove n people from random jobs (deaths, departures).
function remove(st, n) {
  for (let i = 0; i < n; i++) {
    const pop = population(st); if (!pop) return;
    let k = st.rng.int(pop);
    for (const j of Object.keys(st.staff)) { if (k < st.staff[j]) { st.staff[j]--; break; } k -= st.staff[j]; }
  }
}

function neediestJob(st) {
  let best = 'hydro', gap = -Infinity;
  for (const [job, n] of Object.entries(st.targets)) { const g = n - (st.staff[job] ?? 0); if (g > gap) { gap = g; best = job; } }
  return best;
}

function incident(st, at) {
  const { rng, cond } = st;
  const roll = rng.int(100), I = R.INCIDENTS;
  const knock = (t, to) => { if (R.WEARS.includes(t) && to < cond[t]) cond[t] -= (cond[t] - to) / R.ROOMS[t]; };
  if (roll < I.breakdown) { knock(rng.pick(WEAR_ROOMS), rng.range(150, 400)); log(st, 'Equipment failure', 'warn'); }
  else if (roll < I.thinSeam) st.mods.ice = { x: 0.55, until: at + rng.range(3, 7) * DAY };
  else if (roll < I.fever) st.health = clamp(st.health - P.feverDrop);
  else if (roll < I.strike) { knock(rng.pick(STRIKE_ROOMS), 80); st.health = clamp(st.health - P.feverDrop * 0.3); }
  else if (roll < I.richPocket) st.mods.ice = { x: 1.5, until: at + rng.range(2, 5) * DAY };
  else st.nextShip += rng.range(1, 3) * DAY;
}

function shipCalls(st, end) {
  const { rng } = st;
  while (st.nextShip < end) {
    const at = st.nextShip;
    st.counters.ships++;
    const { load } = trade(st.stocks, st, st.opts.fuelPrice);
    for (const [k, q] of Object.entries(load)) st.stocks[k] = Math.min(st.caps[k], st.stocks[k] + q);
    // Departure: some leave, newcomers may arrive.
    const pop = population(st);
    const crisis = inCrisis(st.stocks, pop);
    const evac = pop > 0 && (st.flags.evac ||= evacuating(st.stocks, pop));
    const frac = table(crisis ? P.leaveCrisis : P.leave, st.morale);
    let leavers = 0;
    if (evac) leavers = Math.min(pop, R.EVAC_BERTHS);
    else for (let i = 0; i < pop; i++) if (rng.chance(frac)) leavers++;
    if (leavers) {
      const money = Math.round((st.colMoney / pop) * leavers);
      st.colMoney -= money; flow(st, 'out', 'savings leaving with emigrants', money);
      remove(st, leavers); st.counters.left += leavers;
      log(st, `${leavers} left on the tender`, 'warn');
    }
    const free = BUNKS - population(st);
    if (!evac && free > 0 && st.morale > R.ARRIVE_MIN_MORALE) {
      const n = Math.min(free, rng.range(0, 3));
      for (let i = 0; i < n; i++) {
        const job = neediestJob(st); st.staff[job] = (st.staff[job] ?? 0) + 1;
        const m = rng.range(100, 300); st.colMoney += m; flow(st, 'in', 'savings arriving with newcomers', m);
      }
      st.counters.arrived += n;
    }
    const late = rng.chance(R.SHIP_LATE_CHANCE) ? rng.range(...R.SHIP_LATE_DAYS) * DAY : 0;
    st.nextShip = at + R.SHIP_MIN_STAY + Math.round((rng.range(...R.SHIP_GAP_DAYS) * DAY + rng.range(-180, 180) + late) * st.opts.shipGap);
  }
}

export function stepDay(st) {
  const { rng, stocks, caps, cond } = st;
  const start = st.tick, end = start + DAY;
  const day = end / DAY;

  // Incidents, checked hourly as on the full station.
  for (let h = 0; h < 24; h++) {
    const at = start + h * 60;
    if (at > DAY && rng.chance(R.INCIDENT_CHANCE * st.opts.incidentRate)) incident(st, at);
  }

  // Work done today.
  const work = {};
  for (const [j, n] of Object.entries(st.staff)) {
    if (j === 'none' || !n) continue;
    const [a, b] = P.attendance[j] ?? [360, 0];
    work[j] = n * Math.max(0, a + b * st.morale / 1000);
  }
  const eff = (t) => (work[t] ?? 0) * Math.max(cond[t], R.COND_FLOOR) / 1000;

  // Machines: ice first, then life support, then the farms (only above the water reserve).
  const m = st.mods.ice;
  const iceFrac = m && m.until > start ? Math.min(1, (m.until - start) / DAY) : 0;
  const iceMult = (1 + ((m ? m.x : 1) - 1) * iceFrac) * st.opts.iceYield;
  if (stocks.belt > 0) {
    const w = Math.min(eff('ice') * R.RATE.ice.water * iceMult, stocks.belt);
    stocks.belt -= w; stocks.water += w;
  }
  {
    const e = Math.min(eff('life'), stocks.water / -R.RATE.life.water);
    stocks.water += R.RATE.life.water * e;
    stocks.o2 += R.RATE.life.o2 * e;
    stocks.fuel += R.RATE.life.fuel * e;
  }
  st.rationing = stocks.water < R.HYDRO_WATER_RESERVE;
  if (!st.rationing) {
    const e = Math.min(eff('hydro'), (stocks.water - R.HYDRO_WATER_RESERVE) / -R.RATE.hydro.water);
    stocks.water += R.RATE.hydro.water * e;
    stocks.food += R.RATE.hydro.food * e;
  }

  // People eat, drink and breathe.
  const pop = population(st);
  const out = {};
  for (const [k, per] of [['o2', 1], ['food', P.perCapita.food], ['water', P.perCapita.drink]]) {
    const need = pop * per;
    const got = Math.min(need, stocks[k]);
    stocks[k] -= got;
    out[k] = need > 0 ? 24 * (1 - got / need) : 0;
  }
  // Tanks overflow only after the day's use (production and use run side by side).
  for (const k of ['food', 'water', 'o2', 'fuel']) stocks[k] = Math.min(caps[k], stocks[k]);
  if (stocks.food < 50 || stocks.water < 80 || stocks.o2 < 60) st.counters.shortHours += 24;

  // Wear and repairs.
  for (const t of R.WEARS) cond[t] = Math.max(0, cond[t] - R.WEAR_PER_MIN * DAY);
  let fix = stocks.parts > 0 ? Math.min((work.eng ?? 0) * R.FIX_PER_MIN, stocks.parts / R.PARTS_PER_POINT) : 0;
  const urgent = { ice: stocks.water < 800 ? 0.5 : 1, life: stocks.o2 < 200 ? 0.5 : 1, hydro: stocks.food < 400 ? 0.6 : 1 };
  while (fix > 1) {
    const t = R.WEARS.reduce((a, b) => (cond[b] * (urgent[b] ?? 1) < cond[a] * (urgent[a] ?? 1) ? b : a));
    if (cond[t] >= 1000) break;
    const pts = Math.min(fix, 20 * R.ROOMS[t], (1000 - cond[t]) * R.ROOMS[t]);
    cond[t] += pts / R.ROOMS[t]; fix -= pts; stocks.parts = Math.max(0, stocks.parts - pts * R.PARTS_PER_POINT);
  }

  // Spending at the galley and the bar.
  const spend = Math.min(st.colMoney, pop * (P.perCapita.meals * (1 - out.food / 24) * R.MEAL + P.perCapita.tabs * R.TAB));
  st.colMoney -= spend; st.credits += spend;

  // Tenders.
  shipCalls(st, end);
  const popNow = population(st);
  const evac = popNow > 0 && (st.flags.evac ||= evacuating(stocks, popNow));
  if (popNow > 0 && (evac || stocks.water < 200 || stocks.food < 80 || stocks.o2 < 80)) {
    if (st.nextShip - end > DAY / 2 && end - (st.flags.reliefAt ?? -1e9) > (evac ? R.EVAC_RELIEF_DAYS : R.RELIEF_GAP_DAYS) * DAY) {
      st.flags.reliefAt = end; st.nextShip = end + rng.range(8, 16) * 60;
    }
  }

  // Health and deaths.
  st.health = clamp(dot(P.health, [1, st.health, out.o2, out.water, out.food]));
  let dead = 0;
  const pShort = table(P.shortageDeaths, st.health);
  const p2 = population(st);
  for (let i = 0; i < p2; i++) if (rng.chance(pShort + P.naturalDeathRate)) dead++;
  if (dead) {
    const estate = Math.round((st.colMoney / p2) * dead);
    st.colMoney -= estate; st.credits += estate;
    remove(st, dead); st.counters.deaths += dead;
    for (let i = 0; i < dead; i++) st.recentDeaths.push(end);
  }
  while (st.recentDeaths.length && end - st.recentDeaths[0] > 3 * DAY) st.recentDeaths.shift();

  // The administrator's roster, wages, and the Collective.
  const p3 = population(st);
  for (const [from, to] of rosterMoves(st.staff, stocks, p3, cond, st.targets)) { st.staff[from]--; st.staff[to] = (st.staff[to] ?? 0) + 1; }
  const payroll = p3 - st.staff.none;
  let late = 0;
  if (st.credits >= payroll * R.WAGE) { st.credits -= payroll * R.WAGE; st.colMoney += payroll * R.WAGE; } else late = 1;
  if (st.credits < R.SUBSIDY_BELOW && day - (st.flags.subsidyDay ?? -99) >= R.SUBSIDY_GAP_DAYS) {
    st.flags.subsidyDay = day; st.credits += R.SUBSIDY; flow(st, 'in', 'Collective subsidy', R.SUBSIDY);
  }
  if (day % 7 === 0 && st.credits > R.LEVY_ABOVE) {
    const levy = Math.floor((st.credits - R.LEVY_ABOVE) * R.LEVY_SHARE);
    st.credits -= levy; flow(st, 'out', 'Collective levy', levy);
  }

  // Mood and relationships.
  st.friends = Math.max(0, dot(P.friends, [1, st.friends]));
  st.rivals = Math.max(0, dot(P.rivals, [1, st.rivals]));
  st.morale = p3 ? clamp(dot(P.morale, [1, st.morale, worry(stocks, p3, st.recentDeaths.length), late, st.health, st.friends, st.rivals])) : 0;

  // Books must balance.
  const ins = Object.values(st.ledger.in).reduce((a, b) => a + b, 0), outs = Object.values(st.ledger.out).reduce((a, b) => a + b, 0);
  st.ledger.untracked = Math.round(st.credits + st.colMoney - st.ledger.supply - (ins - outs));

  st.tick = end;
  const avgCond = R.WEARS.reduce((a, t) => a + cond[t] * R.ROOMS[t], 0) / WEAR_ROOMS.length;
  st.history.push({
    day, pop: p3, morale: Math.round(st.morale), health: Math.round(st.health),
    food: Math.round(stocks.food), water: Math.round(stocks.water), o2: Math.round(stocks.o2),
    parts: Math.round(stocks.parts), medicine: Math.round(stocks.medicine), credits: Math.round(st.credits),
    condition: Math.round(avgCond), ...st.counters,
  });
}

export function runCoarse(st, days) { for (let i = 0; i < days; i++) stepDay(st); return st; }

// Everything needed to resume a station later: a small plain object.
export function saveCoarse(st) {
  const { rng, history, events, ...rest } = st;
  return JSON.stringify({ ...rest, rng: rng.getState() });
}
export function loadCoarse(json) {
  const d = JSON.parse(json);
  const rng = new Rng(0); rng.setState(d.rng);
  return { ...d, rng, history: [], events: [] };
}
