// The station's fixed rules: rates, prices, wages and starting state.
// Both the full sim (sim.js) and the small model (coarse.js) read these,
// so they can never drift apart on anything that isn't behaviour.

export const DAY = 1440;

// Jobs: how many colonists start in each.
export const JOBS = {
  hydro: 14, ice: 9, life: 7, galley: 5, med: 4, dock: 5, eng: 8, store: 4, admin: 3,
};

// Modules per type on every station (the deck plan varies, the counts don't).
export const ROOMS = { hab: 13, hydro: 6, ice: 3, life: 3, galley: 3, commons: 4, med: 2, dock: 2, eng: 3, store: 4, admin: 1 };
export const BUNKS_PER_HAB = 8;

// Modules that wear down and need engineers (a station only has some of them).
export const WEARS = ['hydro', 'ice', 'life', 'galley', 'med', 'mine', 'refinery', 'workshop', 'lab'];
export const WEAR_PER_MIN = 0.05;      // condition points lost per module per minute
export const FIX_PER_MIN = 0.6;        // condition points an engineer restores per minute
export const PARTS_PER_POINT = 0.005;  // spare parts used per condition point restored
export const COND_FLOOR = 150;         // badly worn kit still runs at 15%

// Per worker-minute output at full condition.
// 'deposit' is the station's own seam: ice, ore or gas.
export const RATE = {
  hydro:    { food: 0.036, water: -0.018 },
  ice:      { water: 0.135, deposit: -0.135 },
  life:     { water: -0.034, o2: 0.031, fuel: 0.034 },
  mine:     { ore: 0.04, titanium: 0.0035, deposit: -0.0435 },
  refinery: { fuel: 0.045, he3: 0.002, water: -0.02, deposit: -0.06 },
  workshop: { parts: 0.02, ore: -0.03, titanium: -0.002 },
  lab:      { medicine: 0.003, water: -0.01 },
};
// Order the machines run in on the small model's daily step (sources before users).
export const MACHINE_ORDER = ['ice', 'mine', 'refinery', 'life', 'hydro', 'workshop', 'lab'];
export const HYDRO_WATER_RESERVE = 400; // farms, refineries and labs stop drawing water below this (drinking and air come first)
export const WATER_USERS_RATIONED = ['hydro', 'refinery', 'lab'];
// Stations without their own ice order enough water for this many days at their headcount.
export const IMPORT_WATER_DAYS = 6;
export const IMPORT_WATER_PER_HEAD = 7;

export const SELL = { fuel: 70, water: 20, ore: 40, titanium: 300, he3: 430, food: 85, parts: 230, medicine: 480 };
export const BUY = { water: 24, o2: 120, food: 90, parts: 250, medicine: 500, ore: 45, titanium: 320 };
export const CREDIT_BUFFER = 2000;

export const WAGE = 60;
export const MEAL = 5;
export const TAB = 2;
export const LEVY_ABOVE = 60_000;
export const LEVY_SHARE = 0.25;
export const SUBSIDY_BELOW = 3000;
export const SUBSIDY = 12_000;
export const SUBSIDY_GAP_DAYS = 5;

export const START = {
  pop: 70,
  credits: 60_000,
  stocks: { food: 1100, water: 1800, o2: 320, fuel: 0, parts: 120, medicine: 60, ore: 0, titanium: 0, he3: 0, deposit: 0 },
  caps: { food: 2400, water: 4500, o2: 700, fuel: 3000, parts: 400, medicine: 200, ore: 4000, titanium: 1000, he3: 500 },
  firstShip: DAY * 2 + 9 * 60,
};

// ---------- station types ----------
// What makes each kind of station different: its modules, its crews, what it
// extracts or makes, what it sells (and the stock it keeps back), what it orders
// from tenders ([target stock, max per tender], in priority order), and how much
// of its own food it aims to grow (foodSelf, 1 = all of it).
const STD = { galley: 3, commons: 4, med: 2, dock: 2, eng: 3, store: 4, admin: 1 };
const CREW = { life: 7, galley: 5, med: 4, dock: 5, eng: 8, store: 4, admin: 3 };
const ORDERS = (water) => ({ o2: [300, 300], water, parts: [200, 150], food: [1300, 500], medicine: [90, 40] });
export const STATION_TYPES = {
  ice: {
    label: 'Ice station', name: "Brennan's Belt", extract: 'ice', deposit: 2_000_000, foodSelf: 1,
    rooms: { hab: 13, hydro: 6, ice: 3, life: 3, ...STD },
    jobs: { hydro: 14, ice: 9, life: 7, galley: 5, med: 4, dock: 5, eng: 8, store: 4, admin: 3 },
    sell: { fuel: 0, water: 3000 },
    order: ORDERS([1600, 1500]),
  },
  mine: {
    label: 'Mining station', name: 'Kessler Deep', extract: 'mine', deposit: 3_000_000, foodSelf: 0.35,
    rooms: { hab: 13, hydro: 2, mine: 6, life: 3, ...STD },
    jobs: { hydro: 6, mine: 16, ...CREW },
    sell: { fuel: 0, ore: 0, titanium: 0 },
    order: { ...ORDERS([2600, 4500]), food: [1300, 800] },
    start: { water: 2600 },
  },
  refinery: {
    label: 'Fuel refinery', name: 'Ostrava Wells', extract: 'refinery', deposit: 3_000_000, foodSelf: 0.35,
    rooms: { hab: 13, hydro: 2, refinery: 5, life: 3, ...STD },
    jobs: { hydro: 6, refinery: 14, ...CREW },
    sell: { fuel: 0, he3: 0 },
    order: { ...ORDERS([3000, 4500]), food: [1300, 800] },
    start: { water: 3000 },
  },
  farm: {
    label: 'Agricultural station', name: 'Greenhold', extract: 'hydro', deposit: 0, foodSelf: 2.2,
    rooms: { hab: 13, hydro: 14, life: 3, ...STD, commons: 3, store: 2 },
    jobs: { hydro: 38, ...CREW },
    sell: { fuel: 0, food: 800 },
    order: { o2: [300, 300], water: [3200, 4500], parts: [200, 150], medicine: [90, 40] },
    start: { water: 3200 },
  },
  hub: {
    label: 'Trade hub', name: 'Halvard Crossing', extract: 'workshop', deposit: 0, foodSelf: 0.35, feesPerDay: 6000,
    rooms: { hab: 13, hydro: 2, workshop: 4, lab: 2, life: 3, ...STD, commons: 5, store: 6, admin: 2 },
    jobs: { hydro: 6, workshop: 10, lab: 5, ...CREW, dock: 6, store: 5, admin: 4 },
    sell: { fuel: 0, parts: 250, medicine: 120 },
    order: { o2: [300, 300], water: [2600, 4500], ore: [600, 700], titanium: [60, 80], food: [1300, 800] },
    start: { water: 2600, ore: 400, titanium: 40 },
  },
};
export const TYPE_NAMES = Object.keys(STATION_TYPES);

