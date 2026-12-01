# Brennan's Belt

A living space-station colony simulation. One station, its people, and the supply line that keeps them alive.

Seventy colonists wake up on **Brennan's Belt**, an ice station in the Halvard Reach, years before it goes dark. Each one has a personality, needs, a job and a shift, a bunk, friends, rivals and a short memory. Nothing is scripted: shortages, friendships, feuds, fevers and failing machinery all come out of people and systems running into each other. You watch.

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
- **Determinism.** The whole sim runs from one seed through a random generator whose state can be saved. The same seed always gives the same history, and a run saved halfway and restored ends in exactly the same place.

One tick is one in-world minute.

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
| 1–4 | Speed (1, 4, 15, 60 minutes per frame) |
| E | Station dashboard |
| L | Legend |
| N | New random seed |
| Esc | Close the inspector |
| Click | Inspect a colonist or a module |

Add `?seed=42` to the observer URL to pick a world.

## Layout

```
core/
  rng.js       seeded random generator with saveable state
  names.js     name pools
  station.js   deck-plan generation and module types
  ai.js        utility scoring with reasons
  sim.js       the simulation: colonists, machines, ships, books, events, save/restore
observer/      the browser view (canvas deck plan, feed, inspector, dashboard)
run.js         headless runner
build.js       bundles the observer into dist/brennans-belt.html
```

The core has no browser code, so the same simulation runs in Node and in the page.

## Roadmap

1. ~~Core loop: colonists, needs, jobs, machines, supply ships, event feed~~
2. Population quotas and permits: children, moving berths and changing jobs need permission; a black market in permits
3. Station life cycle: thriving, strained, declining, evacuation, abandoned, re-founded
4. Record, replay and fork interventions in the observer
5. Androids as the uncounted workforce, and rare LLM-written log lines for big moments
6. Distilling the station into a small model (groups instead of people, fitted from runs of this sim) that every station in [The Charted Dark](https://charl.space)'s galaxy can run

## Credits

Brennan's Belt's design principles are inspired by [Emergent City](https://github.com/xor-droid/emergent-city) by xor-droid: agents with personality and needs, a utility AI that records its reasons, systems that emerge instead of being scripted, deterministic seeded runs, and an event feed you can read. No code or assets were taken from it; it is a fresh implementation in JavaScript.

## License

MIT. See [LICENSE](LICENSE).
