# Station types: what we learned

Brennan's Belt started as one ice station. It now runs five kinds of station, matching The Charted Dark's station types:

| Type | Example | Main industry | Sells | Has to import |
|---|---|---|---|---|
| Ice | Brennan's Belt | ice plant (melts its own ice seam) | fuel, spare water | parts, medicine, some food |
| Mining | Kessler Deep | mine head (ore seam) | ore, titanium, fuel | water, most food, parts, medicine |
| Refinery | Ostrava Wells | refinery (gas well, uses water) | fuel, helium-3 | water, most food, parts, medicine |
| Farm | Greenhold | large hydroponics | food, fuel | water, parts, medicine |
| Trade hub | Halvard Crossing | workshops (ore and titanium into parts) and a pharmacy lab | parts, medicine, fuel; earns trade fees | water, ore, titanium, most food |

Every station has the same people, life support, galleys, med bays, docks and engineers. What changes is set in `STATION_TYPES` in `core/rules.js`: modules, crews, production lines, what it sells and keeps back, what it orders from tenders, and how much of its own food it aims to grow. Both the full sim and the small model read the same definitions.

## Rules the new types needed

Stations without their own ice exposed problems the ice station never had:

- **Water orders scale with headcount.** Importing stations order enough water for six days at their current population. With a fixed order, a refinery grew until tenders could not keep up, and in one run 96 of 104 people died of thirst between deliveries.
- **Industry gives up water before people do.** Farms, refineries and labs stop drawing water below the reserve, so drinking water and life support come first.
- **Newcomers need supplies, not just bunks.** The administrator only admits newcomers when there are at least 3 days of air, 4 of food and 3 of water in the tanks. This gives each station a natural carrying capacity set by its supply line.
- **Dehydration is slower** (about two days to death instead of one), giving relief tenders time to arrive.
- **Tenders stop calling at a station that has gone dark.**
- **A mine or refinery whose seam runs out is evacuated straight away**; an ice station holds on until its water runs low.

With these in place, failing stations empty out by people leaving rather than dying.

## Does behaviour transfer between station types?

The full sim was run for every type under all eleven stress scenarios (165 training runs). Behaviour was then fitted twice: once per type, and once pooled across all types.

**What each type's people learned:**

| Station type | Calm morale | Fear (morale per worry point) | Late wages | Morale pull per day | Food per head | Friends ceiling |
|---|---:|---:|---:|---:|---:|---:|
| ice | 737 | -0.88 | -76 | 0.67 | 2.783 | 3.71 |
| mine | 722 | -0.95 | -86 | 0.75 | 2.834 | 3.62 |
| refinery | 735 | -0.96 | -77 | 0.76 | 2.767 | 3.73 |
| farm | 748 | -0.95 | -94 | 0.75 | 2.941 | 4.1 |
| hub | 728 | -0.97 | 0 | 0.70 | 2.966 | 3.73 |
| all types | 734 | -0.98 | -80 | 0.72 | 2.853 | 3.78 |

People behave almost the same everywhere: morale settles around 720–750 on a calm station, each point of fear costs about the same, late wages hurt by about 80. (The trade hub shows no effect of late wages only because its fees meant wages were never late in training.) Differences between station types come from the rules (what they make, buy and sell), not from the people.

**How well the small model tracks the full sim on held-out stations** (average trajectory error over the eleven scenarios, as % of each measure's range; one pooled behaviour model, with the per-type model in brackets):

| Station type | pop | morale | food | water | o2 | credits | Abandoned (full → small) |
|---|---:|---:|---:|---:|---:|---:|---:|
| ice | 1.9% (2%) | 1.8% (1.5%) | 7.9% (8.9%) | 9.4% (9.5%) | 5.3% (4.8%) | 5.4% (6%) | 9% → 9% |
| mine | 7% (6.5%) | 5% (5%) | 12.2% (11.5%) | 12.7% (12.7%) | 10.2% (11.5%) | 7.7% (7.5%) | 0% → 6% |
| refinery | 6.5% (3.4%) | 4.9% (3.5%) | 11.4% (7.6%) | 13.4% (13.3%) | 10.6% (6.8%) | 7.4% (7.7%) | 5% → 9% |
| farm | 8.1% (9%) | 7.1% (7.7%) | 13.5% (13.9%) | 12.7% (12.7%) | 11.2% (10.9%) | 9% (9.7%) | 23% → 20% |
| hub | 6.8% (7.1%) | 7.9% (7.5%) | 11% (13.4%) | 10.5% (9.8%) | 9.7% (10.1%) | 5.9% (5.8%) | 14% → 5% |

## What this means for The Charted Dark

1. **One behaviour model is enough.** A pooled model does as well as a model per type, so every station in the galaxy can share one set of fitted behaviour and differ only in its rules. Adding a new station type means writing its rules, not refitting people.
2. **Stations that live on imports are harder to predict.** The ice station is tracked within about 2% on population; importing stations within about 7%. They run close to the limit of what tenders can supply, where small differences in delivery timing decide whether a station holds or empties. The small model misses some collapses (trade hubs: 14% abandoned in the full sim, 5% in the small model) and invents a few (mines: 0% and 6%).
3. **Water and ice will be a major trade good.** Every non-ice station's population is capped by its water deliveries. In the galaxy economy this makes ice stations, and the haulers serving them, critical, and gives the player reliable work.
4. **Farms and trade hubs are the fragile ones.** Mines and refineries earn comfortably; farms and hubs run on thin margins and are first to empty under stress. That fits the design's push for factions to subsidise critical producers.

## Known gaps

- Each scenario cell has only two held-out full-sim stations, so abandonment rates move in steps of 50%; read them as a rough guide.
- The health model is a straight line, and its fitted recovery speed varies a lot between types (0.37–0.89 per day). That suggests a curved relationship rather than a real difference between types.
- `core/fleet.js` (the fast column-by-column runner) handles ice stations only. Other types run in `core/coarse.js`, which is about ten times slower per station but still cheap.

Re-run everything with `node tools/distill.js --fresh` (about 5 minutes on 2 cores) and `node tools/validate.js --fresh` (about 3.5 minutes).
