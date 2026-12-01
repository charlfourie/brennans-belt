// Ice stations only for now: other station types run in coarse.js.
// A fleet of small-model stations stored column by column: one typed array per
// field, one slot per station. stepFleet() is an exact port of coarse.js
// (station i here matches createCoarse(seed_i, opts_i) number for number) with
// no per-day allocations. catchUp() moves a dormant station forward many days in
// a few big steps, for stations nobody is watching.

import * as R from './rules.js';
import { admitting } from './policy.js';
import { PARAMS as P } from './coarse-params.js';

const DAY = R.DAY;
const ICE = R.resolveStation({ type: 'ice' });
export const JOBS = ['none', ...Object.keys(ICE.jobs)];         // column order inside staff[]
const J = JOBS.length, JI = Object.fromEntries(JOBS.map((j, i) => [j, i]));
const WEARS = R.WEARS.filter((t) => ICE.rooms[t]), W = WEARS.length, WI = Object.fromEntries(WEARS.map((t, i) => [t, i]));
const ROOMS_W = WEARS.map((t) => ICE.rooms[t]);
const WEAR_ROOMS = WEARS.flatMap((t, i) => Array(R.ROOMS[t]).fill(i));
const STRIKE_ROOMS = Object.entries(ICE.rooms).filter(([t]) => !['hab', 'dock'].includes(t)).flatMap(([t, n]) => Array(n).fill(t in WI ? WI[t] : -1));
const BUNKS = R.ROOMS.hab * R.BUNKS_PER_HAB;
const ATT_A = JOBS.map((j) => (P.attendance[j] ?? [360, 0])[0]), ATT_B = JOBS.map((j) => (P.attendance[j] ?? [360, 0])[1]);
const ORDER = ICE.orderPriority;                                    // o2, water, parts, food, medicine
const DONORS = [['none', 0], ['admin', 1], ['store', 1], ['galley', 2], ['dock', 2], ['med', 2]];
const I_ = R.INCIDENTS, PINC = R.INCIDENT_CHANCE;
const STOCKS = ['food', 'water', 'o2', 'fuel', 'parts', 'medicine', 'deposit'];
const LEDGER = ['fuel', 'water', 'subsidy', 'arrive', 'o2B', 'waterB', 'partsB', 'foodB', 'medicineB', 'levy', 'leave'];

const f64 = (n) => new Float64Array(n);

export function createFleet(specs) {
  const n = specs.length;
  const F = {
    n, tick: 0, specs,
    rng: new Uint32Array(n * 4),
    staff: new Int32Array(n * J), target: new Int32Array(n * J),
    morale: f64(n), health: f64(n), friends: f64(n), rivals: f64(n), credits: f64(n), colMoney: f64(n),
    cond: f64(n * W), iceX: f64(n).fill(1), iceUntil: f64(n), nextShip: f64(n), nextIncident: f64(n),
    reliefAt: f64(n).fill(-1e9), subsidyDay: f64(n).fill(-99), evac: new Uint8Array(n),
    deaths4: new Int32Array(n * 4), shipGap: f64(n), incidentRate: f64(n), fuelPrice: f64(n), iceYield: f64(n),
    deaths: new Int32Array(n), left: new Int32Array(n), arrived: new Int32Array(n), ships: new Int32Array(n), shortHours: new Int32Array(n),
    supply0: f64(n), ledger: f64(n * LEDGER.length), day: new Int32Array(n), rationing: new Uint8Array(n),
  };
  for (const k of STOCKS) F[k] = f64(n);
  for (let i = 0; i < n; i++) {
    const { seed, opts = {} } = specs[i];
    if (opts.type && opts.type !== 'ice') throw new Error('fleet.js runs ice stations only; use coarse.js for other types');
    const T = R.resolveStation(opts);
    seedRng(F, i, seed ^ 0x5eed);
    const pop = Math.min(opts.pop ?? R.START.pop, BUNKS);
    const targets = T.jobs;
    let assigned = 0;
    for (const [job, t] of Object.entries(targets)) { const k = Math.min(t, pop - assigned); F.staff[i * J + JI[job]] = k; F.target[i * J + JI[job]] = t; assigned += k; }
    F.staff[i * J] = pop - assigned;
    F.morale[i] = P.start.morale; F.health[i] = P.start.health;
    for (const k of STOCKS) F[k][i] = T.stocks[k];
    F.credits[i] = opts.credits ?? R.START.credits; F.colMoney[i] = pop * 425;
    for (let w = 0; w < W; w++) F.cond[i * W + w] = 1000;
    F.nextShip[i] = R.START.firstShip; F.nextIncident[i] = -1;
    F.shipGap[i] = opts.shipGap ?? 1; F.incidentRate[i] = opts.incidentRate ?? 1;
    F.fuelPrice[i] = opts.fuelPrice ?? R.SELL.fuel; F.iceYield[i] = T.yield;
    F.supply0[i] = F.credits[i] + F.colMoney[i];
  }
  return F;
}

