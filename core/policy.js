// The station's management decisions. These work on totals (stocks, head counts),
// so the full sim and the small model make exactly the same calls.

import * as R from './rules.js';

export function flow(books, dir, cause, amount) {
  const book = books.ledger[dir];
  book[cause] = (book[cause] ?? 0) + amount;
}

// Selling and buying when a tender docks. T is the resolved station (rules.resolveStation).
export function trade(stocks, books, fuelPrice, T, pop = 0) {
  const sold = {};
  let income = 0;
  for (const [k, keep] of Object.entries(T.sell)) {
    const qty = Math.max(0, Math.floor(stocks[k] - keep));
    const price = k === 'fuel' ? fuelPrice : R.SELL[k];
    stocks[k] -= qty; sold[k] = qty;
    income += qty * price;
    books.credits += qty * price;
    flow(books, 'in', `${k} sales`, qty * price);
  }
  const load = {}, short = [];
  for (const k of T.orderPriority) {
    let [target, max] = T.order[k];
    if (k === 'water' && !T.rooms.ice) target = Math.max(target, Math.min(R.START.caps.water, pop * R.IMPORT_WATER_PER_HEAD * R.IMPORT_WATER_DAYS));
    let qty = Math.floor(Math.min(max, Math.max(0, target - stocks[k])));
    const afford = Math.floor(Math.max(0, books.credits - R.CREDIT_BUFFER) / R.BUY[k]);
    if (qty > afford) { short.push(k); qty = afford; }
    if (qty <= 0) continue;
    books.credits -= qty * R.BUY[k];
    flow(books, 'out', `${k} bought`, qty * R.BUY[k]);
    load[k] = qty;
  }
  return { income, sold, load, short };
}

// How many days each critical stock would last at the current headcount.
export function cover(stocks, pop) {
  const p = Math.max(1, pop);
  return { o2: stocks.o2 / p, food: stocks.food / (3 * p), water: stocks.water / (6 * p) };
}

// Morale penalty from fear: running out of air, food or water, and recent deaths.
export function worry(stocks, pop, recentDeaths) {
  const c = cover(stocks, pop);
  let w = 0;
  if (c.o2 < 1) w += 400; else if (c.o2 < 2) w += 250;
  if (c.food < 2) w += 150;
  if (c.water < 1.5) w += 150;
  w += Math.min(recentDeaths, 3) * 120;
  return w;
}

// Will the administrator take newcomers? Only with free bunks, decent morale and
// enough air, food and water in the tanks to keep them.
export function admitting(stocks, pop, morale) {
  const c = cover(stocks, pop);
  return morale > R.ARRIVE_MIN_MORALE && c.o2 >= R.ADMIT_COVER.o2 && c.food >= R.ADMIT_COVER.food && c.water >= R.ADMIT_COVER.water;
}

// Is the station in a crisis frightening enough that people flee on any ship?
export function inCrisis(stocks, pop) {
  const c = cover(stocks, pop);
  return c.o2 < 1.5 || stocks.food < 1 || c.water < 0.7;
}

// The seam is worked out: the Collective orders an evacuation. An ice station holds
// on until its water runs low; a mine or refinery with nothing left to sell goes at once.
export function evacuating(stocks, pop, T) {
  if (!T.deposit) return false;
  if (stocks.deposit > 0) return false;
  return T.extract === 'ice' ? cover(stocks, pop).water < 5 : true;
}

// The administrator's daily roster: move people into whatever the station is
// short of. Returns a list of [fromJob, toJob] moves (at most two a day).
const DONORS = [['none', 0], ['admin', 1], ['store', 1], ['galley', 2], ['dock', 2], ['med', 2]];

// Crews the station needs to feed, water and air its people, from the fixed rates
// and a planning assumption of how many minutes a worker puts in a day.
export function plannedCrew(pop, T) {
  const per = (rate) => R.PLAN_MINUTES * rate;
  const has = (t) => (T.rooms[t] ?? 0) > 0;
  const hydro = has('hydro') ? Math.ceil((pop * R.PLAN_FOOD_PER_HEAD * T.foodSelf) / per(R.RATE.hydro.food)) : 0;
  const life = Math.ceil(pop / per(R.RATE.life.o2));
  const plan = { hydro, life };
  if (has('ice')) {
    const water = pop * R.PLAN_DRINK_PER_HEAD + hydro * per(-R.RATE.hydro.water) + life * per(-R.RATE.life.water);
    plan.ice = Math.ceil(water / per(R.RATE.ice.water));
  }
  return plan;
}

export function rosterMoves(staff, stocks, pop, condByType, targets, T) {
  const s = { ...staff };
  const plan = plannedCrew(pop, T);
  targets = { ...targets };
  for (const [job, n] of Object.entries(plan)) targets[job] = Math.max(targets[job] ?? 0, n);
  const has = (t) => (T.rooms[t] ?? 0) > 0;
  const moves = [];
  for (let k = 0; k < 2; k++) {
    const c = cover(stocks, pop);
    const minCond = Math.min(...R.WEARS.filter(has).map((t) => condByType[t]));
    const need = [
      ['life', c.o2 < 3 ? (3 - c.o2) * 3 : 0],
      ['hydro', has('hydro') && c.food < 4 ? (4 - c.food) * 1.5 : 0],
      ['ice', has('ice') && c.water < 3 ? (3 - c.water) * 2 : 0],
      ['eng', minCond < 600 && stocks.parts > 5 ? (600 - minCond) / 100 : 0],
    ];
    for (const [job, target] of Object.entries(targets)) {
      const gap = target - (s[job] ?? 0);
      if (gap > 0) {
        const e = need.find((x) => x[0] === job);
        if (e) e[1] += 0.5 * gap; else need.push([job, 0.5 * gap]);
      }
    }
    need.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const [to, score] = need[0];
    if (score < 0.4) break;
    const urgent = new Set(need.filter((x) => x[1] >= 0.4).map((x) => x[0]));
    const donor = DONORS.find(([job, keep]) => job !== to && !urgent.has(job) && (s[job] ?? 0) > keep);
    if (!donor) break;
    s[donor[0]]--; s[to] = (s[to] ?? 0) + 1;
    moves.push([donor[0], to]);
  }
  return moves;
}
