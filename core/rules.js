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

// Modules that wear down and need engineers.
export const WEARS = ['hydro', 'ice', 'life', 'galley', 'med'];
export const WEAR_PER_MIN = 0.05;      // condition points lost per module per minute
export const FIX_PER_MIN = 0.6;        // condition points an engineer restores per minute
export const PARTS_PER_POINT = 0.005;  // spare parts used per condition point restored
export const COND_FLOOR = 150;         // badly worn kit still runs at 15%

// Per worker-minute output at full condition.
export const RATE = {
  hydro: { food: 0.036, water: -0.018 },
  ice:   { water: 0.135, belt: -0.135 },
  life:  { water: -0.034, o2: 0.031, fuel: 0.034 },
};
export const HYDRO_WATER_RESERVE = 400; // growers stop irrigating below this

export const SELL = { fuel: 70, water: 20 };
export const BUY = { water: 35, o2: 120, food: 90, parts: 250, medicine: 500 };
export const SELL_WATER_ABOVE = 3000;
export const ORDER = {           // [target stock, max per tender]
  o2: [300, 300], water: [1600, 1500], parts: [200, 150], food: [1300, 500], medicine: [90, 40],
};
export const ORDER_PRIORITY = ['o2', 'water', 'parts', 'food', 'medicine'];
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
  stocks: { food: 1100, water: 1800, o2: 320, fuel: 0, parts: 120, medicine: 60, belt: 2_000_000 },
  caps: { food: 2400, water: 4500, o2: 700, fuel: 3000, parts: 400, medicine: 200 },
  firstShip: DAY * 2 + 9 * 60,
};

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

// Morale and departure thresholds used by colonists.
export const LOW_MORALE = 320;
export const LOW_DAYS_TO_LEAVE = 4;
export const LEAVE_CHANCE = 0.5;
export const ARRIVE_MIN_MORALE = 450;
// In a crisis (under a day and a half of air, or no food), frightened people take any berth out.
export const CRISIS_LEAVE_MORALE = 450;
export const CRISIS_LEAVE_CHANCE = 0.6;
export const RELIEF_GAP_DAYS = 4;
// When the ice is gone the Collective evacuates: tenders every two days, 30 berths each.
export const EVAC_RELIEF_DAYS = 2;
export const EVAC_BERTHS = 30;

// Scenario presets used for distillation and validation.
export const SCENARIOS = {
  baseline: {},
  lean:     { credits: 8000, fuelPrice: 40 },
  isolated: { shipGap: 2 },
  fragile:  { incidentRate: 4 },
  crowded:  { pop: 100 },
  skeleton: { pop: 50, jobs: { hydro: 9, ice: 6, life: 5, galley: 3, med: 2, dock: 3, eng: 5, store: 2, admin: 2 } },
  neglect:  { jobs: { ...JOBS, eng: 2 } },
  harsh:    { credits: 10_000, fuelPrice: 45, incidentRate: 3, shipGap: 1.6 },
  drought:  { iceYield: 0.7 },
  depleting:{ belt: 45_000 },
  squeezed: { pop: 95, credits: 15_000, fuelPrice: 50, iceYield: 0.85 },
};
