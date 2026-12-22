// Echoes: what the player did, still working in the world after they've gone.
//
// Three layers, each switched on separately so their effects can be told apart:
//
//   feel    what people think of the player moves their morale, and who they get on with
//   gossip  people tell each other; opinions reach those who never met the player
//   events  enough people feeling the same way do something about it, and the event
//           keeps a list of what caused it, back to the visit
//
//   createSim(seed, { echo: { feel: true, gossip: true, events: true } })
//
// Off by default. Echoes have their own random stream, so a station nobody has
// visited runs exactly the same with them on or off. The state is plain data in
// sim.player, so it is saved and restored with everything else.

import * as R from './rules.js';
import { Rng } from './rng.js';

export const ECHO = {
  PER_POINT: 30,        // opinion (−100..100) from one point of help or harm, first hand
  HALF_LIFE: 30,        // days for an opinion to fade by half
  MORALE: 1.2,          // morale target per point of opinion (±120 at the extremes)
  AFFINITY: 0.8,        // how much agreeing or disagreeing about the player shifts a chat
  TALK_MIN: 10,         // opinions weaker than this aren't worth mentioning
  TRUST: { friends: 0.5, '': 0.2, rivals: 0 }, // share of the gap a listener closes
  RETOLD: 0.8,          // each retelling is a little weaker than what was heard
  STRONG: 20,           // an opinion strong enough to act on
  SHARE_WALKOUT: 0.2,   // share of the crew with a strong grudge before a walkout
  SHARE_VOLUNTEER: 0.2, // share with strong gratitude before people volunteer
  GAP: 7,               // days before the same kind of event can happen again
  SPEND: 0.5,           // share of the feeling an event uses up; at 0 one visit can set off events for weeks
  WALKOUT_HOURS: 24,
  VOLUNTEER_FIX: 60,    // condition points volunteers put back on the most worn modules
};

const living = (sim) => sim.colonists.filter((c) => c.alive && !c.gone);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const cfg = (sim) => ({ ...ECHO, ...(sim.opts.echo?.tune ?? {}) });

export function opinionOf(sim, id) { return sim.player?.opinions?.[id]?.v ?? 0; }

// Someone saw it happen. Called whenever a tie is recorded.
export function witness(sim, c, weight, visit) {
  if (!sim.opts.echo) return;
  const book = (sim.player.opinions ??= {});
  const o = (book[c.id] ??= { v: 0, hops: 0, from: null, day: Math.floor(sim.tick / R.DAY), visit });
  o.v = clamp(o.v + weight * cfg(sim).PER_POINT, -100, 100);
  o.hops = 0; o.from = null; o.visit = visit;
}

// Two people talk. Returns a small shift in how well it goes.
export function talk(sim, a, b, state) {
  const E = sim.opts.echo;
  const book = sim.player?.opinions;
  if (!E || !book) return 0;
  const K = cfg(sim);
  const oa = book[a.id], ob = book[b.id];
  if (E.gossip) {
    // Whoever feels more strongly does the telling. First-hand opinions don't bend to rumour.
    const [src, dst, to] = Math.abs(oa?.v ?? 0) >= Math.abs(ob?.v ?? 0) ? [oa, ob, b] : [ob, oa, a];
    const teller = src === oa ? a : b;
    const trust = K.TRUST[state] ?? K.TRUST[''];
    if (src && Math.abs(src.v) >= K.TALK_MIN && trust > 0 && !(dst && dst.hops === 0)) {
      const heard = src.v * K.RETOLD;
      if (!dst) book[to.id] = { v: heard * trust, hops: src.hops + 1, from: teller.id, day: Math.floor(sim.tick / R.DAY), visit: src.visit };
      else if (Math.sign(heard) !== Math.sign(dst.v) || Math.abs(heard) > Math.abs(dst.v)) dst.v += (heard - dst.v) * trust;
    }
  }
  if (!E.feel || !oa || !ob) return 0;
  return clamp(oa.v * ob.v / 1000, -1, 1) * K.AFFINITY; // agree: warmer. disagree: colder.
}

// Morale points from what someone thinks of the player.
export function mood(sim, c) {
  if (!sim.opts.echo?.feel) return 0;
  return opinionOf(sim, c.id) * cfg(sim).MORALE;
}

