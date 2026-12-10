import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseRows, parseCSV, criterionFromHeader, parseEntries, parseScores, parseRubric, parseConflicts, toNumber,
  weightedTotal, validateScores, rankEntries, analyse, csvCell, resultsCSV, defaultRubric, round1,
} from "../judging.js";

const ENTRIES = "id,name,track\nA1,Alpha,Poster\nA2,Bravo,Poster\nA3,Charlie,Poster\nB1,Delta,Brand\nB2,Echo,Brand";
const run = (scores, { entries = ENTRIES, ...opts } = {}) => {
  const e = parseEntries(entries);
  const s = parseScores(scores);
  return analyse({ entries: e.entries, scoreRows: s.rows, criteria: s.criteria, ...opts });
};
const find = (r, id) => r.entries.find((e) => e.id === id);

test("parseCSV handles quotes, commas inside quotes, doubled quotes, CRLF, a BOM and blank lines", () => {
  const rows = parseCSV('﻿id,name\r\n\r\n"A1","Achieng, O."\r\nA2,"said ""hi""\nthen left"\r\n\r\n');
  assert.deepEqual(rows, [["id", "name"], ["A1", "Achieng, O."], ["A2", 'said "hi"\nthen left']]);
});

test("parseRows keeps the line each row starts on", () => {
  const rows = parseRows('a,b\n\n1,"x\ny"\n2,z');
  assert.deepEqual(rows.map((r) => r.line), [1, 3, 5]);
});

test("parseCSV reads semicolon separated files", () => {
  assert.deepEqual(parseCSV("judge;entry_id;Idea\nAmina;A1;7"), [["judge", "entry_id", "Idea"], ["Amina", "A1", "7"]]);
});

test("criterionFromHeader reads a max from the header", () => {
  assert.deepEqual(criterionFromHeader("Idea (max 5)"), { name: "Idea", max: 5 });
  assert.deepEqual(criterionFromHeader("Craft /20"), { name: "Craft", max: 20 });
  assert.deepEqual(criterionFromHeader("Story out of 4"), { name: "Story", max: 4 });
  assert.deepEqual(criterionFromHeader(" Impact "), { name: "Impact", max: null });
});

test("toNumber accepts plain and comma decimals and rejects words", () => {
  assert.equal(toNumber(" 7 "), 7);
  assert.equal(toNumber("7.5"), 7.5);
  assert.equal(toNumber("7,5"), 7.5);
  assert.equal(toNumber("eight"), null);
  assert.equal(toNumber(""), null);
  assert.equal(toNumber("7a"), null);
});

test("parseEntries reads aliases, optional columns and flags duplicate ids", () => {
  const r = parseEntries("Entry ID,Title,Category,Team members\nX1,One,Poster,Ann; Bo\nX2,,Brand,\nx1,Again,Poster,");
  assert.equal(r.entries.length, 2);
  assert.deepEqual(r.entries[0], { id: "X1", name: "One", track: "Poster", team: "Ann; Bo", line: 2 });
  assert.equal(r.entries[1].name, "X2");
  assert.match(r.issues[0].message, /line 4: id x1 is already used on line 2/);
  assert.match(parseEntries("name\nOne").issues[0].message, /needs an id column/);
});

test("parseScores finds criteria, skips note columns and needs judge and entry columns", () => {
  const r = parseScores("Judge,Entry ID,Idea,Craft (max 5),Notes\nAmina,A1,7,4,nice");
  assert.deepEqual(r.criteria, [{ name: "Idea", max: null }, { name: "Craft", max: 5 }]);
  assert.deepEqual(r.rows[0], { line: 2, judge: "Amina", entryId: "A1", values: { Idea: "7", Craft: "4" } });
  assert.match(parseScores("name,Idea\nx,1").issues[0].message, /needs a judge column and an entry_id column/);
});