// ---------- per-station random numbers (same generator as rng.js) ----------
function seedRng(F, i, seed) {
  const r = F.rng, o = i * 4;
  r[o] = 0x9e3779b9; r[o + 1] = 0x243f6a88; r[o + 2] = 0xb7e15162; r[o + 3] = seed >>> 0;
  for (let k = 0; k < 15; k++) u32(F, i);
}
function u32(F, i) {
  const r = F.rng, o = i * 4;
  const a = r[o], b = r[o + 1], c0 = r[o + 2], d = r[o + 3];
  const t = (((a + b) >>> 0) + d) >>> 0;
  r[o + 3] = d + 1; r[o] = b ^ (b >>> 9); r[o + 1] = (c0 + (c0 << 3)) >>> 0;
  const c = ((c0 << 21) | (c0 >>> 11)) >>> 0;
  r[o + 2] = (c + t) >>> 0;
  return t;
}
const rf = (F, i) => u32(F, i) / 4294967296;
const ri = (F, i, n) => Math.floor(rf(F, i) * n);
const rr = (F, i, lo, hi) => lo + ri(F, i, hi - lo + 1);
const rc = (F, i, p) => rf(F, i) < p;

// ---------- helpers ----------
const clamp = (v) => (v < 0 ? 0 : v > 1000 ? 1000 : v);
const table = (t, x) => t.values[Math.max(0, Math.min(t.values.length - 1, Math.round((x - t.lo) / t.step)))];
export function population(F, i) { let p = 0; for (let j = 0; j < J; j++) p += F.staff[i * J + j]; return p; }
const LI = Object.fromEntries(LEDGER.map((k, x) => [k, x]));
const led = (F, i, k, v) => { F.ledger[i * LEDGER.length + LI[k]] += v; };

function remove(F, i, n) {
  for (let q = 0; q < n; q++) {
    const pop = population(F, i); if (!pop) return;
    let k = ri(F, i, pop);
    for (let j = 0; j < J; j++) { const s = F.staff[i * J + j]; if (k < s) { F.staff[i * J + j]--; break; } k -= s; }
  }
}
function neediestJob(F, i) {
  let best = JI.hydro, gap = -Infinity;
  for (let j = 1; j < J; j++) { const g = F.target[i * J + j] - F.staff[i * J + j]; if (g > gap) { gap = g; best = j; } }
  return best;
}
function worryOf(F, i, pop, deaths) {
  const p = Math.max(1, pop);
  let w = 0;
  const o2 = F.o2[i] / p;
  if (o2 < 1) w += 400; else if (o2 < 2) w += 250;
  if (F.food[i] / (3 * p) < 2) w += 150;
  if (F.water[i] / (6 * p) < 1.5) w += 150;
  return w + Math.min(deaths, 3) * 120;
}
const crisisOf = (F, i, pop) => { const p = Math.max(1, pop); return F.o2[i] / p < 1.5 || F.food[i] < 1 || F.water[i] / (6 * p) < 0.7; };
const evacOf = (F, i, pop) => F.deposit[i] <= 0 && F.water[i] / (6 * Math.max(1, pop)) < 5;

