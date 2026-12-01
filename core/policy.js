// The station's management decisions. These work on totals (stocks, head counts),
// so the full sim and the small model make exactly the same calls.

import * as R from './rules.js';

export function flow(books, dir, cause, amount) {
  const book = books.ledger[dir];
  book[cause] = (book[cause] ?? 0) + amount;
}

// Selling and buying when a tender docks.
export function trade(stocks, books, fuelPrice) {
  const fuel = Math.floor(stocks.fuel);
  const water = Math.max(0, Math.floor(stocks.water - R.SELL_WATER_ABOVE));
  stocks.fuel -= fuel; stocks.water -= water;
  const income = fuel * fuelPrice + water * R.SELL.water;
  books.credits += income;
  flow(books, 'in', 'fuel sales', fuel * fuelPrice);
  flow(books, 'in', 'water sales', water * R.SELL.water);
  const load = {}, short = [];
  for (const k of R.ORDER_PRIORITY) {
    const [target, max] = R.ORDER[k];
    let qty = Math.floor(Math.min(max, Math.max(0, target - stocks[k])));
    const afford = Math.floor(Math.max(0, books.credits - R.CREDIT_BUFFER) / R.BUY[k]);
    if (qty > afford) { short.push(k); qty = afford; }
    if (qty <= 0) continue;
    books.credits -= qty * R.BUY[k];
    flow(books, 'out', `${k} bought`, qty * R.BUY[k]);
    load[k] = qty;
  }
  return { income, fuel, water, load, short };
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

// The administrator's daily roster: move people into whatever the station is
// short of. Returns a list of [fromJob, toJob] moves (at most two a day).
const DONORS = [['none', 0], ['admin', 1], ['store', 1], ['galley', 2], ['dock', 2], ['med', 2]];

export function rosterMoves(staff, stocks, pop, condByType, targets) {
  const s = { ...staff };
  const moves = [];
  for (let k = 0; k < 2; k++) {
    const c = cover(stocks, pop);
    const minCond = Math.min(...R.WEARS.map((t) => condByType[t]));
    const need = [
      ['life', c.o2 < 3 ? (3 - c.o2) * 3 : 0],
      ['hydro', c.food < 4 ? (4 - c.food) * 1.5 : 0],
      ['ice', c.water < 3 ? (3 - c.water) * 2 : 0],
      ['eng', minCond < 600 ? (600 - minCond) / 100 : 0],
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