test("parseRubric and defaultRubric", () => {
  const r = parseRubric("criterion,weight,max\nIdea,3,10\nCraft,x,5");
  assert.deepEqual(r.rubric[0], { name: "Idea", weight: 3, max: 10 });
  assert.match(r.issues[0].message, /weight for Craft/);
  assert.deepEqual(defaultRubric([{ name: "Idea", max: null }, { name: "Craft", max: 5 }], [{ name: "idea", weight: 4, max: 20 }]),
    [{ name: "Idea", weight: 4, max: 20 }, { name: "Craft", weight: 1, max: 5 }]);
});

test("parseConflicts skips a header and warns on half lines", () => {
  const r = parseConflicts("judge,entry_id\nAmina K., A1\nBaraka\n");
  assert.deepEqual(r.pairs, [{ judge: "Amina K.", entryId: "A1", line: 2 }]);
  assert.match(r.issues[0].message, /line 3/);
});

test("weightedTotal is a weighted share of each max on a 0 to 100 scale", () => {
  const rubric = [{ name: "Idea", weight: 3, max: 10 }, { name: "Craft", weight: 1, max: 5 }];
  assert.equal(weightedTotal({ Idea: 10, Craft: 5 }, rubric), 100);
  assert.equal(weightedTotal({ Idea: 0, Craft: 0 }, rubric), 0);
  assert.equal(weightedTotal({ Idea: 5, Craft: 5 }, rubric), 62.5);
});

test("validation explains bad rows with line numbers and keeps the later duplicate", () => {
  const rubric = [{ name: "Idea", weight: 1, max: 10 }];
  const s = parseScores("judge,entry_id,Idea\nAmina,A1,7\nAmina,ZZ,7\nAmina,A2,12\nAmina,A3,eight\nAmina,B1,\nAmina,A1,9\n,A2,5");
  const v = validateScores(s.rows, parseEntries(ENTRIES).entries, rubric);
  const msgs = v.issues.map((i) => i.message);
  assert.match(msgs[0], /line 3: entry ZZ is not in the entries list/);
  assert.match(msgs[1], /line 4: Idea is 12, but it must be between 0 and 10/);
  assert.match(msgs[2], /line 5: Idea is "eight", which is not a number/);
  assert.match(msgs[3], /line 6: Idea is empty/);
  assert.match(msgs[4], /line 7: Amina already scored A1 on line 2. Kept the later score/);
  assert.equal(v.issues[4].level, "warning");
  assert.match(msgs[5], /line 8: no judge name/);
  assert.deepEqual(v.scores.map((x) => [x.entryId, x.values.Idea]), [["A1", 9]]);
});

test("a harsh judge and a lenient judge who agree on the order count the same", () => {
  const r = run("judge,entry_id,Idea\nHarsh,A1,2\nHarsh,A2,4\nHarsh,A3,6\nKind,B1,6\nKind,B2,8\nKind,A3,10");
  const h = r.judges.find((j) => j.name === "Harsh");
  const k = r.judges.find((j) => j.name === "Kind");
  assert.ok(h.adjusted && k.adjusted);
  assert.equal(round1(find(r, "A1").normalised), round1(find(r, "B1").normalised));
  assert.equal(round1(find(r, "A2").normalised), round1(find(r, "B2").normalised));
  assert.ok(find(r, "A1").raw < find(r, "B1").raw);
});

test("normalised scores sit around the overall mean and spread", () => {
  const r = run("judge,entry_id,Idea\nA,A1,2\nA,A2,3\nA,A3,4\nB,B1,6\nB,B2,7\nA,B2,3\nB,A3,8");
  const all = [20, 30, 40, 60, 70, 30, 80];
  const m = all.reduce((x, y) => x + y) / all.length;
  const sd = Math.sqrt(all.reduce((x, y) => x + (y - m) ** 2, 0) / all.length);
  assert.equal(round1(r.stats.mean), round1(m));
  assert.equal(round1(r.stats.spread), round1(sd));
  const a = [20, 30, 40, 30];
  const am = 30;
  const asd = Math.sqrt(a.reduce((x, y) => x + (y - am) ** 2, 0) / a.length);
  assert.equal(round1(find(r, "A1").judges[0].normalised), round1(m + ((20 - am) / asd) * sd));
});