function incident(F, i, at) {
  const roll = ri(F, i, 100);
  const knock = (w, to) => { if (w >= 0 && to < F.cond[i * W + w]) F.cond[i * W + w] -= (F.cond[i * W + w] - to) / ROOMS_W[w]; };
  if (roll < I_.breakdown) { const w = WEAR_ROOMS[ri(F, i, WEAR_ROOMS.length)]; knock(w, rr(F, i, 150, 400)); }
  else if (roll < I_.thinSeam) { F.iceX[i] = 0.55; F.iceUntil[i] = at + rr(F, i, 3, 7) * DAY; }
  else if (roll < I_.fever) F.health[i] = clamp(F.health[i] - P.feverDrop);
  else if (roll < I_.strike) { knock(STRIKE_ROOMS[ri(F, i, STRIKE_ROOMS.length)], 80); F.health[i] = clamp(F.health[i] - P.feverDrop * 0.3); }
  else if (roll < I_.richPocket) { F.iceX[i] = 1.5; F.iceUntil[i] = at + rr(F, i, 2, 5) * DAY; }
  else F.nextShip[i] += rr(F, i, 1, 3) * DAY;
}

const LOAD = f64(ORDER.length), BKEY = ORDER.map((k) => `${k}B`);
function shipCalls(F, i, end) {
  while (F.nextShip[i] < end) {
    const at = F.nextShip[i];
    F.ships[i]++;
    // trade(): sell, then buy as far as the books allow
    const fuel = Math.max(0, Math.floor(F.fuel[i] - ICE.sell.fuel));
    F.fuel[i] -= fuel; F.credits[i] += fuel * F.fuelPrice[i]; led(F, i, 'fuel', fuel * F.fuelPrice[i]);
    const water = Math.max(0, Math.floor(F.water[i] - ICE.sell.water));
    F.water[i] -= water; F.credits[i] += water * R.SELL.water; led(F, i, 'water', water * R.SELL.water);
    for (let o = 0; o < ORDER.length; o++) {
      const k = ORDER[o], [target, max] = ICE.order[k];
      let qty = Math.floor(Math.min(max, Math.max(0, target - F[k][i])));
      const afford = Math.floor(Math.max(0, F.credits[i] - R.CREDIT_BUFFER) / R.BUY[k]);
      if (qty > afford) qty = afford;
      LOAD[o] = 0;
      if (qty <= 0) continue;
      F.credits[i] -= qty * R.BUY[k]; led(F, i, BKEY[o], qty * R.BUY[k]);
      LOAD[o] = qty;
    }
    for (let o = 0; o < ORDER.length; o++) if (LOAD[o]) { const k = ORDER[o]; F[k][i] = Math.min(R.START.caps[k], F[k][i] + LOAD[o]); }
    // departure
    const pop = population(F, i);
    const crisis = crisisOf(F, i, pop);
    if (pop > 0 && !F.evac[i] && evacOf(F, i, pop)) F.evac[i] = 1;
    const evac = pop > 0 && F.evac[i] === 1;
    const frac = table(crisis ? P.leaveCrisis : P.leave, F.morale[i]);
    let leavers = 0;
    if (evac) leavers = Math.min(pop, R.EVAC_BERTHS);
    else for (let q = 0; q < pop; q++) if (rc(F, i, frac)) leavers++;
    if (leavers) {
      const money = Math.round((F.colMoney[i] / pop) * leavers);
      F.colMoney[i] -= money; led(F, i, 'leave', money);
      remove(F, i, leavers); F.left[i] += leavers;
    }
    const free = BUNKS - population(F, i);
    const popNow = population(F, i);
    if (!evac && free > 0 && admitting({ o2: F.o2[i], food: F.food[i], water: F.water[i] }, popNow, F.morale[i])) {
      const n = Math.min(free, rr(F, i, 0, 3));
      for (let q = 0; q < n; q++) {
        F.staff[i * J + neediestJob(F, i)]++;
        const m = rr(F, i, 100, 300); F.colMoney[i] += m; led(F, i, 'arrive', m);
      }
      F.arrived[i] += n;
    }
    if (!population(F, i)) { F.nextShip[i] = Infinity; break; } // nobody left to call on
    const late = rc(F, i, R.SHIP_LATE_CHANCE) ? rr(F, i, ...R.SHIP_LATE_DAYS) * DAY : 0;
    F.nextShip[i] = at + R.SHIP_MIN_STAY + Math.round((rr(F, i, ...R.SHIP_GAP_DAYS) * DAY + rr(F, i, -180, 180) + late) * F.shipGap[i]);
  }
}

