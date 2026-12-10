# Judging Desk

Fair rankings for hackathons and competitions from your judges' scores. It evens out harsh and lenient judges, leaves out conflicts of interest, shows which entries still need a judge and explains every rank.

**Live demo:** https://bytemel.github.io/judging-desk/ (press "Load the sample")

Everything runs in your browser. Your files are never uploaded: there is no server, no account, no tracking and no network call of any kind. Your work is saved on your own device as you go, so a refresh or a closed tab mid-event loses nothing.

![Judging Desk results for the sample competition: the ranked entries with their scores, judges, spread and flags](docs/screenshot.png)

## Why I built this

I run programmes and events, and some of them end with judging. Judging goes wrong in boring, predictable ways.

One judge scores everything 9. Another scores everything 5. Whichever judge happened to see an entry decides its fate. Some entries get three judges and some get one. A judge scores their own mentee. Ties get settled by whoever is loudest in the room.

None of this is anyone being dishonest. It is what happens when people score at different speeds, with different habits, on a tight clock. The result is the same, though: an organiser fixing it in a spreadsheet at 11pm, and a ranking nobody can fully explain the next morning.

The fix is not complicated. Compare each judge with themselves, not with each other. Leave out declared conflicts. Spot thin coverage before the scores are final, not after. Break ties with a rule everyone can read. This tool does all of that from two CSV files, and shows its working for every entry.

## How the scoring works

1. **One total per judge per entry.** Each criterion is turned into a share of its max, weighted by the rubric, and averaged. The result is a number from 0 to 100.
2. **Adjust for each judge's habits.** For each judge, the tool works out their own average and how spread out their scores are. Each score then becomes "how far above or below this judge's own average is it?" (a z-score). This only happens for a judge with at least 3 scores whose totals spread by more than 2 points out of 100. Any other judge keeps their raw totals, and the page says why. With fewer scores, or scores that barely differ, the adjustment would stretch tiny gaps into big ones.
3. **Put everyone back on one scale.** Those positions are mapped onto the average and spread of all scores together. A harsh judge and a lenient judge now have the same pull.
4. **Leave out conflicts.** A score from a judge who declared a conflict with that entry is removed before anything else is worked out.
5. **Rank.** An entry's score is the mean of its adjusted scores. Ties are broken by the higher median, then more judges, then the first rubric criterion. If two entries are still level after all that, they share the rank and both are marked "Tied". There is no silent ordering.

### A tiny worked example

Amina is a harsh judge. Ben is a lenient one. Each sees three different entries.

| Judge | Raw totals | Their average | Their spread |
|---|---|---|---|
| Amina | 40, 50, 60 | 50 | 8.2 |
| Ben | 70, 80, 90 | 80 | 8.2 |

Across all six scores the average is 65 and the spread is 17.1.

Amina's 60 is 1.22 spreads above her own average. On the shared scale that is 65 + 1.22 x 17.1 = **85.9**. Ben's 70 is 1.22 spreads below his average, which becomes **44.1**. So Amina's best entry ends up well ahead of Ben's weakest, even though 60 is less than 70 on paper. Each judge's best entry gets 85.9, each middle entry gets 65, and each weakest gets 44.1.

### What gets flagged

- **Needs another judge:** fewer judges than the number you set (2 by default). Such an entry still gets a rank in the full list, but it is kept off the winners podium. The podium shows it as "Held back" with the place it would take, and the next entry with enough judges moves up. Add a judge and it takes its place. The "Needs another judge" panel suggests who should score it: judges with the fewest scores, no conflict, and who have not seen it yet.
- **Judges disagree:** the adjusted scores for an entry are spread by more than the limit you set (15 points by default). Worth a conversation before you announce.
- **Conflict removed:** a declared conflict took a score out.
- **Raw score used:** a judge with fewer than 3 scores, or whose totals spread by 2 points or less out of 100, is not adjusted. Their raw totals are used, and the Judges panel says why.
- **Tied:** still level after every tie-break.

The Judges panel shows each judge's load, the average they gave, and how far they sit from the other judges on the same entries. Eight points or more below is marked harsh, eight or more above is lenient. That is information, not a telling off: the adjustment already handles it.

## CSV formats