test("a judge with one score or the same score every time is used raw and flagged", () => {
  const r = run("judge,entry_id,Idea\nA,A1,2\nA,A2,6\nA,B2,4\nOnce,A3,9\nFlat,B1,5\nFlat,B2,5\nFlat,A1,5");
  assert.equal(r.judges.find((j) => j.name === "Once").adjusted, false);
  assert.match(r.judges.find((j) => j.name === "Once").note, /Only 1 score. A judge needs at least 3/);
  assert.match(r.judges.find((j) => j.name === "Flat").note, /too close together to adjust/);
  assert.equal(r.judges.find((j) => j.name === "A").adjusted, true);
  assert.equal(find(r, "A3").normalised, 90);
  assert.ok(find(r, "A3").flags.some((f) => f.code === "raw-used"));
});

test("a judge with only two scores is not stretched to a full spread", () => {
  const r = run("judge,entry_id,Score (max 100)\nX,A1,70\nX,A2,71\nY,A3,40\nY,B1,95\nY,A1,60\nY,A2,65");
  const x = r.judges.find((j) => j.name === "X");
  assert.equal(x.adjusted, false);
  assert.match(x.note, /Only 2 scores/);
  const a1 = find(r, "A1").judges.find((j) => j.judge === "X");
  assert.equal(a1.normalised, 70);
  assert.equal(r.judges.find((j) => j.name === "Y").adjusted, true);
});

test("a judge whose totals barely differ is used raw; the minimums can be changed", () => {
  const scores = "judge,entry_id,Score (max 100)\nX,A1,70\nX,A2,71\nX,A3,72\nY,A1,40\nY,A2,60\nY,A3,90";
  const r = run(scores);
  const x = r.judges.find((j) => j.name === "X");
  assert.equal(x.adjusted, false);
  assert.match(x.note, /spread 0.8, needs more than 2/);
  assert.equal(run(scores, { minJudgeSpread: 0.5 }).judges.find((j) => j.name === "X").adjusted, true);
  assert.equal(run(scores, { minScoresToAdjust: 4 }).judges.find((j) => j.name === "Y").adjusted, false);
});

test("a criterion with a bad weight or max is reported by name, not dropped silently", () => {
  const scores = "judge,entry_id,Idea,Craft,Story\nA,A1,5,5,5";
  const rubric = [{ name: "Idea", weight: 1, max: 10 }, { name: "Craft", weight: -1, max: 10 }, { name: "Story", weight: 1, max: 0 }];
  const r = run(scores, { rubric });
  const msgs = r.issues.map((i) => i.message).join(" | ");
  assert.match(msgs, /The weight for Craft must be a number of 0 or more/);
  assert.match(msgs, /The max score for Story must be a number above 0/);
  assert.deepEqual(r.rubric.map((c) => c.name), ["Idea"]);
  const nan = run(scores, { rubric: [{ name: "Idea", weight: NaN, max: 10 }, { name: "Craft", weight: 1, max: 10 }] });
  assert.match(nan.issues[0].message, /The weight for Idea/);
});

test("a declared conflict leaves that score out and flags the entry", () => {
  const conflicts = parseConflicts("Mentor, A1").pairs;
  const r = run("judge,entry_id,Idea\nA,A1,3\nB,A1,4\nMentor,A1,10\nMentor,A2,5\nMentor,A3,6", { conflicts, minJudges: 2 });
  const a1 = find(r, "A1");
  assert.equal(a1.count, 2);
  assert.deepEqual(a1.excluded.map((x) => x.judge), ["Mentor"]);
  assert.ok(a1.flags.some((f) => f.code === "conflict"));
  assert.equal(r.judges.find((j) => j.name === "Mentor").load, 2);
  assert.equal(r.stats.excluded, 1);
});

