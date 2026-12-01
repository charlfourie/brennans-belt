# Running thousands of stations

The small model (`core/coarse.js`) keeps each station as an object and steps it one day at a time. `core/fleet.js` runs the same model for a whole fleet of stations, built for speed:

- **Column by column.** Every field (every station's food, every station's air, each job's head count, each module's condition…) is one typed array, with one slot per station. There are no per-station objects and no allocations in the daily step, and a station's whole state is **458 bytes**.
- **Exact.** `stepFleet()` is a line-by-line port of `coarse.js`, including each station's own random number stream. Station *i* of a fleet produces exactly the same numbers as `createCoarse(seed_i, opts_i)`. The benchmark checks 110 stations every day for a year: none differ.
- **Parallel.** Each station draws from its own random stream, so a fleet split across worker threads gives the same results as one thread, number for number.
- **Catch-up.** `catchUp(fleet, i, days)` moves a station nobody is watching forward in big steps (see below).

## Benchmark

2,000 stations of mixed scenarios, one simulated year, on a 2-core machine (`node tools/bench.js 2000 365`):

| Way of running | Time | Per station-day |
|---|---:|---:|
| `coarse.js`, one object per station | 7.6 s | 10.5 µs |
| fleet, daily, 1 thread | 1.07 s | 1.46 µs |
| fleet, daily, 2 threads (identical results) | 0.77 s | 1.06 µs |
| fleet, catch-up jumps | 0.48 s | 0.66 µs |
| catch-up, steps ending at tenders only | 0.38 s | 0.52 µs |

For comparison, the full sim with individual people costs about 28,000 µs per station-day. A thousand-station galaxy now runs a year in about half a second, and a century in under a minute on one core. Threads help less than they could here because each worker pays a fixed start-up cost and the machine has two cores; the gain grows with fleet size and cores.

## Catch-up jumps

When nobody is watching a station, `catchUp()` moves it forward from event to event instead of day by day:

- A step ends when a tender falls due (trade timing drives the books) or an incident strikes, and is never longer than 14 days. Calm stations take steps of several days.
- Incidents are drawn in advance: one random number gives the waiting time to the next incident, instead of 24 checks a day.
- Within a step, production and use are held at their current rates; tanks fill or empty and overflow at the end.
- Morale, health and friendships follow a straight-line daily rule (tomorrow = a + b × today), so k days of it is one formula: x after k days = x* + bᵏ(x₀ − x*), where x* is where it settles.
- Deaths over the step are one binomial draw rather than one random number per person per day.

Catch-up is statistically like daily stepping, not identical. Compared with daily stepping over 120 days (40 stations per scenario, catch-up called in 10-day jumps, gap as a percentage of each measure's range):

| Scenario | pop | morale | food | water | o2 | condition | credits | Abandoned |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| baseline | 0.3% | 0.3% | 0.3% | 3.6% | 1.2% | 0.1% | 5.7% | 0% → 0% |
| lean | 0.3% | 0.4% | 0.5% | 3.6% | 0.9% | 0.1% | 2.2% | 0% → 0% |
| isolated | 0.2% | 0.3% | 0.5% | 2.9% | 2.5% | 0.2% | 7.9% | 0% → 0% |
| fragile | 0.5% | 0.2% | 0.7% | 3.2% | 1.7% | 0.3% | 4.3% | 0% → 0% |
| crowded | 0.1% | 0.5% | 1.9% | 4.8% | 4.2% | 0.9% | 18.4% | 0% → 0% |
| skeleton | 1% | 0.2% | 2.1% | 2.4% | 3.1% | 0.7% | 4.7% | 0% → 0% |
| neglect | 0.3% | 0.4% | 1.3% | 3.8% | 4.3% | 1.1% | 12.3% | 0% → 0% |
| harsh | 0.7% | 0.2% | 1.2% | 3% | 1.2% | 0.2% | 1.9% | 0% → 0% |
| drought | 0.3% | 0.3% | 2.2% | 2.4% | 4.2% | 0.7% | 10.7% | 0% → 0% |
| depleting | 1.5% | 2.2% | 1.2% | 3% | 2.4% | 2.9% | 8% | 100% → 100% |
| squeezed | 0.2% | 0.6% | 1.3% | 3.2% | 2.7% | 1.2% | 4.7% | 0% → 0% |

Population, morale and stocks stay within about 5%. Credits drift more (up to about 18%) because spending, wages and the levy are applied per step rather than per day. That's acceptable for a station nobody is watching; once Tern arrives, the station switches back to daily steps and its books keep running exactly.

## How to use it

```js
import { createFleet, stepFleet, catchUp, stationSummary } from './core/fleet.js';
const fleet = createFleet(stations.map((s) => ({ seed: s.seed, opts: s.opts })));
stepFleet(fleet, 1);                  // every station, one day, exactly like coarse.js
catchUp(fleet, i, 30);                // one dormant station, 30 days in a few steps
stationSummary(fleet, i);             // plain numbers to read back
```

A galaxy would keep active stations (near Tern, or in the active region) on `stepFleet` and let the rest fall behind, calling `catchUp` when they're next needed: when Tern docks, when a tender from elsewhere arrives, or on a slow background sweep.

## What's next for speed

- **The full sim** could move to event-driven people (each colonist sleeps in a queue until their next decision, needs computed from rates when read); a typical gain for agent sims like this is 10–50×. It's the lab, not the game, so it can wait.
- **A monthly model** for the most distant stations could be fitted from the daily one, the same way the daily one was fitted from the full sim.
- **WebAssembly** for the daily step is only worth it if profiling shows the JavaScript is the limit at the galaxy's real size.
