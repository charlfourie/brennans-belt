# Distillation: from 90 people to a few dozen numbers

The full sim simulates every colonist, minute by minute. That costs about **28 ms per station-day**: fine for one station, far too slow for a galaxy of them. The coarse model (`core/coarse.js`) runs the same station with **groups instead of people, one tick per day**. It costs about **16 µs per station-day (about 1,700× faster)** and its whole state fits in **about 1.2 KB**.

The point is that the coarse model is not a guess. It is the full sim, compressed.

## What is shared and what is fitted

**Shared exactly.** Anything that is a rule, not behaviour, lives in `core/rules.js` and `core/policy.js` and both models use the same code: production rates, wear and repair, prices, what a tender buys and sells, wages, the Collective's levy and subsidies, incident odds, the administrator's roster (including planned crew sizes), crisis and evacuation rules.

**Fitted from the full sim.** Anything that comes out of people's choices is measured by running the full sim and fitting it (`tools/distill.js` → `core/coarse-params.js`):

| What | How it is fitted | Fit |
|---|---|---|
| Minutes each worker actually works per day, by job | linear in morale | about 350–410 min; morale barely matters |
| Food, water, meals and bar spending per person per day | averages on days without shortage | 2.8 food, 2.65 water |
| Average health tomorrow | linear in today's health and hours without air, water or food | R² 0.64 |
| Average morale tomorrow | linear in today's morale, fear (stock cover and recent deaths), late wages, health, friendships, rivalries | R² 0.92 |
| Friendships and rivalries per person | drift toward a ceiling | R² 0.997 |
| Share of people who leave on a tender | table by average morale, calm vs crisis | from about 1,000 departures |
| Deaths from shortage | table by average health | |

## The stress scenarios

Fitting on calm stations only would teach the model nothing about trouble, so the full sim was run under eleven scenarios (`SCENARIOS` in `core/rules.js`): baseline, lean (poor, cheap fuel), isolated (tenders half as often), fragile (four times the incidents), crowded, skeleton crew, neglect (two engineers), harsh (several of these together), drought (poor ice yield), depleting (the ice seam runs out, so the station is evacuated) and squeezed.

Training used seeds 1–5 for 120 days in every scenario (55 runs).

## Validation on stations it never saw

`tools/validate.js` runs held-out seeds 11–14 of the full sim and 40 seeds of the coarse model per scenario, and compares the average trajectories over 120 days. The table shows the average gap as a percentage of each measure's range (population 104, morale 1000, food 2400, water 4500, air 700, condition 1000, credits 150,000), and how often stations ended the run abandoned.

| Scenario | pop | morale | food | water | o2 | condition | credits | left | Abandoned |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| baseline | 0.5% | 0.8% | 4.8% | 5.5% | 1.3% | 0.2% | 4.4% | 0% | 0% → 0% |
| lean | 2.1% | 0.8% | 8.6% | 6% | 1.1% | 0.3% | 7.4% | 0% | 0% → 0% |
| isolated | 1% | 0.6% | 8.4% | 5.2% | 1.1% | 0.3% | 7.4% | 0% | 0% → 0% |
| fragile | 1.4% | 0.4% | 1.5% | 9.8% | 3.6% | 0.9% | 8.2% | 0% | 0% → 0% |
| crowded | 0.3% | 0.8% | 0.4% | 6.3% | 4.2% | 0.3% | 8% | 0% | 0% → 0% |
| skeleton | 0.8% | 0.6% | 6.2% | 5.5% | 9.3% | 5.7% | 16.5% | 0% | 0% → 0% |
| neglect | 2.1% | 0.9% | 0.6% | 4.8% | 3.3% | 0.3% | 6.2% | 0% | 0% → 0% |
| harsh | 0.6% | 0.4% | 8.3% | 13% | 2.7% | 0.9% | 9.1% | 0% | 0% → 0% |
| drought | 1% | 0.5% | 4.7% | 8.2% | 1.7% | 0.3% | 7.8% | 0% | 0% → 0% |
| depleting | 3.1% | 3.2% | 6.5% | 4.2% | 1.5% | 2.9% | 4.6% | 2.8% | 100% → 100% |
| squeezed | 0.2% | 1.7% | 0.9% | 7.4% | 4.3% | 0.4% | 5.2% | 0% | 0% → 0% |

Population and morale track within about 3%, stocks within about 13% and the books within about 17%. The depleting scenario ends the same way in both: every station evacuated, about 92 people carried out, almost nobody dying.

## What the coarse model cannot do

- **Individual stories.** No names, friendships or reasons, by design. Log lines in the game can be written from the station's numbers when the player docks.
- **Within-day timing.** A tender docks, unloads and leaves within one day. Shortages are measured in estimated hours, not exact ones.
- **Medicine use** is not modelled yet, so the coarse model buys less medicine than the full sim.
- **The tails.** Fits come from 55 runs; rare chains of disasters are better tested in the full sim.

## Re-running it

```sh
node tools/distill.js --fresh    # run the full sim across scenarios and refit (about 1.5 minutes on 2 cores)
node tools/validate.js --fresh   # held-out comparison (about 1.5 minutes)
```

Change the full sim, re-run both, and the coarse model follows.
