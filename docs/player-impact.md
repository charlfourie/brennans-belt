# What a player changes

Brennan's Belt runs without anyone in it. This is the first look at what happens when someone steps in: a passing ship's crew (in The Charted Dark, the tender Tern) that docks, does one thing, and leaves.

The question behind it is the one for any world that runs by itself: **how much can one player bend it, how long does the bend last, and how much of what changes is really theirs?**

## How it's measured

`core/actions.js` gives the player seven things to do. Each one is applied between minutes and never draws on the sim's random generator, so it changes the run only through what it actually does.

| Action | What it does |
|---|---|
| `deliver` | unloads goods free of charge (medicine by default; `good=water`, `food` or `o2`) |
| `repair` | the ship's engineer brings the most worn modules up to 900 |
| `treat` | the ship's medic sees everyone below 75% health |
| `fund` | pays 15,000 cr into the station's books |
| `listen` | the crew spends an evening with the eight unhappiest people |
| `recruit` | hires away the four most diligent workers |
| `divert` | buys up the next tender's cargo, so it arrives three days late |

`tools/impact.js` runs a station up to the moment the player arrives and saves it there. Then it runs that save forward several times: once without the player, once for each action, and once with a **placebo**, a change of one point of hunger on one person. It compares each run with the one where the player never came, over 40 days:

- **routine change:** the share of person-hours (sampled every hour on days 1, 7, 30 and 40 after the visit) where someone is doing something different;
- **fates:** which of the people who were there at the visit are still here, gone or dead;
- **friendships** among those people;
- **the station:** population, deaths, departures, shortage hours, morale, and whether it goes dark.

The placebo matters. The sim is chaotic, so any change at all reshuffles the details sooner or later. The placebo shows how much of a difference is just that reshuffling, and how much belongs to the action.

The player arrives at one of three moments: a fixed day (the station is calm), the **first sign of fear** (low cover of air, food or water, or a recent death), or the **first real shortage** (the galley, the taps or the air nearly empty). Experiments ran on 5–12 seeds each; the tables are in [`data/impact/`](../data/impact/).

## What it found

### 1. Unneeded help changes nothing at all

On a calm ice station, delivering medicine, repairing kit, treating the sick or paying into the books left the station **identical to the minute** for 40 days ([ice-calm](../data/impact/ice-calm.md)). People only react to thresholds: an empty galley, dry taps, fear for the air, late wages. Extra stock just means the next tender order is smaller. `treat` did nothing in almost every experiment because, outside a fever, nobody is below 75% health.

The world absorbs help it doesn't need. That's good for a game where the player is a small cog: you can't trivially warp a healthy station. It also means the player has to read *what* a station is short of.

### 2. Daily routines are only predictable for about a week

The placebo, one point of hunger on one person, changed almost nothing on day 1 (0–6% of person-hours), a fifth to a third of everyone's hours by day 7, and **about 35% by day 30**, where it levels off. Friendships among the same people differed by about a quarter. Social actions (`listen`, `recruit`) shift routines at once (25–33% on day 1), but after a week they are no more different from the original than the placebo is.

So after a week, the exact hour-by-hour life of a station is effectively new, whatever the player did. The specific person you see in the galley at 07:00 on your next visit is chaos, not consequence.

### 3. Aggregates carry the player's impact, individuals don't

Population, deaths, shortages and survival respond to the action in a consistent direction across seeds. *Which* people are affected does not: on the hardest-hit stations, the placebo alone gave 7–15 people a different fate (alive, gone or dead) with no net change in numbers. Chance swaps who dies and who leaves.

### 4. Near the edge, one visit decides whether a station lives

Stressed stations are bimodal: over 40 days they either hold (70–100 people) or empty out. Near that tipping point a single visit flips the outcome:

| Mine with too few engineers (`neglect`): 9 stations, 5 of which empty out without help; help at the first sign of fear ([table](../data/impact/mine-neglect-fear.md)) | Stations saved |
|---|---|
| deliver 600 food | 5 |
| repair 6 modules, every 5 days | 5 |
| deliver 1,500 water | 4 |
| repair 6 modules, once | 3 |
| deliver 300 oxygen | 3 |
| fund 15,000 cr | 2 |
| recruit 4 workers away | 1 |
| listen, placebo | 0 |