function reliefCheck(F, i, end) {
  const pop = population(F, i);
  if (pop > 0 && !F.evac[i] && evacOf(F, i, pop)) F.evac[i] = 1;
  const evac = pop > 0 && F.evac[i] === 1;
  if (pop > 0 && (evac || F.water[i] < 200 || F.food[i] < 80 || F.o2[i] < 80)) {
    if (F.nextShip[i] - end > DAY / 2 && end - F.reliefAt[i] > (evac ? R.EVAC_RELIEF_DAYS : R.RELIEF_GAP_DAYS) * DAY) {
      F.reliefAt[i] = end; F.nextShip[i] = end + rr(F, i, 8, 16) * 60;
    }
  }
}

const PM = R.PLAN_MINUTES, P_HF = PM * R.RATE.hydro.food, P_LO = PM * R.RATE.life.o2, P_HW = PM * -R.RATE.hydro.water, P_LW = PM * -R.RATE.life.water, P_IW = PM * R.RATE.ice.water;
// Exact port of policy.rosterMoves without allocations. Returns the number of moves.
const NAME_RANK = (() => { const r = new Int32Array(J), sorted = JOBS.slice().sort((a, b) => a.localeCompare(b)); JOBS.forEach((j, x) => { r[x] = sorted.indexOf(j); }); return r; })();
const DONOR_J = DONORS.map(([j]) => JI[j]), DONOR_KEEP = DONORS.map(([, k]) => k);
const SC = new Float64Array(J), LISTED = new Uint8Array(J), S = new Int32Array(J), TG = new Int32Array(J);
function roster(F, i, pop) {
  const p = Math.max(1, pop), o = i * J;
  let minCond = Infinity;
  for (let w = 0; w < W; w++) minCond = Math.min(minCond, F.cond[i * W + w]);
  const co2 = F.o2[i] / p, cfood = F.food[i] / (3 * p), cwater = F.water[i] / (6 * p);
  const h = Math.ceil((pop * R.PLAN_FOOD_PER_HEAD) / P_HF), l = Math.ceil(pop / P_LO);
  const ic = Math.ceil((pop * R.PLAN_DRINK_PER_HEAD + h * P_HW + l * P_LW) / P_IW);
  for (let j = 0; j < J; j++) { S[j] = F.staff[o + j]; TG[j] = F.target[o + j]; }
  TG[J_HYDRO] = Math.max(TG[J_HYDRO], h); TG[J_LIFE] = Math.max(TG[J_LIFE], l); TG[J_ICE] = Math.max(TG[J_ICE], ic);
  let moves = 0;
  for (let it = 0; it < 2; it++) {
    SC.fill(0); LISTED.fill(0);
    SC[J_LIFE] = co2 < 3 ? (3 - co2) * 3 : 0;
    SC[J_HYDRO] = cfood < 4 ? (4 - cfood) * 1.5 : 0;
    SC[J_ICE] = cwater < 3 ? (3 - cwater) * 2 : 0;
    SC[J_ENG] = minCond < 600 && F.parts[i] > 5 ? (600 - minCond) / 100 : 0;
    LISTED[J_LIFE] = LISTED[J_HYDRO] = LISTED[J_ICE] = LISTED[J_ENG] = 1;
    for (let j = 1; j < J; j++) { const gap = TG[j] - S[j]; if (gap > 0) { SC[j] += 0.5 * gap; LISTED[j] = 1; } }
    let to = -1;
    for (let j = 0; j < J; j++) {
      if (!LISTED[j]) continue;
      if (to < 0 || SC[j] > SC[to] || (SC[j] === SC[to] && NAME_RANK[j] < NAME_RANK[to])) to = j;
    }
    if (SC[to] < 0.4) break;
    let donor = -1;
    for (let d = 0; d < DONOR_J.length; d++) {
      const j = DONOR_J[d];
      if (j !== to && !(LISTED[j] && SC[j] >= 0.4) && S[j] > DONOR_KEEP[d]) { donor = j; break; }
    }
    if (donor < 0) break;
    S[donor]--; S[to]++; F.staff[o + donor]--; F.staff[o + to]++; moves++;
  }
  return moves;
}