Headers are matched loosely: case, spaces and punctuation are ignored. Comma, semicolon and tab separated files all work, and so do quoted fields with commas inside.

**Entries:** one row per entry. `id` is needed. `name`, `track` and `team` are optional.

```csv
id,name,track,team
P01,Matatu Nights,Poster,Kevin O.; Wairimu T.
B03,Mama Pima Clinic,Brand identity,Lilian C.; Sam N.
```

**Scores:** one row per judge per entry, then one column per rubric criterion. Columns called `notes` or `comments` are ignored.

```csv
judge,entry_id,Idea,Craft,Story,Impact
Achieng O.,P01,6,5,7,7
Baraka M.,P01,5,5,6,5
```

Each criterion is out of 10 unless the header says otherwise, for example `Idea (max 5)` or `Craft /20`. You can change weights and maxes on the page.

**Rubric (optional):** import it on the page to set weights and maxes in one go. Weights are relative, so 30, 30, 20, 20 works the same as 3, 3, 2, 2.

```csv
criterion,weight,max
Idea,30,10
Craft,30,10
Story,20,10
Impact,20,10
```

**Conflicts:** typed on the page, one `judge, entry_id` per line.

```text
Chebet K., P03
```

Problems in the files are listed in plain words with the line number: an entry id that is not in the entries list, a score above the max, a word where a number should be, or a judge who scored the same entry twice (the later row is kept). Bad rows are skipped and everything else is still ranked.

**Download results CSV** gives you `rank, entry_id, entry, track, track_rank, normalised, raw, judges, spread, flags`. **Print results** gives a plain black and white page with the winners per track first.

**Save session file** and **Open session file** move the whole session (both lists, rubric, settings and conflicts) to another laptop as one JSON file. **Clear saved data** removes the session from this device. On a phone, the page jumps to the results after ranking and folds the input steps away; **Edit scores and settings** brings them back.

The sample in `sample/` is a made-up design competition: 18 entries, 3 tracks, 5 judges and 4 criteria. Every name in it is fictional. It has one harsh judge, one lenient judge, two entries with only one judge, one conflict, one disagreement and one tie, so every feature shows up.

## Quick start

Use it online at the link above, or run it locally:

```sh
git clone https://github.com/bytemel/judging-desk.git
cd judging-desk
npm start            # or: node serve.js
# open http://localhost:8080 and press "Load the sample"
```

There is no install step and no dependencies. Node 20 or newer is only needed for the local server and the tests. Opening `index.html` straight from disk will not work, because browsers block ES modules on `file://` pages.

To host your own copy, fork the repo and turn on GitHub Pages (Settings, Pages, deploy from the `main` branch, root folder). Any static host works the same way.

## Run the tests

```sh
npm test             # or: node --test
```

All the logic lives in `judging.js`, with no DOM or network code, so it can be tested directly. `app.js` reads the inputs and draws the page.

## Limits

- The adjustment assumes each judge saw a fair mix of strong and weak entries. If one judge only saw the weakest five, their best will still be pushed up as if it were a strong entry. Spread entries across judges at random where you can.
- A judge is only adjusted with at least 3 scores whose totals spread by more than 2 points out of 100. Otherwise their raw totals are used, and the page says why. Even at 3 or 4 scores the adjustment is rough. Both numbers are `minScoresToAdjust` and `minJudgeSpread` in the `DEFAULTS` object at the top of `judging.js`.
- An entry with fewer judges than the minimum still gets a rank in the full list, flagged "Needs another judge". It cannot place on a podium until it has enough judges.
- Adjusted scores are capped at 0 and 100, so two extreme scores can end up level at the cap.
- The first-criterion tie-break uses raw marks, so it can still carry a judge's habits. It only matters after score, median and judge count are all level.
- Scores are compared at one decimal place, the same as shown on screen. Two entries that both show 62.3 count as level and go to the tie-breaks.
- It ranks what is in the files. It does not know if a judge was rushed, tired or unsure. The flags are prompts to look again, not verdicts.
- The session is saved in this browser only (localStorage). Another browser or device starts empty unless you open a session file. Clear saved data on a shared laptop when the event is over.

## License

MIT. Copyright 2026 Timothy Mwangi.