test("coverage flags thin entries and suggests free judges with the lowest load", () => {
  const conflicts = parseConflicts("Busy, B2\nLight, B2").pairs;
  const r = run("judge,entry_id,Idea\nBusy,A1,5\nBusy,A2,6\nBusy,A3,7\nLight,A1,4\nMid,A2,5\nMid,A3,6\nLight,B1,5", { conflicts, minJudges: 2 });
  const b1 = r.coverage.find((c) => c.entryId === "B1");
  const b2 = r.coverage.find((c) => c.entryId === "B2");
  assert.ok(find(r, "B1").flags.some((f) => f.code === "needs-judge"));
  assert.ok(find(r, "B2").flags.some((f) => f.code === "no-scores"));
  assert.equal(b2.need, 2);
  assert.deepEqual(b2.suggestions.map((s) => s.judge), ["Mid"]);
  assert.equal(b2.short, true);
  assert.deepEqual(b1.suggestions.map((s) => s.judge), ["Busy"]);
  assert.equal(find(r, "B2").rank, null);
  assert.equal(r.entries.at(-1).id, "B2");
});

test("tie-break order: median, then number of judges, then the first criterion, then a real tie", () => {
  const e = (id, normalised, median, count, top) => ({ id, normalised, median, count, top });
  const { order, ranks } = rankEntries([
    e("T1", 70, 68, 3, 60), e("T2", 70, 72, 3, 60), e("T3", 60, 60, 2, 50), e("T4", 60, 60, 3, 50),
    e("T5", 50, 50, 3, 40), e("T6", 50, 50, 3, 80), e("T7", 40, 40, 3, 70), e("T8", 40, 40, 3, 70), e("T9", 30, 30, 3, 10),
  ], "Idea");
  assert.deepEqual(order.map((x) => x.id), ["T2", "T1", "T4", "T3", "T6", "T5", "T7", "T8", "T9"]);
  assert.deepEqual(order.map((x) => ranks.get(x.id).rank), [1, 2, 3, 4, 5, 6, 7, 7, 9]);
  assert.match(ranks.get("T2").notes[0], /Placed ahead on median/);
  assert.match(ranks.get("T3").notes[0], /Placed behind on number of judges/);
  assert.match(ranks.get("T6").notes[0], /ahead on Idea/);
  assert.equal(ranks.get("T7").tied, true);
  assert.match(ranks.get("T8").notes[0], /Level with T7/);
});

test("high disagreement between judges is flagged", () => {
  const r = run("judge,entry_id,Idea\nA,A1,9\nB,A1,2\nA,A2,5\nB,A2,5\nA,A3,1\nB,A3,8", { spreadThreshold: 15 });
  assert.ok(find(r, "A1").flags.some((f) => f.code === "disagree"));
  assert.ok(!find(r, "A2").flags.some((f) => f.code === "disagree"));
});

test("track ranks and winners per track", () => {
  const r = run("judge,entry_id,Idea\nA,A1,9\nA,A2,7\nA,A3,8\nA,B1,3\nA,B2,6");
  assert.deepEqual(r.tracks, ["Poster", "Brand"]);
  assert.deepEqual(r.winners.Brand.places, []);
  assert.deepEqual(r.winners.Brand.held.map((h) => [h.entry.id, h.place, h.need]), [["B2", 1, 1], ["B1", 2, 1]]);
  const one = run("judge,entry_id,Idea\nA,A1,9\nA,A2,7\nA,A3,8\nA,B1,3\nA,B2,6", { minJudges: 1 });
  assert.deepEqual(one.winners.Brand.places.map((p) => [p.entry.id, p.place]), [["B2", 1], ["B1", 2]]);
  assert.deepEqual(one.winners[""].places.map((p) => p.entry.id), ["A1", "A3", "A2"]);
  assert.equal(find(r, "B2").rank, 4);
});

test("an entry with too few judges is held off the podium and the next eligible entry moves up", () => {
  const r = run("judge,entry_id,Idea\nA,A1,10\nA,A2,6\nB,A2,6\nA,A3,5\nB,A3,5\nA,B1,4\nB,B1,4");
  assert.equal(find(r, "A1").trackRank, 1);
  assert.deepEqual(r.winners.Poster.places.map((p) => [p.entry.id, p.place]), [["A2", 1], ["A3", 2]]);
  assert.deepEqual(r.winners.Poster.held.map((h) => [h.entry.id, h.place, h.need]), [["A1", 1, 1]]);
  assert.ok(!r.winners[""].places.some((p) => p.entry.id === "A1"));
  assert.equal(r.winners[""].held[0].entry.id, "A1");
});