// ---------- one day, every station (exact port of coarse.stepDay) ----------
const WORK = f64(J), OUT = f64(3);
export function stepFleet(F, days = 1, record) {
  for (let d = 0; d < days; d++) {
    const start = F.tick, end = start + DAY, day = end / DAY;
    for (let i = 0; i < F.n; i++) stepStation(F, i, start, end, day);
    F.tick = end;
    if (record) record(F, day);
  }
  return F;
}

const J_ICE = JI.ice, J_LIFE = JI.life, J_HYDRO = JI.hydro, J_ENG = JI.eng;
const eff = (F, ow, j, w) => WORK[j] * Math.max(F.cond[ow + w], R.COND_FLOOR) / 1000;

function stepStation(F, i, start, end, day) {
  const o = i * J, ow = i * W;
  for (let h = 0; h < 24; h++) {
    const at = start + h * 60;
    if (at > DAY && rc(F, i, PINC * F.incidentRate[i])) incident(F, i, at);
  }
  const m = F.morale[i];
  for (let j = 1; j < J; j++) { const s = F.staff[o + j]; WORK[j] = s ? s * Math.max(0, ATT_A[j] + ATT_B[j] * m / 1000) : 0; }
  const iceFrac = F.iceUntil[i] > start ? Math.min(1, (F.iceUntil[i] - start) / DAY) : 0;
  const iceMult = (1 + (F.iceX[i] - 1) * iceFrac) * F.iceYield[i];
  machines(F, i, ow, iceMult, 1);

  const pop = population(F, i);
  consume(F, i, pop, 1);
  if (F.food[i] < 50 || F.water[i] < 80 || F.o2[i] < 60) F.shortHours[i] += 24;

  for (let w = 0; w < W; w++) F.cond[ow + w] = Math.max(0, F.cond[ow + w] - R.WEAR_PER_MIN * DAY);
  repair(F, i, F.parts[i] > 0 ? Math.min(WORK[J_ENG] * R.FIX_PER_MIN, F.parts[i] / R.PARTS_PER_POINT) : 0, 20);

  const spend = Math.min(F.colMoney[i], pop * (P.perCapita.meals * (1 - OUT[1] / 24) * R.MEAL + P.perCapita.tabs * R.TAB));
  F.colMoney[i] -= spend; F.credits[i] += spend;

  shipCalls(F, i, end);
  reliefCheck(F, i, end);

  const hb = P.health;
  F.health[i] = clamp(0 + hb[0] * 1 + hb[1] * F.health[i] + hb[2] * OUT[0] + hb[3] * OUT[2] + hb[4] * OUT[1]);
  let dead = 0;
  const pDie = table(P.shortageDeaths, F.health[i]) + P.naturalDeathRate;
  const p2 = population(F, i);
  for (let q = 0; q < p2; q++) if (rc(F, i, pDie)) dead++;
  F.deaths4[i * 4 + (day % 4)] = 0;
  if (dead) {
    const estate = Math.round((F.colMoney[i] / p2) * dead);
    F.colMoney[i] -= estate; F.credits[i] += estate;
    remove(F, i, dead); F.deaths[i] += dead;
    F.deaths4[i * 4 + (day % 4)] = dead;
  }
  const recent = F.deaths4[i * 4] + F.deaths4[i * 4 + 1] + F.deaths4[i * 4 + 2] + F.deaths4[i * 4 + 3];

  const p3 = population(F, i);
  roster(F, i, p3);
  const late = books(F, i, p3, day, 1);

  const fb = P.friends, rb = P.rivals, mb = P.morale;
  F.friends[i] = Math.max(0, 0 + fb[0] * 1 + fb[1] * F.friends[i]);
  F.rivals[i] = Math.max(0, 0 + rb[0] * 1 + rb[1] * F.rivals[i]);
  F.morale[i] = p3 ? clamp(0 + mb[0] * 1 + mb[1] * F.morale[i] + mb[2] * worryOf(F, i, p3, recent) + mb[3] * late + mb[4] * F.health[i] + mb[5] * F.friends[i] + mb[6] * F.rivals[i]) : 0;
  F.day[i] = day;
}