// Messages and effects for incidents that hit the station's main industry.
export const SEAM_WORDS = {
  ice: ['The ice seam has thinned. Crackers expect half loads', 'Crackers hit a rich ice pocket'],
  mine: ['The ore vein has pinched out. Miners expect half loads', 'Miners broke into a rich vein'],
  refinery: ['Gas pressure has dropped in the well. Output is halved', 'A new gas pocket has opened'],
  hydro: ['A blight is spreading through the growing beds', 'An excellent harvest is coming in'],
  workshop: ['A tooling fault has slowed the workshops', 'The workshops landed a rush order'],
};

// Resolve a station's type and scenario options into one plain description.
export function resolveStation(opts = {}) {
  const T = STATION_TYPES[opts.type ?? 'ice'];
  let jobs = { ...T.jobs };
  if (opts.jobScale) for (const k of Object.keys(jobs)) jobs[k] = Math.max(1, Math.round(jobs[k] * opts.jobScale));
  if (opts.jobOverride) jobs = { ...jobs, ...opts.jobOverride };
  if (opts.jobs) jobs = opts.jobs;
  return {
    type: opts.type ?? 'ice', ...T, jobs,
    deposit: opts.deposit ?? opts.belt ?? T.deposit,
    stocks: { ...START.stocks, ...(T.start ?? {}), deposit: opts.deposit ?? opts.belt ?? T.deposit },
    orderPriority: Object.keys(T.order),
    yield: opts.yield ?? opts.iceYield ?? 1,
  };
}

// Supply tenders: a gap of 4–6 days (± 3 h), 15% chance of 1–3 days late.
export const SHIP_GAP_DAYS = [4, 6];
export const SHIP_LATE_CHANCE = 0.15;
export const SHIP_LATE_DAYS = [1, 3];
export const SHIP_MIN_STAY = 360;

// Incidents: checked hourly after day one.
export const INCIDENT_CHANCE = 1 / 110;
// Cumulative roll thresholds out of 100.
export const INCIDENTS = { breakdown: 30, thinSeam: 52, fever: 70, strike: 82, richPocket: 92, delay: 100 };

// Crew planning: assumed minutes worked per person per day, and needs per head.
export const PLAN_MINUTES = 340;
export const PLAN_FOOD_PER_HEAD = 3;
export const PLAN_DRINK_PER_HEAD = 3;

// Health lost per minute with no air (about 20 hours to death).
export const O2_HARM = 0.85;
// Health lost per minute while badly dehydrated (about two days to death).
export const THIRST_HARM = 0.35;

// Morale and departure thresholds used by colonists.
export const LOW_MORALE = 320;
export const LOW_DAYS_TO_LEAVE = 4;
export const LEAVE_CHANCE = 0.5;
export const ARRIVE_MIN_MORALE = 450;
// Newcomers are only given berths if the station can feed them: days of cover needed.
export const ADMIT_COVER = { o2: 3, food: 4, water: 3 };
// In a crisis (under a day and a half of air, or no food), frightened people take any berth out.
export const CRISIS_LEAVE_MORALE = 450;
export const CRISIS_LEAVE_CHANCE = 0.6;
export const RELIEF_GAP_DAYS = 4;
// When the station's seam is gone the Collective evacuates: tenders every two days, 30 berths each.
export const EVAC_RELIEF_DAYS = 2;
export const EVAC_BERTHS = 30;

// Scenario presets used for distillation and validation.
export const SCENARIOS = {
  baseline: {},
  lean:     { credits: 8000, fuelPrice: 40 },
  isolated: { shipGap: 2 },
  fragile:  { incidentRate: 4 },
  crowded:  { pop: 100 },
  skeleton: { pop: 50, jobScale: 0.65 },
  neglect:  { jobOverride: { eng: 2 } },
  harsh:    { credits: 10_000, fuelPrice: 45, incidentRate: 3, shipGap: 1.6 },
  drought:  { yield: 0.7 },
  depleting:{ deposit: 45_000 },
  squeezed: { pop: 95, credits: 15_000, fuelPrice: 50, yield: 0.85 },
};
