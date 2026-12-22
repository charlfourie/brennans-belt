// Brennan's Belt: one station, its people, and the supply line that keeps them alive.
// One tick = one in-world minute. Everything is driven by the seed.

import { Rng } from './rng.js';
import { FIRST, LAST, SHIPS } from './names.js';
import { generateStation } from './station.js';
import { scoreActions, hourOf, onShift } from './ai.js';
import * as R from './rules.js';
import { talk, mood, daily as echoDaily } from './echo.js';
import { flow, trade, worry, rosterMoves, inCrisis, evacuating, admitting } from './policy.js';

export const DAY = R.DAY;
const { WEARS, RATE, WAGE, MEAL, TAB } = R;
const SPEED = 3; // tiles per minute

// When shifts begin.
const SHIFTS = { galley: [6, 14], admin: [8], store: [8], dock: [6, 14] };
export const JOB_LABEL = {
  hydro: 'Grower', ice: 'Ice cracker', life: 'Life-support tech', galley: 'Cook', med: 'Medic',
  dock: 'Dock hand', eng: 'Engineer', store: 'Storekeeper', admin: 'Clerk', none: 'Between jobs',
  mine: 'Miner', refinery: 'Refinery hand', workshop: 'Machinist', lab: 'Pharmacist',
};

const GOOD_WORD = { he3: 'helium-3', o2: 'oxygen' };

function newAcc() {
  return {
    workMin: {}, prod: { food: 0, water: 0, o2: 0, fuel: 0 }, use: { eat: 0, drink: 0, hydro: 0, life: 0 },
    fix: 0, parts: 0, meals: 0, tabs: 0, shortH: { food: 0, water: 0, o2: 0 }, outH: { food: 0, water: 0, o2: 0 },
    deaths: { short: 0, natural: 0, other: 0 }, left: 0, arrived: 0, ships: 0, late: 0, incidents: [], moves: [],
  };
}

export function createSim(seed = 1, opts = {}) {
  const rng = new Rng(seed);
  const T = R.resolveStation(opts);
  const station = generateStation(rng, T.rooms);
  station.name = T.name;
  const sim = {
    seed, rng, tick: 0, station,
    colonists: [], relations: new Map(),
    T, stocks: { ...T.stocks }, caps: { ...R.START.caps },
    credits: opts.credits ?? R.START.credits,
    ledger: { in: {}, out: {}, untracked: 0, supply: 0 },
    events: [], history: [], departures: [],
    ship: null, nextShip: R.START.firstShip,
    counters: { deaths: 0, left: 0, arrived: 0, friendships: 0, rivalries: 0, shortHours: 0 },
    flags: {}, workMinutes: {}, mods: {},
    opts: { shipGap: 1, incidentRate: 1, fuelPrice: R.SELL.fuel, iceYield: 1, ...opts },
    jobTargets: T.jobs,
    acc: newAcc(), recentDeaths: [],
  };

  const habs = station.byType.hab;
  let bunkIdx = 0;
  const pop = Math.min(opts.pop ?? R.START.pop, habs.length * R.BUNKS_PER_HAB);
  const jobList = [];
  for (const [job, n] of Object.entries(sim.jobTargets)) for (let k = 0; k < n; k++) jobList.push(job);
  jobList.length = Math.min(jobList.length, pop);
  while (jobList.length < pop) jobList.push('none');
  rng.shuffle(jobList);

  for (let i = 0; i < pop; i++) {
    const hab = habs[Math.floor(bunkIdx / 8) % habs.length];
    const bunk = hab.bunks[bunkIdx % 8];
    bunkIdx++;
    addColonist(sim, jobList[i], hab.id, bunk, rng.range(19, 64));
  }
  attachLedger(sim, moneySupply(sim));
  log(sim, `${station.name} wakes up: ${pop} people, ${station.rooms.filter((r) => r.type !== 'sealed').length} working modules.`, 'station');
  return sim;
}

function addColonist(sim, job, home, bunk, age) {
  const { rng, station } = sim;
  const jobRooms = job === 'none' ? [] : station.byType[job];
  const c = {
    id: sim.colonists.length,
    first: rng.pick(FIRST), last: rng.pick(LAST), age, alive: true, gone: false,
    job, jobRoom: jobRooms.length ? jobRooms[sim.colonists.length % jobRooms.length].id : -1,
    shift: job === 'none' ? 0 : rng.pick(SHIFTS[job] ?? [6, 14, 22]),
    home, bunk,
    p: { o: rng.int(101), c: rng.int(101), e: rng.int(101), a: rng.int(101), n: rng.int(101) },
    needs: { full: rng.range(550, 1000), hyd: rng.range(550, 1000), energy: rng.range(500, 1000), social: rng.range(400, 1000), health: 1000 },
    money: rng.range(150, 700), morale: 700, lowDays: 0,
    x: bunk.x, y: bunk.y, act: null, options: [],
    friends: [], rivals: [], memory: [],
  };
  c.name = `${c.first} ${c.last}`;
  sim.colonists.push(c);
  return c;
}