// The machines, in the same order and arithmetic as coarse.js: ice, life support, farms.
const RI = R.RATE.ice, RL = R.RATE.life, RH = R.RATE.hydro;
function machines(F, i, ow, iceMult, k) {
  F.rationing[i] = 0;
  if (WORK[J_ICE]) {
    let e = (k === 1 ? eff(F, ow, J_ICE, WI.ice) : k * eff(F, ow, J_ICE, WI.ice)) * iceMult;
    e = Math.min(e, Math.max(0, F.deposit[i]) / -RI.deposit);
    F.water[i] += RI.water * e; F.deposit[i] += RI.deposit * e;
  }
  if (WORK[J_LIFE]) {
    let e = (k === 1 ? eff(F, ow, J_LIFE, WI.life) : k * eff(F, ow, J_LIFE, WI.life)) * 1;
    e = Math.min(e, Math.max(0, F.water[i]) / -RL.water);
    F.water[i] += RL.water * e; F.o2[i] += RL.o2 * e; F.fuel[i] += RL.fuel * e;
  }
  if (WORK[J_HYDRO]) {
    if (F.water[i] < R.HYDRO_WATER_RESERVE) F.rationing[i] = 1;
    else {
      let e = (k === 1 ? eff(F, ow, J_HYDRO, WI.hydro) : k * eff(F, ow, J_HYDRO, WI.hydro)) * 1;
      e = Math.min(e, Math.max(0, F.water[i] - R.HYDRO_WATER_RESERVE) / -RH.water);
      F.food[i] += RH.food * e; F.water[i] += RH.water * e;
    }
  }
}

// People eat, drink and breathe for k days; OUT[] gets the average hours per day without.
const C_KEYS = ['o2', 'food', 'water'], C_PER = [1, P.perCapita.food, P.perCapita.drink];
function consume(F, i, pop, k) {
  for (let q = 0; q < 3; q++) {
    const arr = F[C_KEYS[q]];
    const need = k === 1 ? pop * C_PER[q] : pop * C_PER[q] * k, have = arr[i];
    const got = Math.min(need, have);
    arr[i] -= got;
    OUT[q] = need > 0 ? 24 * (1 - got / need) : 0;
  }
  F.food[i] = Math.min(R.START.caps.food, F.food[i]); F.water[i] = Math.min(R.START.caps.water, F.water[i]);
  F.o2[i] = Math.min(R.START.caps.o2, F.o2[i]); F.fuel[i] = Math.min(R.START.caps.fuel, F.fuel[i]);
}

const U = new Float64Array(W).fill(1);
function repair(F, i, fix, chunk) {
  if (fix <= 1) return;
  const ow = i * W, u = U; // urgency weights: hydro, ice, life, galley, med
  u[0] = F.food[i] < 400 ? 0.6 : 1; u[1] = F.water[i] < 800 ? 0.5 : 1; u[2] = F.o2[i] < 200 ? 0.5 : 1;
  while (fix > 1) {
    let t = 0;
    for (let w = 1; w < W; w++) if (F.cond[ow + w] * u[w] < F.cond[ow + t] * u[t]) t = w;
    if (F.cond[ow + t] >= 1000) break;
    const pts = Math.min(fix, chunk * ROOMS_W[t], (1000 - F.cond[ow + t]) * ROOMS_W[t]);
    F.cond[ow + t] += pts / ROOMS_W[t]; fix -= pts; F.parts[i] = Math.max(0, F.parts[i] - pts * R.PARTS_PER_POINT);
  }
}