test("the sample: Tamu Bakery Kiosk (one judge) does not win Brand identity", async () => {
  const sample = await import("../sample/sample.js");
  const e = parseEntries(sample.entries);
  const s = parseScores(sample.scores);
  const r = analyse({ entries: e.entries, scoreRows: s.rows, criteria: s.criteria, rubric: parseRubric(sample.rubric).rubric, conflicts: parseConflicts(sample.conflicts).pairs });
  const brand = r.winners["Brand identity"];
  assert.ok(!brand.places.some((p) => p.entry.id === "B05"));
  assert.equal(brand.places[0].place, 1);
  assert.ok(brand.held.some((h) => h.entry.id === "B05"));
});

test("judges are labelled harsh or lenient against the others on the same entries", () => {
  const r = run("judge,entry_id,Idea\nA,A1,5\nB,A1,2\nC,A1,9\nA,A2,6\nB,A2,3\nC,A2,9");
  const lean = Object.fromEntries(r.judges.map((j) => [j.name, j.lean]));
  assert.deepEqual(lean, { A: "even", B: "harsh", C: "lenient" });
});

test("a rubric criterion missing from the scores is reported and left out", () => {
  const r = run("judge,entry_id,Idea\nA,A1,5", { rubric: [{ name: "Idea", weight: 1, max: 10 }, { name: "Story", weight: 1, max: 10 }] });
  assert.match(r.issues[0].message, /no Story column/);
  assert.equal(find(r, "A1").raw, 50);
});

test("csvCell quotes and guards formulas", () => {
  assert.equal(csvCell('Say "hi", then go'), '"Say ""hi"", then go"');
  assert.equal(csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
  assert.equal(csvCell(-3), "-3");
  assert.equal(csvCell(null), "");
});

test("resultsCSV has a header, one row per entry and optional track filter", () => {
  const r = run("judge,entry_id,Idea\nA,A1,9\nA,A2,7\nB,A1,8\nB,A2,6", { entries: 'id,name,track\nA1,"Comma, Name",Poster\nA2,Plain,Brand' });
  const lines = resultsCSV(r).trim().split("\r\n");
  assert.equal(lines[0], "rank,entry_id,entry,track,track_rank,normalised,raw,judges,spread,flags");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^1,A1,"Comma, Name",Poster,1,/);
  assert.equal(resultsCSV(r, { track: "Brand" }).trim().split("\r\n").length, 2);
});

test("the sample competition shows every feature", () => {
  const read = (f) => readFileSync(new URL(`../sample/${f}`, import.meta.url), "utf8");
  const e = parseEntries(read("entries.csv"));
  const s = parseScores(read("scores.csv"));
  const rubric = parseRubric(read("rubric.csv")).rubric;
  const r = analyse({ entries: e.entries, scoreRows: s.rows, criteria: s.criteria, rubric, conflicts: parseConflicts("Chebet K., P03").pairs });
  assert.deepEqual([...e.issues, ...s.issues, ...r.issues], []);
  assert.equal(r.entries.length, 18);
  assert.equal(r.tracks.length, 3);
  assert.equal(r.judges.length, 5);
  assert.equal(r.judges.find((j) => j.name === "Baraka M.").lean, "harsh");
  assert.equal(r.judges.find((j) => j.name === "Esther N.").lean, "lenient");
  assert.equal(r.coverage.length, 2);
  const codes = r.entries.flatMap((x) => x.flags.map((f) => f.code));
  for (const c of ["tied", "needs-judge", "conflict", "disagree"]) assert.ok(codes.includes(c), c);
});

test("sample.js matches the sample CSV files", async () => {
  const sample = await import("../sample/sample.js");
  for (const f of ["entries", "scores", "rubric"]) {
    assert.equal(sample[f], readFileSync(new URL(`../sample/${f}.csv`, import.meta.url), "utf8"), f);
  }
});