// ---------- helpers ----------

export function log(sim, text, kind = 'info') {
  sim.eventSeq = (sim.eventSeq ?? 0) + 1;
  sim.events.push({ t: sim.tick, text, kind, seq: sim.eventSeq });
  if (sim.events.length > 400) sim.events.splice(0, sim.events.length - 400);
}

function remember(sim, c, text) {
  c.memory.unshift({ t: sim.tick, text });
  if (c.memory.length > 8) c.memory.pop();
}

function moneySupply(sim) {
  let m = sim.credits;
  for (const c of sim.colonists) if (c.alive && !c.gone) m += c.money;
  return m;
}

const clamp = (v, lo = 0, hi = 1000) => (v < lo ? lo : v > hi ? hi : v);

function nearest(sim, c, type) {
  let best = null, bd = Infinity;
  for (const r of sim.station.byType[type]) {
    const d = Math.abs(r.x0 + 3 - c.x) + Math.abs(r.y0 + 2 - c.y);
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}

function spotIn(sim, room) {
  return { x: room.x0 + sim.rng.int(room.w), y: room.y0 + sim.rng.int(room.h) };
}

export function relKey(a, b) { return a < b ? a * 4096 + b : b * 4096 + a; }

// ---------- decisions ----------

function choose(sim, c) {
  const options = scoreActions(c, sim);
  c.options = options.slice(0, 4);
  const best = options[0];
  if (c.act && c.act.type === best.type && c.act.type !== 'wander') return; // keep going
  const st = sim.station;
  let room, spot;
  switch (best.type) {
    case 'eat': room = nearest(sim, c, 'galley'); spot = spotIn(sim, room); break;
    case 'drink': {
      const g = nearest(sim, c, 'galley'), h = st.rooms[c.home];
      const dg = Math.abs(g.x0 - c.x) + Math.abs(g.y0 - c.y), dh = Math.abs(h.x0 - c.x) + Math.abs(h.y0 - c.y);
      room = dh <= dg ? h : g; spot = room === h ? { ...c.bunk } : spotIn(sim, room); break;
    }
    case 'sleep': case 'home': room = st.rooms[c.home]; spot = { ...c.bunk }; break;
    case 'work': room = st.rooms[c.jobRoom]; spot = spotIn(sim, room); break;
    case 'social': room = nearest(sim, c, 'commons'); spot = spotIn(sim, room); break;
    case 'med': room = nearest(sim, c, 'med'); spot = spotIn(sim, room); break;
    default: { // wander: a corridor junction
      spot = { x: sim.rng.int(9) * 8, y: sim.rng.int(7) * 6 };
      room = null;
    }
  }
  c.act = { type: best.type, reason: best.reason, room: room ? room.id : -1, tx: spot.x, ty: spot.y, t: 0 };
}

// ---------- the minute ----------

export function step(sim) {
  const { stocks, station } = sim;
  const hour = hourOf(sim.tick);
  const minute = sim.tick % 60;
  sim.workMinutes = {};
  const present = new Map(); // room id -> colonists doing their thing there
  const alive = sim.colonists.filter((c) => c.alive && !c.gone);

  // Who is where, and who staffs what (for cooks and medics).
  const staffed = new Set();
  for (const c of alive) {
    if (c.act && c.act.type === 'work' && c.x === c.act.tx && c.y === c.act.ty) staffed.add(c.act.room);
  }

  for (const c of alive) {
    if (!c.act || (minute % 30 === 0 && ['work', 'social', 'home', 'wander'].includes(c.act.type))) choose(sim, c);
    const a = c.act;
    const n = c.needs;

    if (c.x !== a.tx || c.y !== a.ty) {
      for (let k = 0; k < SPEED && (c.x !== a.tx || c.y !== a.ty); k++) {
        if (c.x !== a.tx) c.x += Math.sign(a.tx - c.x); else c.y += Math.sign(a.ty - c.y);
      }
      c.moving = true;
    } else {
      c.moving = false;
      a.t++;
      if (a.room >= 0) { if (!present.has(a.room)) present.set(a.room, []); present.get(a.room).push(c); }
      let done = false;
      switch (a.type) {
        case 'eat':
          if (stocks.food <= 0) { done = true; remember(sim, c, 'went hungry: the galley was empty'); break; }
          if (a.t === 1) { c.money -= MEAL; sim.credits += MEAL; sim.acc.meals++; }
          n.full = clamp(n.full + (staffed.has(a.room) ? 38 : 26));
          sim.acc.use.eat += Math.min(stocks.food, 1 / 30);
          stocks.food = Math.max(0, stocks.food - 1 / 30);
          done = n.full >= 960 || a.t >= 45;
          break;
        case 'drink':
          if (stocks.water <= 0) { done = true; remember(sim, c, 'found the taps dry'); break; }
          n.hyd = clamp(n.hyd + 130); sim.acc.use.drink += Math.min(stocks.water, 0.1); stocks.water = Math.max(0, stocks.water - 0.1);
          done = n.hyd >= 960;
          break;
        case 'sleep':
          n.energy = clamp(n.energy + 2.6);
          done = n.energy >= 985 && !(hour >= 22 || hour < 5);
          if (n.energy >= 1000) done = true;
          break;
        case 'work':
          sim.workMinutes[a.room] = (sim.workMinutes[a.room] ?? 0) + 1;
          n.energy = clamp(n.energy - 0.3);
          done = !onShift(c, hour);
          break;
        case 'social': {
          const others = (present.get(a.room) ?? []).length - 1;
          n.social = clamp(n.social + 3 + 2.5 * Math.min(others, 4));
          if (a.t % 30 === 0 && c.money >= TAB) { c.money -= TAB; sim.credits += TAB; sim.acc.tabs++; }
          done = n.social >= 960 || a.t >= 150;
          break;
        }
        case 'med':
          if (staffed.has(a.room) && stocks.medicine > 0) {
            n.health = clamp(n.health + 6); stocks.medicine = Math.max(0, stocks.medicine - 0.02);
          } else n.health = clamp(n.health + 1);
          done = n.health >= 950 || a.t >= 300;
          break;
        case 'home': done = a.t >= 60; break;
        default: done = true;
      }
      if (done) choose(sim, c);
    }

    // Needs drift
    const asleep = a.type === 'sleep' && !c.moving;
    n.full = clamp(n.full - (asleep ? 1.1 : 2.1));
    n.hyd = clamp(n.hyd - (asleep ? 1.4 : 2.7));
    if (!asleep) n.energy = clamp(n.energy - 1.0);
    n.social = clamp(n.social - 0.7);
    stocks.o2 = Math.max(0, stocks.o2 - 1 / DAY);

    let harm = 0;
    if (n.full <= 0) harm += 0.3;
    if (n.hyd <= 0) harm += R.THIRST_HARM;
    if (stocks.o2 <= 0) harm += R.O2_HARM;
    if (harm) n.health = clamp(n.health - harm);
    else if (n.full > 300 && n.hyd > 300 && n.energy > 200) n.health = clamp(n.health + 0.15);
    if (n.health <= 0) {
      sim.acc.deaths[harm ? 'short' : 'other']++;
      die(sim, c, stocks.o2 <= 0 ? 'suffocated as the air ran out' : n.hyd <= 0 ? 'died of thirst' : n.full <= 0 ? 'starved' : 'died');
    }
  }

  socialise(sim, present);
  produce(sim);
  ships(sim);

  if (minute === 0) hourly(sim);
  sim.tick++;
  if (sim.tick % DAY === 0) daily(sim);
}

function die(sim, c, how) {
  c.alive = false; c.act = null;
  sim.counters.deaths++;
  sim.recentDeaths.push(sim.tick);
  log(sim, `${c.name} ${how}.`, 'death');
  for (const fid of c.friends) {
    const f = sim.colonists[fid];
    if (f.alive && !f.gone) { remember(sim, f, `lost their friend ${c.name}`); f.morale = clamp(f.morale - 150); }
  }
  sim.credits += c.money; c.money = 0; // estate returns to the station
}

// ---------- relationships ----------

function socialise(sim, present) {
  const { rng } = sim;
  for (const [roomId, people] of present) {
    if (people.length < 2) continue;
    const type = sim.station.rooms[roomId].type;
    const chance = type === 'commons' ? 0.05 : type === 'galley' ? 0.02 : 0.008;
    for (const c of people) {
      if (!rng.chance(chance)) continue;
      const o = people[rng.int(people.length)];
      if (o === c) continue;
      const key = relKey(c.id, o.id);
      let r = sim.relations.get(key);
      if (!r) { r = { fam: 0, aff: 0, state: '' }; sim.relations.set(key, r); }
      r.fam++;
      const compat = 1.55 - Math.abs(c.p.e - o.p.e) / 50 - Math.abs(c.p.o - o.p.o) / 80 + ((c.p.a + o.p.a) / 100 - 1) * 1.6 - (c.p.n + o.p.n) / 400;
      r.aff += compat + (rng.float() - 0.5) * 3 + talk(sim, c, o, r.state);
      c.needs.social = clamp(c.needs.social + (r.state === 'friends' ? 25 : r.state === 'rivals' ? -30 : 8));

      if (!r.state && r.fam >= 20 && r.aff >= 26) {
        r.state = 'friends'; c.friends.push(o.id); o.friends.push(c.id);
        sim.counters.friendships++;
        log(sim, `${c.name} and ${o.name} became friends.`, 'friend');
        remember(sim, c, `became friends with ${o.name}`); remember(sim, o, `became friends with ${c.name}`);
      } else if (!r.state && r.fam >= 16 && r.aff <= -28) {
        r.state = 'rivals'; c.rivals.push(o.id); o.rivals.push(c.id);
        sim.counters.rivalries++;
        log(sim, `${c.name} and ${o.name} can't stand each other.`, 'rival');
        remember(sim, c, `fell out with ${o.name}`); remember(sim, o, `fell out with ${c.name}`);
      } else if (r.state === 'rivals' && (c.p.n + o.p.n) > 120 && rng.chance(0.03) && sim.tick - (r.last ?? -1e9) > 3 * 1440) {
        r.last = sim.tick;
        log(sim, `${c.first} and ${o.first} had a shouting match in ${sim.station.rooms[roomId].name}.`, 'rival');
        c.morale = clamp(c.morale - 40); o.morale = clamp(o.morale - 40);
      }
    }
  }
}

// ---------- the station's machines ----------

function produce(sim) {
  const { stocks, caps, station } = sim;
  sim.rationing = false;
  for (const [id, mins] of Object.entries(sim.workMinutes)) {
    const room = station.rooms[id];
    sim.acc.workMin[room.type] = (sim.acc.workMin[room.type] ?? 0) + mins;
    const eff = mins * (Math.max(room.condition, R.COND_FLOOR) / 1000) * (room.type === sim.T.extract ? iceMod(sim) * sim.T.yield : 1);
    const rate = RATE[room.type];
    if (rate) {
      if (rate.deposit && stocks.deposit <= 0) continue;
      let starved = false;
      for (const [k, v] of Object.entries(rate)) if (v < 0 && k !== 'deposit' && stocks[k] < -v * eff) starved = true;
      if (starved) continue;
      if (R.WATER_USERS_RATIONED.includes(room.type) && stocks.water < R.HYDRO_WATER_RESERVE) { sim.rationing = true; continue; }
      for (const [k, v] of Object.entries(rate)) {
        const before = stocks[k];
        stocks[k] = Math.max(0, stocks[k] + v * eff);
        if (caps[k] !== undefined) stocks[k] = Math.min(caps[k], stocks[k]);
        if (k === 'deposit') continue;
        if (v > 0) sim.acc.prod[k] = (sim.acc.prod[k] ?? 0) + stocks[k] - before; else sim.acc.use[room.type] = (sim.acc.use[room.type] ?? 0) + before - stocks[k];
      }
    } else if (room.type === 'eng' && stocks.parts > 0) {
      let worst = null;
      const urgent = { ice: stocks.water < 800 ? 0.5 : 1, life: stocks.o2 < 200 ? 0.5 : 1, hydro: stocks.food < 400 ? 0.6 : 1 };
      let wv = Infinity;
      for (const t of WEARS) for (const r of station.byType[t]) {
        const v = r.condition * (urgent[t] ?? 1);
        if (v < wv) { wv = v; worst = r; }
      }
      if (worst && worst.condition < 1000) {
        const fix = Math.min(R.FIX_PER_MIN * mins, 1000 - worst.condition);
        worst.condition += fix; stocks.parts = Math.max(0, stocks.parts - fix * R.PARTS_PER_POINT);
        sim.acc.fix += fix; sim.acc.parts += fix * R.PARTS_PER_POINT;
      }
    }
  }
  for (const t of WEARS) for (const r of station.byType[t]) r.condition = Math.max(0, r.condition - R.WEAR_PER_MIN);
}

function iceMod(sim) {
  const m = sim.mods.ice;
  return m && sim.tick < m.until ? m.x : 1;
}

// ---------- things that go wrong (and occasionally right) ----------

function incident(sim) {
  const { rng, station } = sim;
  const living = sim.colonists.filter((c) => c.alive && !c.gone);
  const roll = rng.int(100);
  const I = R.INCIDENTS;
  sim.acc.incidents.push(roll < I.breakdown ? 'breakdown' : roll < I.thinSeam ? 'thinSeam' : roll < I.fever ? 'fever' : roll < I.strike ? 'strike' : roll < I.richPocket ? 'richPocket' : 'delay');
  if (roll < I.breakdown) {
    const room = rng.pick(station.rooms.filter((r) => WEARS.includes(r.type)));
    room.condition = Math.min(room.condition, rng.range(150, 400));
    log(sim, `${rng.pick(['Pump failure', 'Coolant leak', 'Seized compressor', 'Electrical fire'])} in ${room.name}. Engineers are on it.`, 'warn');
  } else if (roll < I.thinSeam) {
    const days = rng.range(3, 7);
    sim.mods.ice = { x: 0.55, until: sim.tick + days * DAY };
    log(sim, `${R.SEAM_WORDS[sim.T.extract][0]} for about ${days} days.`, 'warn');
  } else if (roll < I.fever) {
    const hab = rng.pick(station.byType.hab);
    const sick = living.filter((c) => c.home === hab.id || rng.chance(0.06));
    for (const c of sick) { c.needs.health = clamp(c.needs.health - rng.range(250, 450)); remember(sim, c, 'came down with the fever'); }
    log(sim, `A fever is going round ${hab.name}. ${sick.length} people are unwell.`, 'warn');
  } else if (roll < I.strike) {
    const room = rng.pick(station.rooms.filter((r) => !['hab', 'dock', 'sealed'].includes(r.type)));
    room.condition = Math.min(room.condition, 80);
    let hurt = 0;
    for (const c of living) if (c.act && c.act.room === room.id && !c.moving) { c.needs.health = clamp(c.needs.health - 350); hurt++; remember(sim, c, `was caught in the strike on ${room.name}`); }
    log(sim, `Micrometeorite strike on ${room.name}. The module is venting${hurt ? `; ${hurt} hurt` : ''}.`, 'death');
  } else if (roll < I.richPocket) {
    const days = rng.range(2, 5);
    sim.mods.ice = { x: 1.5, until: sim.tick + days * DAY };
    log(sim, `${R.SEAM_WORDS[sim.T.extract][1]}. Output is up for a few days.`, 'station');
  } else {
    sim.nextShip += rng.range(1, 3) * DAY;
    log(sim, 'Word on the comms: the next tender has been held up at Kell Station.', 'warn');
  }
}

// ---------- supply ships ----------

function ships(sim) {
  const { rng, stocks } = sim;
  if (!sim.ship && sim.tick >= sim.nextShip) {
    const dock = sim.station.byType.dock[rng.int(2)];
    const ship = { name: rng.pick(SHIPS), dock: dock.id, arrived: sim.tick, cargo: 0 };
    sim.ship = ship;

    // Sell what we can spare.
    sim.acc.ships++;
    const { income, sold, load, short } = trade(sim.stocks, sim, sim.opts.fuelPrice, sim.T, sim.colonists.reduce((a, c) => a + (c.alive && !c.gone), 0));
    ship.load = load;
    for (const k of Object.keys(load)) ship.cargo += load[k];
    const what = Object.entries(sold).filter(([, q]) => q > 0).map(([k, q]) => `${q} ${GOOD_WORD[k] ?? k}`).join(', ') || 'nothing';
    log(sim, `The ${ship.name} docked at ${dock.name}. Sold ${what} for ${income.toLocaleString('en')} cr.`, 'ship');
    if (short.length) log(sim, `The books couldn't cover a full order of ${short.join(' and ')}.`, 'warn');
  }

  const ship = sim.ship;
  if (!ship) {
    const pop = sim.colonists.reduce((a, c) => a + (c.alive && !c.gone), 0);
    const evac = pop > 0 && (sim.flags.evac ||= evacuating(stocks, pop, sim.T));
    const dire = evac || stocks.water < 200 || stocks.food < 80 || stocks.o2 < 80;
    if (dire && pop > 0 && sim.nextShip - sim.tick > DAY / 2 && sim.tick - (sim.flags.reliefAt ?? -1e9) > (evac ? R.EVAC_RELIEF_DAYS : R.RELIEF_GAP_DAYS) * DAY) {
      sim.flags.reliefAt = sim.tick;
      sim.nextShip = sim.tick + rng.range(8, 16) * 60;
      log(sim, `${sim.station.name} has called a relief run. A tender is diverting to us.`, 'warn');
    }
    return;
  }
  // Unloading needs dock hands and storekeepers on shift.
  let hands = 0;
  for (const [id, m] of Object.entries(sim.workMinutes)) {
    const t = sim.station.rooms[id].type;
    if (t === 'dock') hands += m; else if (t === 'store') hands += m * 0.5;
  }
  let move = 2 + hands * 4;
  for (const k of Object.keys(ship.load)) {
    if (move <= 0) break;
    const q = Math.min(ship.load[k], move);
    ship.load[k] -= q; move -= q;
    sim.stocks[k] = Math.min(sim.caps[k], sim.stocks[k] + q);
    if (ship.load[k] <= 0) delete ship.load[k];
  }
  const unloaded = Object.keys(ship.load).length === 0;
  if (unloaded && sim.tick - ship.arrived >= 360) departShip(sim);
}

function departShip(sim) {
  const { rng } = sim;
  const ship = sim.ship;
  // The unhappy may take passage out.
  const before = sim.colonists.filter((c) => c.alive && !c.gone);
  const rec = { day: sim.tick / DAY, pop: before.length, morale: before.reduce((a, c) => a + c.morale, 0) / Math.max(1, before.length),
    low: before.filter((c) => c.lowDays >= R.LOW_DAYS_TO_LEAVE).length, left: 0 };
  const crisis = inCrisis(sim.stocks, before.length);
  const evac = (sim.flags.evac ||= evacuating(sim.stocks, before.length, sim.T));
  rec.crisis = crisis; rec.evac = evac;
  if (evac && !sim.flags.evacAnnounced) { sim.flags.evacAnnounced = true; log(sim, `The seam is worked out. The Halvard Collective has ordered ${sim.station.name} evacuated.`, 'death'); }
  for (const c of sim.colonists) {
    if (!c.alive || c.gone) continue;
    if (evac) {
      if (rec.left >= R.EVAC_BERTHS) break;
      c.gone = true; c.act = null; sim.counters.left++; sim.acc.left++; rec.left++;
      flow(sim, 'out', 'savings leaving with emigrants', c.money);
      continue;
    }
    const fed_up = c.lowDays >= R.LOW_DAYS_TO_LEAVE && rng.chance(R.LEAVE_CHANCE);
    const fleeing = !fed_up && crisis && c.morale < R.CRISIS_LEAVE_MORALE && rng.chance(R.CRISIS_LEAVE_CHANCE);
    if (!fed_up && !fleeing) continue;
    c.gone = true; c.act = null; sim.counters.left++; sim.acc.left++; rec.left++;
    // They take their savings with them.
    flow(sim, 'out', 'savings leaving with emigrants', c.money);
    log(sim, fleeing ? `${c.name} took a berth out on the ${ship.name} while there still was one.` : `${c.name} gave up on ${sim.station.name} and left on the ${ship.name}.`, 'warn');
    for (const fid of c.friends) { const f = sim.colonists[fid]; if (f.alive && !f.gone) remember(sim, f, `said goodbye to ${c.name}`); }
  }
  sim.departures.push(rec);
  if (evac) {
    log(sim, `${rec.left} evacuated on the ${ship.name}.`, 'warn');
    if (!sim.colonists.some((c) => c.alive && !c.gone)) log(sim, `${sim.station.name} has gone dark.`, 'death');
  }
  // Newcomers, if there are bunks and people are doing alright.
  const living = sim.colonists.filter((c) => c.alive && !c.gone);
  const avgMorale = living.reduce((s, c) => s + c.morale, 0) / Math.max(1, living.length);
  const free = freeBunks(sim);
  if (!evac && free.length && admitting(sim.stocks, living.length, avgMorale)) {
    const n = Math.min(free.length, rng.range(0, 3));
    for (let i = 0; i < n; i++) {
      const job = neediestJob(sim);
      const c = addColonist(sim, job, free[i].room, free[i].bunk, rng.range(20, 45));
      c.x = sim.station.rooms[ship.dock].x0 + 3; c.y = sim.station.rooms[ship.dock].y0 + 2;
      c.money = rng.range(100, 300);
      flow(sim, 'in', 'savings arriving with newcomers', c.money);
      sim.counters.arrived++; sim.acc.arrived++;
      remember(sim, c, `arrived on the ${ship.name}`);
      log(sim, `${c.name} arrived on the ${ship.name} to work as ${/^[aeiou]/i.test(JOB_LABEL[job]) ? 'an' : 'a'} ${JOB_LABEL[job].toLowerCase()}.`, 'ship');
    }
  }
  log(sim, `The ${ship.name} cast off.`, 'ship');
  sim.ship = null;
  if (!sim.colonists.some((c) => c.alive && !c.gone)) { sim.nextShip = Infinity; return; } // nobody left to call on
  const late = rng.chance(R.SHIP_LATE_CHANCE) ? rng.range(...R.SHIP_LATE_DAYS) * DAY : 0;
  sim.nextShip = sim.tick + Math.round((rng.range(...R.SHIP_GAP_DAYS) * DAY + rng.range(-180, 180) + late) * sim.opts.shipGap);
  if (late) sim.flags.lateShip = true;
}

function freeBunks(sim) {
  const taken = new Set();
  for (const c of sim.colonists) if (c.alive && !c.gone) taken.add(`${c.bunk.x},${c.bunk.y}`);
  const out = [];
  for (const room of sim.station.byType.hab) for (const b of room.bunks) if (!taken.has(`${b.x},${b.y}`)) out.push({ room: room.id, bunk: b });
  return out;
}

function neediestJob(sim) {
  const have = {};
  for (const c of sim.colonists) if (c.alive && !c.gone) have[c.job] = (have[c.job] ?? 0) + 1;
  let best = 'hydro', gap = -Infinity;
  for (const [job, n] of Object.entries(sim.jobTargets)) { const g = n - (have[job] ?? 0); if (g > gap) { gap = g; best = job; } }
  return best;
}

// ---------- slower rhythms ----------

function hourly(sim) {
  const { stocks } = sim;
  if (sim.tick > DAY && sim.rng.chance(R.INCIDENT_CHANCE * sim.opts.incidentRate)) incident(sim);
  const A = sim.acc;
  while (sim.recentDeaths.length && sim.tick - sim.recentDeaths[0] > 3 * DAY) sim.recentDeaths.shift();
  const pop = sim.colonists.reduce((a, c) => a + (c.alive && !c.gone), 0);
  const fear = worry(stocks, pop, sim.recentDeaths.length);
  A.shortH.food += stocks.food < 50; A.shortH.water += stocks.water < 80; A.shortH.o2 += stocks.o2 < 60;
  A.outH.food += stocks.food < 1; A.outH.water += stocks.water < 1; A.outH.o2 += stocks.o2 < 1;
  for (const c of sim.colonists) {
    if (!c.alive || c.gone) continue;
    const n = c.needs;
    let m = (n.full + n.hyd + n.energy + n.social + n.health) / 5 * 0.75 + 150;
    m += Math.min(c.friends.length, 4) * 35 - Math.min(c.rivals.length, 3) * 40;
    m -= fear * (0.6 + c.p.n / 100 * 0.8);
    m += mood(sim, c);
    c.morale = clamp(c.morale * 0.85 + clamp(m) * 0.15);
  }
  const short = (stocks.food < 50) + (stocks.water < 80) + (stocks.o2 < 60);
  if (short) sim.counters.shortHours++;
  warnOnce(sim, 'food', stocks.food < 150, 'Galley stores are running low.', 'Food stores are back up.');
  warnOnce(sim, 'water', stocks.water < 200, 'Water tanks are running low.', 'Water is flowing again.');
  warnOnce(sim, 'o2', stocks.o2 < 100, 'Oxygen reserve is dangerously low.', 'Oxygen reserve recovering.');
  for (const t of new Set(['hydro', 'ice', 'life', sim.T.extract])) {
    if (!sim.station.byType[t].length) continue;
    const worst = Math.min(...sim.station.byType[t].map((r) => r.condition));
    warnOnce(sim, `wear-${t}`, worst < 350, `${sim.station.byType[t][0].name.replace(/ [A-F]\d$/, '')} equipment is failing for lack of maintenance.`, null);
  }
}

function warnOnce(sim, key, bad, msg, okMsg) {
  if (bad && !sim.flags[key]) { sim.flags[key] = true; log(sim, msg, 'warn'); }
  else if (!bad && sim.flags[key]) { sim.flags[key] = false; if (okMsg) log(sim, okMsg, 'station'); }
}

function daily(sim) {
  const { rng } = sim;
  const day = sim.tick / DAY;
  roster(sim);
  echoDaily(sim, log);
  if (sim.T.feesPerDay) { sim.credits += sim.T.feesPerDay; flow(sim, 'in', 'trade fees', sim.T.feesPerDay); }
  // Wages, if the books can cover them.
  const payroll = sim.colonists.filter((c) => c.alive && !c.gone && c.job !== 'none');
  const canPay = sim.credits >= payroll.length * WAGE;
  if (!canPay) { log(sim, 'Wages are late this week. The books are empty.', 'warn'); sim.acc.late = 1; }
  for (const c of sim.colonists) {
    if (!c.alive || c.gone) continue;
    if (c.job !== 'none') {
      if (canPay) { c.money += WAGE; sim.credits -= WAGE; }
      else { c.morale = clamp(c.morale - 60); remember(sim, c, 'went without wages'); }
    }
    c.lowDays = c.morale < R.LOW_MORALE ? c.lowDays + 1 : 0;
    if (c.age > 58 && rng.chance((c.age - 58) * 0.00015)) { sim.acc.deaths.natural++; die(sim, c, `died peacefully in their bunk, aged ${c.age}`); }
  }
  // Weekly levy and subsidy from the Halvard Collective.
  if (sim.credits < R.SUBSIDY_BELOW && day - (sim.flags.subsidyDay ?? -99) >= R.SUBSIDY_GAP_DAYS) {
    sim.flags.subsidyDay = day;
    sim.credits += R.SUBSIDY; flow(sim, 'in', 'Collective subsidy', R.SUBSIDY);
    log(sim, 'The Halvard Collective sent an emergency subsidy of 12,000 cr.', 'station');
  }
  if (day % 7 === 0) {
    if (sim.credits > R.LEVY_ABOVE) {
      const levy = Math.floor((sim.credits - R.LEVY_ABOVE) * R.LEVY_SHARE);
      sim.credits -= levy; flow(sim, 'out', 'Collective levy', levy);
      log(sim, `The Halvard Collective took its levy: ${levy.toLocaleString('en')} cr.`, 'station');
    }
  }
  // Ledger check: money may only appear or vanish through a named cause.
  const supply = moneySupply(sim);
  const ins = Object.values(sim.ledger.in).reduce((a, b) => a + b, 0);
  const outs = Object.values(sim.ledger.out).reduce((a, b) => a + b, 0);
  sim.ledger.untracked = Math.round((supply - sim.ledger.supply0()) - (ins - outs));

  const living = sim.colonists.filter((c) => c.alive && !c.gone);
  sim.history.push({
    day,
    pop: living.length,
    morale: Math.round(living.reduce((s, c) => s + c.morale, 0) / Math.max(1, living.length)),
    food: Math.round(sim.stocks.food), water: Math.round(sim.stocks.water), o2: Math.round(sim.stocks.o2),
    parts: Math.round(sim.stocks.parts), medicine: Math.round(sim.stocks.medicine),
    credits: Math.round(sim.credits),
    condition: Math.round(sim.station.rooms.filter((r) => WEARS.includes(r.type)).reduce((s, r) => s + r.condition, 0) / sim.station.rooms.filter((r) => WEARS.includes(r.type)).length),
    ...sim.counters,
    d: detail(sim, living),
  });
  sim.acc = newAcc();
}

function roster(sim) {
  const living = sim.colonists.filter((c) => c.alive && !c.gone);
  const staff = {};
  for (const c of living) staff[c.job] = (staff[c.job] ?? 0) + 1;
  const cond = {};
  for (const t of WEARS) if (sim.station.byType[t].length) cond[t] = sim.station.byType[t].reduce((a, r) => a + r.condition, 0) / sim.station.byType[t].length;
  const moves = rosterMoves(staff, sim.stocks, living.length, cond, sim.jobTargets, sim.T);
  for (const [from, to] of moves) {
    const c = living.find((x) => x.job === from);
    const rooms = sim.station.byType[to];
    c.job = to; c.jobRoom = rooms[c.id % rooms.length].id; c.shift = [6, 14, 22][c.id % 3];
    if (c.act && c.act.type === 'work') c.act = null;
    remember(sim, c, `was reassigned to ${rooms[0].name.replace(/ [A-F]\d$/, '').toLowerCase()}`);
    sim.acc.moves.push([from, to]);
  }
  if (moves.length) {
    const what = moves.map(([, to]) => JOB_LABEL[to].toLowerCase()).join(' and ');
    log(sim, `Admin reassigned ${moves.length === 1 ? 'one person' : 'two people'} to work as ${what}.`, 'station');
  }
}

// Everything the distillation needs to learn how a station behaves, per day.
function detail(sim, living) {
  const n = Math.max(1, living.length);
  const staff = {};
  for (const c of living) staff[c.job] = (staff[c.job] ?? 0) + 1;
  const cond = {};
  for (const t of WEARS) if (sim.station.byType[t].length) cond[t] = sim.station.byType[t].reduce((a, r) => a + r.condition, 0) / sim.station.byType[t].length;
  return {
    ...sim.acc, staff, cond,
    health: living.reduce((a, c) => a + c.needs.health, 0) / n,
    friends: living.reduce((a, c) => a + Math.min(c.friends.length, 4), 0) / n,
    rivals: living.reduce((a, c) => a + Math.min(c.rivals.length, 3), 0) / n,
    lowShare: living.filter((c) => c.morale < R.LOW_MORALE).length / n,
    colMoney: living.reduce((a, c) => a + c.money, 0),
    stocks: { ...sim.stocks }, iceMod: iceMod(sim), rationing: !!sim.rationing, recentDeaths: sim.recentDeaths.length,
  };
}

// ---------- running, saving, restoring ----------

export function runDays(sim, days) {
  const end = sim.tick + days * DAY;
  while (sim.tick < end) step(sim);
  return sim;
}

export function snapshot(sim) {
  const { rng, relations, ...rest } = sim;
  return JSON.stringify({ ...rest, rng: rng.getState(), relations: [...relations], ledger: { ...sim.ledger } });
}

export function restore(json) {
  const data = JSON.parse(json);
  const rng = new Rng(0); rng.setState(data.rng);
  const sim = { ...data, rng, relations: new Map(data.relations) };
  sim.station.grid = Int16Array.from(Object.values(data.station.grid));
  for (const t of Object.keys(sim.station.byType)) sim.station.byType[t] = sim.station.rooms.filter((r) => r.type === t);
  attachLedger(sim, data.ledger.supply);
  return sim;
}

function attachLedger(sim, s0) {
  sim.ledger.supply = s0;
  Object.defineProperty(sim.ledger, 'supply0', { value: () => sim.ledger.supply, enumerable: false });
}

export function hash(sim) {
  const s = snapshot(sim);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