// Wages, subsidy and levy for k days ending on `day`. Returns the share of days wages were late.
function books(F, i, pop, day, k) {
  const payroll = pop - F.staff[i * J];
  const bill = payroll * R.WAGE;
  let paid = k;
  if (bill > 0) paid = Math.min(k, Math.floor(F.credits[i] / bill));
  if (paid > 0 || bill === 0) { F.credits[i] -= paid * bill; F.colMoney[i] += paid * bill; }
  const late = bill > 0 ? (k - Math.max(0, paid)) / k : 0;
  if (F.credits[i] < R.SUBSIDY_BELOW && day - F.subsidyDay[i] >= R.SUBSIDY_GAP_DAYS) {
    F.subsidyDay[i] = day; F.credits[i] += R.SUBSIDY; led(F, i, 'subsidy', R.SUBSIDY);
  }
  for (let d = day - k + 1; d <= day; d++) {
    if (d % 7 === 0 && F.credits[i] > R.LEVY_ABOVE) {
      const levy = Math.floor((F.credits[i] - R.LEVY_ABOVE) * R.LEVY_SHARE);
      F.credits[i] -= levy; led(F, i, 'levy', levy);
    }
  }
  return late;
}

// ---------- catch-up: a dormant station moves forward in big steps ----------
// Steps run from event to event: a step ends when a tender falls due and (with
// cutAtEvents, the default) when an incident strikes, and is never longer than
// maxStep days. Incidents are drawn in advance (one random number per incident,
// not 24 checks a day). Within a step rates are held; morale, health and
// friendships use the closed form of their daily update; deaths are one binomial
// draw. Statistically like stepping daily, not identical to it.
export function catchUp(F, i, days, maxStep = 14, cutAtEvents = true) {
  let t = F.day[i] * DAY;
  const until = t + days * DAY;
  const o = i * J, ow = i * W;
  if (F.nextIncident[i] < t) F.nextIncident[i] = drawIncident(F, i, Math.max(t, DAY));
  while (t < until) {
    // step length: to the next event, whole days
    let k = Math.min((until - t) / DAY, maxStep);
    const toShip = Math.ceil((F.nextShip[i] - t) / DAY);
    k = Math.max(1, Math.min(k, toShip > 0 ? toShip : 1));
    if (cutAtEvents) { const toInc = Math.ceil((F.nextIncident[i] - t) / DAY); k = Math.max(1, Math.min(k, toInc > 0 ? toInc : 1)); }
    const start = t, end = t + k * DAY, day = end / DAY;

    while (F.nextIncident[i] < end) { incident(F, i, F.nextIncident[i]); F.nextIncident[i] = drawIncident(F, i, F.nextIncident[i] + 60); }

    const m = F.morale[i];
    for (let j = 1; j < J; j++) { const s = F.staff[o + j]; WORK[j] = s ? s * Math.max(0, ATT_A[j] + ATT_B[j] * m / 1000) : 0; }
    const iceFrac = F.iceUntil[i] > start ? Math.min(1, (F.iceUntil[i] - start) / (k * DAY)) : 0;
    const iceMult = (1 + (F.iceX[i] - 1) * iceFrac) * F.iceYield[i];
    machines(F, i, ow, iceMult, k);
    const pop = population(F, i);
    consume(F, i, pop, k);
    if (F.food[i] < 50 || F.water[i] < 80 || F.o2[i] < 60) F.shortHours[i] += 24 * k;

    for (let w = 0; w < W; w++) F.cond[ow + w] = Math.max(0, F.cond[ow + w] - R.WEAR_PER_MIN * DAY * k);
    repair(F, i, F.parts[i] > 0 ? Math.min(k * WORK[J_ENG] * R.FIX_PER_MIN, F.parts[i] / R.PARTS_PER_POINT) : 0, 20 * k);

    const spend = Math.min(F.colMoney[i], k * pop * (P.perCapita.meals * (1 - OUT[1] / 24) * R.MEAL + P.perCapita.tabs * R.TAB));
    F.colMoney[i] -= spend; F.credits[i] += spend;

    shipCalls(F, i, end);
    reliefCheck(F, i, end);

    // health: closed form of k daily updates with today's shortages held
    const hb = P.health;
    const hStar = (hb[0] + hb[2] * OUT[0] + hb[3] * OUT[2] + hb[4] * OUT[1]) / (1 - hb[1]);
    const h0 = F.health[i];
    F.health[i] = clamp(hStar + Math.pow(hb[1], k) * (h0 - hStar));
    const pDay = table(P.shortageDeaths, (h0 + F.health[i]) / 2) + P.naturalDeathRate;
    const pK = 1 - Math.pow(1 - pDay, k);
    const p2 = population(F, i);
    const dead = binomial(F, i, p2, pK);
    for (let d = 0; d < 4; d++) F.deaths4[i * 4 + d] = 0;
    if (dead) {
      const estate = Math.round((F.colMoney[i] / p2) * dead);
      F.colMoney[i] -= estate; F.credits[i] += estate;
      remove(F, i, dead); F.deaths[i] += dead;
      F.deaths4[i * 4 + (day % 4)] = Math.round(dead * Math.min(1, 4 / k));
    }
    const recent = F.deaths4[i * 4] + F.deaths4[i * 4 + 1] + F.deaths4[i * 4 + 2] + F.deaths4[i * 4 + 3];

    const p3 = population(F, i);
    for (let r = 0; r < k; r++) if (!roster(F, i, p3)) break;
    const late = books(F, i, p3, day, k);

    const fb = P.friends, rb = P.rivals, mb = P.morale;
    const fStar = fb[0] / (1 - fb[1]), rStar = rb[0] / (1 - rb[1]);
    F.friends[i] = Math.max(0, fStar + Math.pow(fb[1], k) * (F.friends[i] - fStar));
    F.rivals[i] = Math.max(0, rStar + Math.pow(rb[1], k) * (F.rivals[i] - rStar));
    if (p3) {
      const mStar = (mb[0] + mb[2] * worryOf(F, i, p3, recent) + mb[3] * late + mb[4] * F.health[i] + mb[5] * F.friends[i] + mb[6] * F.rivals[i]) / (1 - mb[1]);
      F.morale[i] = clamp(mStar + Math.pow(mb[1], k) * (F.morale[i] - mStar));
    } else F.morale[i] = 0;
    F.day[i] = day;
    t = end;
  }
}

