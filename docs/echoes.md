# Echoes: being remembered

[player-impact.md](player-impact.md) ended with a gap: people remembered the player, but it changed nothing. `core/echo.js` closes it. What the player did becomes an opinion in each person who saw it, and that opinion can do three things, each switched on separately:

- **feel:** it moves their morale, and two people who agree about the player get on better (disagree, worse);
- **gossip:** they tell others, who pass it on, a little weaker each time. First-hand opinions don't bend to rumour;
- **events:** when a fifth of the crew feels strongly, they may walk off the job for a day, or volunteer for repairs. Each event records which visit caused it, and how many people saw it or only heard.

```js
const sim = createSim(1, { echo: { feel: true, gossip: true, events: true } });
```

Off by default. Echoes use their own random stream, so a station nobody has visited runs identically with them on or off, and all earlier results still hold.

## Method

24 ice stations, visited on day 10, compared over 60 days with a run without the player and three placebo runs. The harmful act is `divert`: the player buys the next tender's cargo and it arrives three days late. On 2 of the 24 stations a tender was already docked and the act did nothing, so harm figures use the other 22. The rescue test uses 30 mines with too few engineers, visited at the first sign of fear, over 40 days.

## Findings

**1. One witness is enough, if people talk.** Stations with a walkout within 30 days, out of 22:

| Witnesses | 1 | 2 | 4 | 6 | 8 | 12 | 16 | 24 | 32 |
|---|---|---|---|---|---|---|---|---|---|
| with gossip | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 | 22 |
| without | 0 | 0 | 0 | 0 | 0 | 0 | 22 | 22 | 22 |

The silent case only restates the threshold we set (a fifth of about 75 people). Gossip removes it. From one witness, 61% of the crew had an opinion after a day and everyone by day three. Newcomers who arrive later pick it up too: about 12 of them had an opinion of a player they never met by day 60.

**2. Feeling alone doesn't outlast chance; shared feeling does.** Morale (0–1,000) against the run without the player, mean ± 2 standard errors:

| | days 1–7 | days 8–14 | days 15–30 | days 31–60 |
|---|---|---|---|---|
| kind act, no echoes | +2.2 ± 1.0 | −3.1 ± 5.6 | −3.5 ± 4.6 | +0.2 ± 3.1 |
| kind act, witnesses only | +5.7 ± 0.9 | +3.2 ± 2.2 | +1.9 ± 3.2 | +1.9 ± 4.0 |
| kind act, everything on | +21.9 ± 1.3 | +27.3 ± 3.8 | +27.9 ± 4.0 | +20.5 ± 3.9 |
| harm, witnesses only | −11.2 ± 4.8 | −8.5 ± 5.8 | −6.8 ± 5.6 | −1.1 ± 4.0 |
| harm, gossip, no events | −32.1 ± 1.1 | −15.7 ± 6.7 | +17.7 ± 4.3 | +33.2 ± 4.8 |
| harm, everything on | −13.1 ± 4.9 | −7.5 ± 4.7 | +5.3 ± 3.5 | +7.1 ± 4.0 |

**3. A common enemy unites a station.** Not planned. Agreeing about the player makes chats go better, and once word is out everyone agrees. With gossip and no events, harm cut rivalries by 68 (from 122) and added 103 friendships (to 209). With events on the effect is smaller (−22 and +32), because acting on a grudge uses some of it up.

**4. Events must spend what caused them.** In the first version one visit set off a walkout every week, 5.9 on average over 60 days. With half the feeling spent (`SPEND: 0.5`), one visit causes exactly one. A walkout cost 79% of that day's work.

**5. Kindness doesn't rescue anyone.** Of 30 struggling mines, 10 emptied without help. Delivering 600 food saved all 10, echoes on or off. An evening of company (`listen`) saved none, echoes on or off. Harm with echoes on emptied 13 instead of 9; too few stations to be sure of that one.

**6. Gratitude still can't help where help isn't needed.** Volunteers on a calm station changed nothing at all: runs with and without their repairs were identical.

## How much of this is our own numbers?

We chose the strengths, so we varied them: morale effect halved and doubled, trust cut to a half and a tenth, fading twice as fast and slow, the walkout threshold doubled. The walkout happened on all 22 stations every time. The early dip ranged from about −1 to −34. The later lift is less solid: it disappeared when opinions hurt morale twice as much or faded half as fast.

## Limits

- Word reaches everyone in three days because 75 people share one tin can. In a bigger place, gossip needs geography.
- Opinion is a single number. Nobody can be grateful for the food and angry about the cargo.
- Only the full sim has echoes; the small model doesn't.

## Running it

```sh
node tools/echoes.js word --seeds 1-24 --json word.json   # or last, chain, edge, tune
node tools/embed.js station.js                            # the core as one script for a web page
```

`data/echoes/summary.json` holds the figures behind the charts on [charl.space](https://charl.space/games/without-you/).