export function onWalkout(sim, c) {
  const w = sim.player?.walkout;
  return !!w && sim.tick < w.until && w.who.includes(c.id);
}

// Once a day: opinions fade, and shared feeling may turn into an event.
// `log` is passed in to keep this file free of imports from the sim.
export function daily(sim, log) {
  const E = sim.opts.echo, p = sim.player;
  if (!E || !p?.opinions) return;
  const K = cfg(sim);
  const fade = Math.pow(0.5, 1 / K.HALF_LIFE);
  for (const o of Object.values(p.opinions)) o.v *= fade;
  if (!E.events) return;

  const crew = living(sim);
  if (crew.length < 5) return;
  const day = Math.floor(sim.tick / R.DAY);
  p.echoes ??= [];
  p.echoRng ??= new Rng(sim.seed ^ 0x5eed).getState();
  const rng = new Rng(0); rng.setState(p.echoRng);
  const last = (kind) => p.echoes.findLast((e) => e.kind === kind)?.day ?? -Infinity;
  const strong = (sign) => crew.filter((c) => opinionOf(sim, c.id) * sign >= K.STRONG);
  // What caused it: the visits these people are holding on to, and how they know.
  const because = (who) => ({
    visits: [...new Set(who.map((c) => p.opinions[c.id].visit))].sort((a, b) => a - b),
    firstHand: who.filter((c) => p.opinions[c.id].hops === 0).length,
    hearsay: who.filter((c) => p.opinions[c.id].hops > 0).length,
  });

  const spend = (who) => { for (const c of who) p.opinions[c.id].v *= 1 - K.SPEND; };
  const angry = strong(-1), glad = strong(1);
  // The further past the threshold, the likelier it is today.
  if (angry.length / crew.length >= K.SHARE_WALKOUT && day - last('walkout') >= K.GAP && rng.chance(angry.length / crew.length)) {
    p.walkout = { until: sim.tick + K.WALKOUT_HOURS * 60, who: angry.map((c) => c.id) };
    for (const c of angry) if (c.act?.type === 'work') c.act = null;
    p.echoes.push({ day, kind: 'walkout', people: angry.length, because: because(angry) });
    spend(angry);
    log(sim, `${angry.length} people have walked off the job over the ${p.name}.`, 'rival');
  }
  if (glad.length / crew.length >= K.SHARE_VOLUNTEER && day - last('volunteers') >= K.GAP && rng.chance(glad.length / crew.length)) {
    const worn = sim.station.rooms.filter((r) => R.WEARS.includes(r.type)).sort((a, b) => a.condition - b.condition || a.id - b.id).slice(0, 3);
    for (const r of worn) r.condition = Math.min(1000, r.condition + K.VOLUNTEER_FIX);
    p.echoes.push({ day, kind: 'volunteers', people: glad.length, because: because(glad) });
    spend(glad);
    log(sim, `${glad.length} people gave up their evening to work on ${worn.map((r) => r.name).join(', ')}. "The ${p.name} did it for us."`, 'friend');
  }
  p.echoRng = rng.getState();
}

// Would this station deal with the player again? Asked before a later visit.
export function welcome(sim) {
  const crew = living(sim);
  if (!sim.opts.echo || !crew.length) return 'neutral';
  const mean = crew.reduce((a, c) => a + opinionOf(sim, c.id), 0) / crew.length;
  return mean <= -8 ? 'refused' : mean >= 8 ? 'welcomed' : 'neutral';
}

// Who has an opinion, and how they came by it.
export function reputation(sim) {
  const K = cfg(sim), book = sim.player?.opinions ?? {};
  const crew = living(sim);
  const known = crew.filter((c) => Math.abs(book[c.id]?.v ?? 0) >= 2);
  const second = known.filter((c) => book[c.id].hops > 0);
  return {
    crew: crew.length, known: known.length, firstHand: known.length - second.length, hearsay: second.length,
    mean: crew.reduce((a, c) => a + (book[c.id]?.v ?? 0), 0) / Math.max(1, crew.length),
    strong: crew.filter((c) => Math.abs(book[c.id]?.v ?? 0) >= K.STRONG).length,
    hops: second.length ? second.reduce((a, c) => a + book[c.id].hops, 0) / second.length : 0,
  };
}
