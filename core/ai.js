// Utility AI: every option gets a score and a plain-language reason.
// The highest score wins, and the reason is what the inspector shows.

import { onWalkout } from './echo.js';

export const SHIFT_LEN = 8;

export function hourOf(tick) { return Math.floor(tick / 60) % 24; }

export function onShift(c, hour) {
  if (c.job === 'none') return false;
  return ((hour - c.shift + 24) % 24) < SHIFT_LEN;
}

const pct = (v) => `${Math.round(v / 10)}%`;

export function scoreActions(c, sim) {
  const n = c.needs, p = c.p, s = sim.stocks;
  const hour = hourOf(sim.tick);
  const night = hour >= 22 || hour < 6;
  const out = [];

  // Eat
  {
    const lack = 1 - n.full / 1000;
    let score = lack * lack * 2.2 + (n.full < 200 ? 2 : 0);
    let reason = n.full < 200 ? `starving (fullness ${pct(n.full)})` : `hungry (fullness ${pct(n.full)})`;
    if (s.food < 1) { score *= 0.1; reason = 'hungry, but the galleys are out of food'; }
    out.push({ type: 'eat', score, reason });
  }
  // Drink
  {
    const lack = 1 - n.hyd / 1000;
    let score = lack * lack * 2.4 + (n.hyd < 200 ? 2.2 : 0);
    let reason = n.hyd < 200 ? `badly dehydrated (${pct(n.hyd)})` : `thirsty (hydration ${pct(n.hyd)})`;
    if (s.water < 1) { score *= 0.1; reason = 'thirsty, but the water tanks are dry'; }
    out.push({ type: 'drink', score, reason });
  }
  // Sleep
  {
    const tired = 1 - n.energy / 1000;
    let score = tired * tired * 2 + (night ? 0.6 * tired + 0.3 : 0) + (n.energy < 150 ? 2.5 : 0);
    if (onShift(c, hour)) score -= 0.3;
    const reason = n.energy < 150 ? `exhausted (energy ${pct(n.energy)})`
      : night ? `it's late and they're tired (energy ${pct(n.energy)})` : `tired (energy ${pct(n.energy)})`;
    out.push({ type: 'sleep', score, reason });
  }
  // Work
  if (onShift(c, hour) && !onWalkout(sim, c)) {
    const room = sim.station.rooms[c.jobRoom];
    let score = 0.9 + (p.c / 100) * 0.8;
    let reason = `on shift at ${room.name}`;
    if (c.morale < 300) { score -= 0.45 * (1 - p.c / 100); reason = `on shift at ${room.name}, but morale is low`; }
    out.push({ type: 'work', score, reason, room: c.jobRoom });
  }
  // Socialise
  {
    const lonely = 1 - n.social / 1000;
    let score = lonely * 1.2 * (0.5 + p.e / 100);
    let reason = n.social < 300 ? `lonely (social ${pct(n.social)})` : 'wants some company';
    if (c.friends.length && n.social < 600) reason += `, hoping to see ${sim.colonists[c.friends[0]].first}`;
    if (c.money < 10) score *= 0.7;
    out.push({ type: 'social', score, reason });
  }
  // Med bay
  if (n.health < 700) {
    let score = (1 - n.health / 1000) * 3;
    let reason = `feeling unwell (health ${pct(n.health)})`;
    if (s.medicine < 1) { score *= 0.4; reason += ', though the med bay is out of medicine'; }
    out.push({ type: 'med', score, reason });
  }
  // Downtime
  out.push({ type: 'home', score: 0.25, reason: 'nothing pressing, heading back to their bunk' });
  out.push({ type: 'wander', score: 0.12 + (p.o / 100) * 0.22, reason: 'restless, walking the corridors' });

  // A little personal noise so identical people don't move in lockstep.
  for (const o of out) o.score += sim.rng.float() * 0.06;
  out.sort((a, b) => b.score - a.score);
  return out;
}
