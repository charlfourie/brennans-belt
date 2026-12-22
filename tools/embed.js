// Bundles the station core into one classic script for a web page: node tools/embed.js out.js
// It runs one visit and reports each day. Loaded as a Worker it answers messages;
// loaded with a <script> tag it puts StationVisit on window.
import { readFileSync, writeFileSync } from 'node:fs';
const order = ['rules', 'rng', 'names', 'station', 'echo', 'ai', 'policy', 'sim', 'actions'];
let js = '';
for (const k of order) {
  const names = [];
  const src = readFileSync(new URL(`../core/${k}.js`, import.meta.url), 'utf8')
    .replace(/^import \* as (\w+) from '\.\/(\w+)\.js';$/gm, (_, n, p) => `const ${n} = __m.${p};`)
    .replace(/^import \{([^}]+)\} from '\.\/(\w+)\.js';$/gm, (_, l, p) => `const {${l.replace(/(\w+) as (\w+)/g, '$1: $2')}} = __m.${p};`)
    .replace(/^export (function|const|class|let) (\w+)/gm, (_, kw, n) => { names.push(n); return `${kw} ${n}`; });
  js += `__m.${k} = (() => {\n${src}\nreturn { ${names.join(', ')} };\n})();\n`;
}
const out = `/* Brennan's Belt station core, bundled for the page. MIT. https://github.com/charlfourie/brennans-belt */
(function (scope) {
'use strict';
const __m = {};
${js}
const { createSim, runDays, snapshot, restore, step, DAY } = __m.sim, { act } = __m.actions, { opinionOf } = __m.echo;
const here = (c) => c.alive && !c.gone;
const look = (sim) => ({
  morale: sim.history.length ? sim.history[sim.history.length - 1].morale : 0,
  people: sim.colonists.filter(here).map((c) => ({ id: c.id, name: c.name, v: Math.round(opinionOf(sim, c.id)), hops: sim.player && sim.player.opinions && sim.player.opinions[c.id] ? sim.player.opinions[c.id].hops : -1,
    from: sim.player && sim.player.opinions && sim.player.opinions[c.id] && sim.player.opinions[c.id].from !== null ? sim.colonists[sim.player.opinions[c.id].from].name : null })),
  rivals: sim.counters.rivalries, friends: sim.counters.friendships,
});
// { seed, action, args, gossip, days } -> onDay(state) for day 0..days, one timeslice each
function visit(o, onDay) {
  let stop = false;
  const base = createSim(o.seed);
  while (base.tick < 10 * DAY + 18 * 60) step(base);
  const snap = snapshot(base), you = restore(snap);
  you.opts.echo = { feel: true, gossip: o.gossip, events: true };
  let result = '';
  if (o.action) result = act(you, o.action, o.args || {});
  let day = 0;
  onDay({ day, result, with: look(you), without: look(base), echoes: [] });
  (function next() {
    if (stop) return;
    runDays(base, 1); runDays(you, 1); day++;
    onDay({ day, with: look(you), without: look(base), echoes: ((you.player && you.player.echoes) || []).slice() });
    if (day < o.days) setTimeout(next, 0);
  })();
  return () => { stop = true; };
}
if (typeof document === 'undefined') {
  let cancel = null;
  scope.onmessage = (e) => { if (cancel) cancel(); cancel = visit(e.data, (s) => scope.postMessage({ run: e.data.run, ...s })); };
} else scope.StationVisit = visit;
})(typeof self !== 'undefined' ? self : globalThis);
`;
writeFileSync(process.argv[2], out);
console.log(`${process.argv[2]}: ${(out.length / 1024).toFixed(0)} KB`);
