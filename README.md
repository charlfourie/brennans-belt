# Brennan's Belt

A living space-station colony simulation. One station, its people, and the supply line that keeps them alive.

Seventy colonists wake up on **Brennan's Belt**, an ice station in the Halvard Reach, years before it goes dark. The same sim also runs a mining station, a fuel refinery, a farm and a trade hub. Each one has a personality, needs, a job and a shift, a bunk, friends, rivals and a short memory. Nothing is scripted: shortages, friendships, feuds, fevers and failing machinery all come out of people and systems running into each other. You watch.

![The observer view](docs/observer.png)

## What's simulated (phase 1)

- **Colonists** with five personality traits (openness, diligence, outgoing, agreeable, anxious), five needs (fullness, hydration, energy, social, health) and morale.
- **A utility AI that explains itself.** Every few minutes each colonist scores their options (work, eat, drink, sleep, socialise, med bay, downtime) and picks the best. The winning option carries a plain-language reason: *"on shift at Ice plant D7"*, *"hungry, but the galleys are out of food"*. The inspector shows the reason and the options they weighed.
- **The station's machines.** Ice crackers turn the belt's ice into water, growers turn water into food, life support turns water into oxygen and fuel. Modules wear down, and engineers repair them with spare parts, prioritising whatever the station is short of.
- **The supply line.** A tender docks every 4–6 days (sometimes late). It buys the station's fuel and spare water, and sells food, water, oxygen, parts and medicine, as far as the books allow. Dock hands and storekeepers unload it. When things get desperate, the station calls a relief run.
- **Relationships.** People who spend time together build familiarity and affinity, shaped by their personalities. Friends lift each other's mood, rivals drag it down and sometimes have it out in public.
- **Things go wrong.** Pump failures, a thinning ice seam, fevers, micrometeorite strikes, held-up tenders. And occasionally right: a rich ice pocket.
- **People come and go.** Unhappy colonists take passage out on the next tender. Newcomers arrive to fill the jobs the station is short of, if there are bunks and morale is decent.
- **Books and a money ledger.** Wages, meals, bar tabs, sales, purchases, the Halvard Collective's weekly levy and its emergency subsidies. Money can only enter or leave through a named cause; anything else shows up as *untracked*, and it should always be zero.
- **Station types.** Ice, mining, refinery, farm and trade hub, each with its own modules, crews, production lines, exports and imports. Stations without their own ice depend on water deliveries, which caps how many people they can hold. See [docs/station-types.md](docs/station-types.md) for what changes between types and what doesn't.
- **Management.** Each day the administrator reassigns up to two people to whatever the station is short of: growers when food runs low, engineers when kit is failing, crews sized to what the population needs. Fear of running out of air, food or water, and recent deaths, weigh on morale. If the ice runs out, the Halvard Collective orders an evacuation and sends tenders until the station goes dark.
- **Determinism.** The whole sim runs from one seed through a random generator whose state can be saved. The same seed always gives the same history, and a run saved halfway and restored ends in exactly the same place.

One tick is one in-world minute.

## The small model

The full sim costs about 28 ms per station-day. `core/coarse.js` runs the same station with groups instead of people, one tick per day, at about 16 µs per station-day and 1.2 KB of state, so every station in a galaxy can run one. It shares every fixed rule with the full sim and learns the behaviour (attendance, consumption, morale, health, leaving) from runs of it across five station types and eleven stress scenarios. One behaviour model works for every station type. On held-out stations it tracks population within about 2% for ice stations and about 7% for stations that live on imports. See [docs/distillation.md](docs/distillation.md).

For many ice stations at once, `core/fleet.js` stores the small model column by column in typed arrays (458 bytes per station). It gives exactly the same numbers as `coarse.js` at about 1.5 µs per station-day, splits across worker threads with identical results, and can move dormant stations forward in big catch-up steps at about 0.7 µs per station-day. A thousand-station galaxy runs a year in about half a second. See [docs/scaling.md](docs/scaling.md).

```js
import { createCoarse, runCoarse, saveCoarse } from './core/coarse.js';
const station = createCoarse(42, { type: 'mine', shipGap: 1.5 });   // same options as the full sim
runCoarse(station, 365);                               // a year in a few milliseconds
const save = saveCoarse(station);                      // about 1.2 KB
```

## Running it

No dependencies, no build step needed for development. Node 18 or newer.