// Number of successes in n tries at chance p, from one random number (inversion).
function binomial(F, i, n, p) {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  const u = rf(F, i), q = 1 - p;
  let k = 0, pmf = Math.pow(q, n), cdf = pmf;
  while (u > cdf && k < n) { pmf *= ((n - k) / (k + 1)) * (p / q); k++; cdf += pmf; }
  return k;
}

// Next hourly incident check that fires, drawn in one go (geometric waiting time).
function drawIncident(F, i, from) {
  const p = PINC * F.incidentRate[i];
  const u = rf(F, i);
  const hours = Math.floor(Math.log(1 - u) / Math.log(1 - p));
  return Math.ceil(from / 60) * 60 + hours * 60;
}

// ---------- reading a station back ----------
export function stationSummary(F, i) {
  let cond = 0;
  for (let w = 0; w < W; w++) cond += F.cond[i * W + w] * ROOMS_W[w];
  const ins = ['fuel', 'water', 'subsidy', 'arrive'].reduce((a, k) => a + F.ledger[i * LEDGER.length + LEDGER.indexOf(k)], 0);
  const outs = LEDGER.slice(4).reduce((a, k) => a + F.ledger[i * LEDGER.length + LEDGER.indexOf(k)], 0);
  return {
    day: F.day[i], pop: population(F, i), morale: Math.round(F.morale[i]), health: Math.round(F.health[i]),
    food: Math.round(F.food[i]), water: Math.round(F.water[i]), o2: Math.round(F.o2[i]), parts: Math.round(F.parts[i]),
    medicine: Math.round(F.medicine[i]), credits: Math.round(F.credits[i]), condition: Math.round(cond / WEAR_ROOMS.length),
    deaths: F.deaths[i], left: F.left[i], arrived: F.arrived[i], ships: F.ships[i], shortHours: F.shortHours[i],
    untracked: Math.round(F.credits[i] + F.colMoney[i] - F.supply0[i] - (ins - outs)),
  };
}

// Bytes of state per station (the typed arrays).
export function bytesPerStation(F) {
  let b = 0;
  for (const v of Object.values(F)) if (ArrayBuffer.isView(v)) b += v.byteLength;
  return Math.round(b / F.n);
}