The placebo never flipped a station in these runs, so the saves are real. But right at the edge, almost *any* meaningful disturbance flips it, helpful or not. One emptying farm ([farm-harsh-shortage](../data/impact/farm-harsh-shortage.md), seed 3) was saved by four unrelated actions: water, treating the sick, an evening in the commons, and hiring four workers away. On other farms, hiring away saved one station and emptied three. At the edge, a single run doesn't show whether the player's choice was right, only that the player was there.

### 5. Early beats late; sustained beats one-off

The same mines, helped at the **first real shortage** instead of the first sign of fear ([mine-neglect-shortage](../data/impact/mine-neglect-shortage.md)): one repair saved none of six; repairs every five days saved five. Food saved one, water none. Help that arrives while people are only afraid is worth far more than help that arrives once the galley is empty, and a station whose problem is structural (too few engineers) needs a regular run rather than a single visit.

### 6. Help only works if it fixes the cause

Regular repairs saved neglected mines but did nothing for a farm that was going dark because its money was draining away ([farm-harsh-shortage](../data/impact/farm-harsh-shortage.md)). There, paying into the books helped (+6.8 people on average); deliveries mostly moved the collapse by a few days, earlier or later. Buying time is not the same as changing the outcome.

### 7. Harm is more reliable than help

`divert` (making the tender three days late) sent 4 of 10 struggling farms dark that would otherwise have survived the window. `recruit` always costs at least the four people hired, and on calm ice stations about six (fewer newcomers follow). Breaking something is easier than fixing it.

### 8. Most people who remember the player have left

Every action records who it touched in `sim.player.ties`. That record survives the colonist's short eight-line memory, their leaving and their death, and it is saved. On a dying mine, a water delivery touched 73 people; 40 days later 18 were still there, 54 had left and one had died. Help that delays a collapse doesn't stop people leaving, so the people who remember the player are scattered. That is the hook for meeting them again at another station.

## What this means for the bigger game

- **Show impact as aggregates.** The player's mark shows up in whether a station holds, how many stay and how short it runs, not in who is doing what at 07:00. Feedback should be built on those numbers.
- **The switch between people and averages is safe beyond a week.** Since nobody (player included) can tell one week-old reshuffle from another, a station can be folded into averages when the player leaves and unfolded into fresh individuals when they return. **The exceptions are the people with ties to the player:** they must be kept as real individuals.
- **Make the edge visible.** Impact is biggest just before a station tips, so the world has to signal fear early (comms tone, rationing, a relief call). Late help mostly buys time.
- **Read the cause.** Since unneeded help is absorbed, the player's skill is diagnosing what a station actually lacks: kit, water, money or people.
- **Credit the player fairly.** At the edge, almost any disturbance can tip a station. A deterministic sim can afford to check: run the "without you" branch, plus a few placebo branches with the small model, and tell the player only what reliably comes from them ("without the Tern, Kessler Deep would have gone dark by day 45").

## Limits

- 5–12 seeds per experiment, and every comparison is over 40 days. That's enough to see directions and sizes, not to pin down rates.
- Ties are recorded but don't yet change behaviour: gratitude or grudges don't affect morale, leaving or friendships.
- `recruit` and `divert` change the station, but the player doesn't gain or lose anything; there is no player economy here.
- Stations dark at the end of the window may only be later to fall; stations that hold may still fall after it.

## Running it

```sh
# Calm ice station, player on day 10, all actions, 12 seeds
node tools/impact.js --seeds 1-12 --day 10 --after 40

# Struggling mine, player at the first sign of fear; actions can carry arguments and repeat
node tools/impact.js --type mine --scenario neglect --when crisis --day 0 --seeds 1-10 \
  --actions repair:modules=6,repair:modules=6:every=5,deliver:good=food:qty=600,divert \
  --md out.md --json out.json
```

`--when` is `day`, `crisis` (first sign of fear) or `shortage` (first real shortage). The full sim costs about 28 ms per station-day, so ten seeds with ten actions over 40 days take about five minutes. `node run.js --check` also checks that a player visit replays identically and survives save and restore.

```js
import { act, remembered } from './core/actions.js';
act(sim, 'deliver', { good: 'water', qty: 1500 }); // then keep stepping
remembered(sim);  // who the player touched, and whether they're here, gone or dead
```