```sh
# Watch it: serve the repo root with any static server, then open /observer/
npx serve .            # or: python3 -m http.server

# Or build a single self-contained file you can open straight from disk
node build.js          # writes dist/brennans-belt.html

# Run it headless: daily figures, the ledger and the last events
node run.js --seed 3 --days 180
node run.js --seed 3 --days 60 --check   # also checks determinism and save/restore
```

### Observer controls

| Key | Action |
|---|---|
| Space | Pause |
| 1–5 | Speed (1, 4, 15, 60, 240 minutes per frame) |
| B | Books tab |
| "New station" button | New random seed |
| Pause on major events | Stop the clock when someone dies, a module is holed or the station is evacuated |
| Esc | Close the inspector |
| Click | Inspect a colonist or a module |

The log stays readable at speed: minor events (friendships, rivalries, arrivals) fold into a one-line summary per day as you speed up (click to expand), the log holds still while you hover or scroll it with a "new events" pill to jump back, and major events flash up over the ring for a few seconds.

Add `?type=mine&seed=42` to the observer URL to pick a station type and world, or use the type buttons.

## The player

`core/actions.js` lets a visiting ship's crew act on the station: deliver goods, repair kit, treat the sick, pay into the books, spend an evening with the unhappiest people, hire workers away, or delay the next tender. What the player did to each person is kept in `sim.player.ties`, beyond their short memory, their leaving or their death.

`tools/impact.js` measures what that changes: it forks the same station at the moment of the visit and runs it with and without the player, alongside a placebo branch that measures plain chaos. First findings: unneeded help is absorbed without a trace; hour-by-hour routines are only predictable for about a week; the player's impact lives in the aggregates (who holds, who empties out), not in who is where; help at the first sign of fear saves stations that help at the first shortage can't. See [docs/player-impact.md](docs/player-impact.md).

With **echoes** on (`core/echo.js`), people also act on what they remember: opinions of the player move morale, travel by gossip and can end in a walkout or a volunteer crew, each with a record of what caused it. First findings: with gossip one witness is enough; a shared grudge brings a station together; events have to use up the feeling behind them. See [docs/echoes.md](docs/echoes.md).

## Layout

```
core/
  rng.js       seeded random generator with saveable state
  names.js     name pools
  station.js   deck-plan generation and module types
  ai.js        utility scoring with reasons
  rules.js     fixed rules shared by both models: station types, rates, prices, ships, incidents, scenarios
  policy.js    management decisions shared by both models: trade, roster, crisis, evacuation
  sim.js       the full simulation: colonists, machines, ships, books, events, save/restore
  coarse.js    the small model: groups instead of people, one tick per day
  coarse-params.js  fitted behaviour (generated by tools/distill.js)
  fleet.js     the small model for many stations: typed arrays, exact daily step, catch-up jumps
  actions.js   what a visiting player can do, and the ties it leaves with each person
  echo.js      what those ties do afterwards: feelings, gossip and events with causes
observer/      the browser view: the station as a spinning ring
tools/         distill.js (fit the small model), validate.js (check it), bench.js (speed and accuracy), impact.js (with and without the player), echoes.js (being remembered), embed.js (bundle for a web page), runs.js, fit.js
data/impact/   player-impact results
run.js         headless runner
build.js       bundles the observer into dist/brennans-belt.html
```

The core has no browser code, so the same simulation runs in Node and in the page.

## Roadmap

1. ~~Core loop: colonists, needs, jobs, machines, supply ships, event feed~~
2. Population quotas and permits: children, moving berths and changing jobs need permission; a black market in permits
3. Station life cycle: thriving, strained, declining, evacuation, abandoned, re-founded
4. Record, replay and fork interventions in the observer (headless version done: `tools/impact.js`)
5. Androids as the uncounted workforce, and rare LLM-written log lines for big moments
6. ~~Distilling the station into a small model that every station in a galaxy can run~~
7. ~~Station types: ice, mining, refinery, farm, trade hub~~
8. Plugging the small model into [The Charted Dark](https://charl.space)'s economy as each station's source of production, consumption and population

## Credits

Brennan's Belt's design principles are inspired by [Emergent City](https://github.com/xor-droid/emergent-city) by xor-droid: agents with personality and needs, a utility AI that records its reasons, systems that emerge instead of being scripted, deterministic seeded runs, and an event feed you can read. No code or assets were taken from it; it is a fresh implementation in JavaScript.

## License

MIT. See [LICENSE](LICENSE).
