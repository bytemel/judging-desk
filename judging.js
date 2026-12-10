// Pure logic for Judging Desk. No DOM, no network: the same file runs in the browser and in node --test.

export const DEFAULTS = {
  minJudges: 2, // an entry with fewer judges than this is flagged "needs another judge"
  spreadThreshold: 15, // judges disagree when the spread (standard deviation, 0 to 100 scale) is above this
  defaultMax: 10, // the most a criterion can score when the header does not say
  leanThreshold: 8, // a judge is harsh or lenient when they sit this many points from the others on the same entries
  minScoresToAdjust: 3, // a judge needs at least this many scores before their scores are adjusted
  minJudgeSpread: 2, // ...and their totals must spread by more than this (0 to 100 scale); otherwise raw scores are used
};

export const ENTRY_ALIASES = {
  id: ["id", "entry id", "entry", "entry no", "entry number", "submission id", "code"],
  name: ["name", "entry name", "title", "project", "project name", "team name", "submission"],
  track: ["track", "category", "stream", "theme"],
  team: ["team", "team members", "members", "designer", "designers", "makers", "authors"],
};
export const SCORE_ALIASES = {
  judge: ["judge", "judge name", "scorer", "reviewer", "juror"],
  entry: ["entry id", "entry", "id", "entry no", "entry number", "submission id", "code"],
  ignore: ["note", "notes", "comment", "comments", "feedback", "timestamp", "time", "date"],
};
export const RUBRIC_ALIASES = {
  name: ["criterion", "criteria", "name", "criterion name"],
  weight: ["weight", "weighting", "percent", "share"],
  max: ["max", "max score", "maximum", "out of", "top score"],
};

// RFC 4180 style parser: quoted fields, doubled quotes, commas and newlines inside quotes, CRLF, a BOM.
// Each row keeps the line number it starts on, so error messages can point at the right line.
// Semicolon or tab separated files also work (some spreadsheet exports use them). Blank lines are skipped.
export function parseRows(text) {
  const src = String(text ?? "").replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  const counts = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of firstLine) if (ch in counts) counts[ch]++;
  const sep = counts[","] === 0 && (counts[";"] || counts["\t"]) ? (counts[";"] >= counts["\t"] ? ";" : "\t") : ",";
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => { row.push(field); rows.push({ cells: row, line: start }); row = []; field = ""; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
    } else if (ch === '"' && field.trim() === "") { quoted = true; field = ""; }
    else if (ch === sep) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      start = line;
    } else field += ch;
  }
  if (field !== "" || row.length) endRow();
  return rows.filter((r) => r.cells.some((c) => c.trim() !== ""));
}

export const parseCSV = (text) => parseRows(text).map((r) => r.cells);

export const normaliseHeader = (h) => String(h ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const keyOf = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const clean = (s) => String(s ?? "").trim().replace(/\s+/g, " ");
const findCol = (headers, aliases) => headers.findIndex((h) => aliases.includes(h));
const issue = (level, line, message) => ({ level, line, message });

// "Idea (max 5)", "Idea /5", "Idea out of 5" all mean a criterion called Idea that tops out at 5.
export function criterionFromHeader(header) {
  const raw = clean(header);
  const m = raw.match(/^(.*?)\s*(?:\(\s*(?:max|out of|\/)?\s*(\d+(?:\.\d+)?)\s*\)|\/\s*(\d+(?:\.\d+)?)|out of\s*(\d+(?:\.\d+)?))\s*$/i);
  if (m && m[1]) return { name: m[1].trim(), max: Number(m[2] ?? m[3] ?? m[4]) };
  return { name: raw, max: null };
}

export function parseEntries(text) {
  const rows = parseRows(text);
  const issues = [];
  if (!rows.length) return { entries: [], issues: [issue("error", 1, "The entries list is empty.")] };
  const headers = rows[0].cells.map(normaliseHeader);
  const col = Object.fromEntries(Object.entries(ENTRY_ALIASES).map(([k, a]) => [k, findCol(headers, a)]));
  if (col.id === -1) {
    return { entries: [], issues: [issue("error", rows[0].line, "The entries list needs an id column (for example: id, name, track, team).")] };
  }
  const entries = [];
  const seen = new Map();
  for (const { cells, line } of rows.slice(1)) {
    const id = clean(cells[col.id]);
    if (!id) { issues.push(issue("error", line, `Entries line ${line}: no id, so this entry was skipped.`)); continue; }
    if (seen.has(keyOf(id))) {
      issues.push(issue("error", line, `Entries line ${line}: id ${id} is already used on line ${seen.get(keyOf(id))}. Kept the first one.`));
      continue;
    }
    seen.set(keyOf(id), line);
    const name = col.name === -1 ? "" : clean(cells[col.name]);
    entries.push({
      id,
      name: name || id,
      track: col.track === -1 ? "" : clean(cells[col.track]),
      team: col.team === -1 ? "" : clean(cells[col.team]),
      line,
    });
  }
  return { entries, issues };
}

export function parseScores(text) {
  const rows = parseRows(text);
  if (!rows.length) return { criteria: [], rows: [], issues: [issue("error", 1, "The scores list is empty.")] };
  const raw = rows[0].cells;
  const headers = raw.map(normaliseHeader);
  const judgeCol = findCol(headers, SCORE_ALIASES.judge);
  const entryCol = findCol(headers, SCORE_ALIASES.entry);
  if (judgeCol === -1 || entryCol === -1) {
    return { criteria: [], rows: [], issues: [issue("error", rows[0].line, "The scores list needs a judge column and an entry_id column, then one column per criterion.")] };
  }
  const criteria = [];
  raw.forEach((h, i) => {
    if (i === judgeCol || i === entryCol || SCORE_ALIASES.ignore.includes(headers[i]) || !clean(h)) return;
    criteria.push({ ...criterionFromHeader(h), col: i });
  });
  const issues = criteria.length ? [] : [issue("error", rows[0].line, "The scores list has no criteria columns after judge and entry_id.")];
  const out = rows.slice(1).map(({ cells, line }) => ({
    line,
    judge: clean(cells[judgeCol]),
    entryId: clean(cells[entryCol]),
    values: Object.fromEntries(criteria.map((c) => [c.name, String(cells[c.col] ?? "").trim()])),
  }));
  return { criteria: criteria.map(({ name, max }) => ({ name, max })), rows: out, issues };
}

// One rubric row per criterion. Equal weights by default; the max comes from the header or DEFAULTS.defaultMax.
// Pass the previous rubric to keep weights the organiser already typed in for criteria with the same name.
export function defaultRubric(criteria, previous = []) {
  const prev = new Map(previous.map((r) => [keyOf(r.name), r]));
  return criteria.map((c) => {
    const p = prev.get(keyOf(c.name));
    return { name: c.name, weight: p ? p.weight : 1, max: p ? p.max : c.max ?? DEFAULTS.defaultMax };
  });
}

export function parseRubric(text) {
  const rows = parseRows(text);
  const issues = [];
  if (!rows.length) return { rubric: [], issues: [issue("error", 1, "The rubric is empty.")] };
  const headers = rows[0].cells.map(normaliseHeader);
  const col = Object.fromEntries(Object.entries(RUBRIC_ALIASES).map(([k, a]) => [k, findCol(headers, a)]));
  if (col.name === -1) return { rubric: [], issues: [issue("error", rows[0].line, "The rubric needs a criterion column (criterion, weight, max).")] };
  const rubric = [];
  for (const { cells, line } of rows.slice(1)) {
    const name = clean(cells[col.name]);
    if (!name) continue;
    const weight = col.weight === -1 ? 1 : toNumber(cells[col.weight]);
    const max = col.max === -1 ? DEFAULTS.defaultMax : toNumber(cells[col.max]);
    if (weight === null || weight < 0) issues.push(issue("error", line, `Rubric line ${line}: the weight for ${name} must be a number of 0 or more.`));
    if (max === null || max <= 0) issues.push(issue("error", line, `Rubric line ${line}: the max for ${name} must be a number above 0.`));
    rubric.push({ name, weight: weight ?? 1, max: max > 0 ? max : DEFAULTS.defaultMax });
  }
  return { rubric, issues };
}

// One "judge, entry_id" pair per line. A header line is allowed and skipped.
export function parseConflicts(text) {
  const pairs = [];
  const issues = [];
  for (const { cells, line } of parseRows(text)) {
    const [judge, entryId] = [clean(cells[0]), clean(cells[1])];
    if (line === 1 && SCORE_ALIASES.judge.includes(normaliseHeader(judge))) continue;
    if (!judge || !entryId) { issues.push(issue("warning", line, `Conflicts line ${line}: write it as "judge, entry_id". Line ignored.`)); continue; }
    pairs.push({ judge, entryId, line });
  }
  return { pairs, issues };
}

export function toNumber(value) {
  let v = String(value ?? "").trim();
  if (/^-?\d+,\d+$/.test(v)) v = v.replace(",", ".");
  if (v === "" || !/^-?(\d+\.?\d*|\.\d+)$/.test(v)) return null;
  return Number(v);
}

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function stdev(xs) {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}
export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
export const round1 = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
const clamp = (x) => Math.min(100, Math.max(0, x));

// Weighted total on a 0 to 100 scale: each criterion as a share of its max, weighted, averaged.
export function weightedTotal(values, rubric) {
  const totalWeight = rubric.reduce((a, r) => a + r.weight, 0);
  if (!(totalWeight > 0)) return null;
  return (rubric.reduce((a, r) => a + r.weight * (values[r.name] / r.max), 0) / totalWeight) * 100;
}

const valueFor = (values, name) => {
  if (name in values) return values[name];
  const hit = Object.keys(values).find((k) => keyOf(k) === keyOf(name));
  return hit === undefined ? undefined : values[hit];
};

// Check every score row against the entries and the rubric. Bad rows are skipped with a plain reason;
// a judge scoring the same entry twice keeps the later row.
export function validateScores(rows, entries, rubric) {
  const issues = [];
  const known = new Map(entries.map((e) => [keyOf(e.id), e]));
  const kept = new Map();
  for (const row of rows) {
    const where = `Scores line ${row.line}`;
    if (!row.judge) { issues.push(issue("error", row.line, `${where}: no judge name. Row skipped.`)); continue; }
    const entry = known.get(keyOf(row.entryId));
    if (!entry) {
      issues.push(issue("error", row.line, row.entryId ? `${where}: entry ${row.entryId} is not in the entries list. Row skipped.` : `${where}: no entry id. Row skipped.`));
      continue;
    }
    const values = {};
    let ok = true;
    for (const r of rubric) {
      const text = valueFor(row.values, r.name);
      const n = toNumber(text);
      if (text === undefined || text === "") { issues.push(issue("error", row.line, `${where}: ${r.name} is empty. Row skipped.`)); ok = false; break; }
      if (n === null) { issues.push(issue("error", row.line, `${where}: ${r.name} is "${text}", which is not a number. Row skipped.`)); ok = false; break; }
      if (n < 0 || n > r.max) { issues.push(issue("error", row.line, `${where}: ${r.name} is ${n}, but it must be between 0 and ${r.max}. Row skipped.`)); ok = false; break; }
      values[r.name] = n;
    }
    if (!ok) continue;
    const key = `${keyOf(row.judge)}|${keyOf(entry.id)}`;
    if (kept.has(key)) {
      const before = kept.get(key);
      issues.push(issue("warning", row.line, `${where}: ${row.judge} already scored ${entry.id} on line ${before.line}. Kept the later score (line ${row.line}).`));
      kept.delete(key);
    }
    kept.set(key, { line: row.line, judge: row.judge, entryId: entry.id, values });
  }
  return { scores: [...kept.values()], issues };
}

// Order entries and give each a rank. Ties are broken in a fixed order: score, then median, then number of
// judges, then the first rubric criterion. Entries still level after all four share a rank and are marked tied.
export function rankEntries(list, firstCriterion = "the first criterion") {
  const keys = [
    ["score", (e) => round1(e.normalised)],
    ["median", (e) => round1(e.median)],
    ["number of judges", (e) => e.count],
    [firstCriterion, (e) => round1(e.top) ?? -1],
  ];
  const decide = (a, b) => {
    for (const [name, get] of keys) if (get(a) !== get(b)) return { name, diff: get(b) - get(a) };
    return { name: null, diff: 0 };
  };
  const byId = (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true });
  const sorted = [...list].sort((a, b) => decide(a, b).diff || byId(a, b));
  const out = new Map();
  sorted.forEach((e, i) => {
    const rank = i > 0 && decide(sorted[i - 1], e).diff === 0 ? out.get(sorted[i - 1].id).rank : i + 1;
    out.set(e.id, { rank, tied: false, notes: [] });
  });
  for (const e of sorted) {
    const mine = out.get(e.id);
    const level = sorted.filter((o) => o !== e && round1(o.normalised) === round1(e.normalised));
    const tiedWith = level.filter((o) => decide(e, o).diff === 0);
    if (tiedWith.length) {
      mine.tied = true;
      mine.notes.push(`Level with ${tiedWith.map((o) => o.id).join(", ")} on score, median, number of judges and ${firstCriterion}. Shown at the same rank.`);
    }
    for (const o of level.filter((x) => !tiedWith.includes(x))) {
      const { name, diff } = decide(e, o);
      mine.notes.push(`Same score as ${o.id} (${round1(e.normalised)}). Placed ${diff < 0 ? "ahead" : "behind"} on ${name}.`);
    }
  }
  return { order: sorted, ranks: out };
}

// Top three places for a podium. Only entries with enough judges can place: an entry scored by fewer judges
// than asked for is held back with the place it would take, so nobody announces a provisional winner.
// Places are re-ranked among the eligible entries, so the next entry with enough judges moves up.
export function podium(list, minJudges, firstCriterion) {
  const eligible = list.filter((r) => r.count >= minJudges);
  const { order, ranks } = rankEntries(eligible, firstCriterion);
  const places = order.map((r) => ({ entry: r, place: ranks.get(r.id).rank, tied: ranks.get(r.id).tied })).filter((p) => p.place <= 3);
  const all = rankEntries(list, firstCriterion);
  const held = all.order
    .filter((r) => r.count < minJudges && all.ranks.get(r.id).rank <= 3)
    .map((r) => ({ entry: r, place: all.ranks.get(r.id).rank, need: minJudges - r.count }));
  return { places, held };
}

// Suggest judges for entries with too few scores: lowest load first, never a conflicted judge,
// never someone who already scored it. Each pick counts towards that judge's load for the next entry.
export function suggestJudges(entries, judges, scored, conflicts, minJudges) {
  const load = new Map(judges.map((j) => [j.key, j.load]));
  const under = entries.filter((e) => e.count < minJudges).sort((a, b) => a.count - b.count || a.id.localeCompare(b.id, undefined, { numeric: true }));
  return under.map((e) => {
    const need = minJudges - e.count;
    const free = judges
      .filter((j) => !scored.has(`${j.key}|${keyOf(e.id)}`) && !conflicts.has(`${j.key}|${keyOf(e.id)}`))
      .sort((a, b) => load.get(a.key) - load.get(b.key) || a.name.localeCompare(b.name));
    const picks = free.slice(0, need).map((j) => ({ judge: j.name, load: load.get(j.key) }));
    for (const p of picks) load.set(keyOf(p.judge), load.get(keyOf(p.judge)) + 1);
    return { entryId: e.id, name: e.name, track: e.track, count: e.count, need, suggestions: picks, short: picks.length < need };
  });
}

// The whole pipeline: validate, weight, normalise per judge, drop conflicts, rank, check coverage.
export function analyse({
  entries = [],
  scoreRows = [],
  criteria = [],
  rubric,
  conflicts = [],
  minJudges = DEFAULTS.minJudges,
  spreadThreshold = DEFAULTS.spreadThreshold,
  leanThreshold = DEFAULTS.leanThreshold,
  minScoresToAdjust = DEFAULTS.minScoresToAdjust,
  minJudgeSpread = DEFAULTS.minJudgeSpread,
} = {}) {
  const issues = [];
  const columns = new Set(criteria.map((c) => keyOf(c.name)));
  const full = rubric ?? defaultRubric(criteria);
  for (const r of full) {
    if (criteria.length && !columns.has(keyOf(r.name))) issues.push(issue("error", null, `The rubric has ${r.name}, but the scores list has no ${r.name} column. It was left out.`));
  }
  const validWeight = (r) => typeof r.weight === "number" && Number.isFinite(r.weight) && r.weight >= 0;
  const validMax = (r) => typeof r.max === "number" && Number.isFinite(r.max) && r.max > 0;
  for (const r of full) {
    if (!validWeight(r)) issues.push(issue("error", null, `The weight for ${r.name} must be a number of 0 or more. ${r.name} was left out.`));
    else if (!validMax(r)) issues.push(issue("error", null, `The max score for ${r.name} must be a number above 0. ${r.name} was left out.`));
  }
  const used = full.filter((r) => validWeight(r) && validMax(r) && (!criteria.length || columns.has(keyOf(r.name))));
  const totalWeight = used.reduce((a, r) => a + r.weight, 0);
  if (!(totalWeight > 0)) issues.push(issue("error", null, "Every criterion has a weight of 0. Give at least one a weight above 0."));
  const checked = totalWeight > 0 ? validateScores(scoreRows, entries, used) : { scores: [], issues: [] };
  issues.push(...checked.issues);

  const entryKeys = new Set(entries.map((e) => keyOf(e.id)));
  const conflictKeys = new Set();
  for (const c of conflicts) {
    if (!entryKeys.has(keyOf(c.entryId))) issues.push(issue("warning", c.line ?? null, `Conflicts line ${c.line}: entry ${c.entryId} is not in the entries list.`));
    conflictKeys.add(`${keyOf(c.judge)}|${keyOf(c.entryId)}`);
  }

  const names = new Map();
  for (const s of checked.scores) {
    if (!names.has(keyOf(s.judge))) names.set(keyOf(s.judge), s.judge);
    s.judgeKey = keyOf(s.judge);
    s.raw = weightedTotal(s.values, used);
    s.conflict = conflictKeys.has(`${s.judgeKey}|${keyOf(s.entryId)}`);
  }
  const kept = checked.scores.filter((s) => !s.conflict);
  const overallMean = mean(kept.map((s) => s.raw));
  const overallSpread = stdev(kept.map((s) => s.raw)) ?? 0;

  const judges = [...names].map(([key, name]) => {
    const mine = kept.filter((s) => s.judgeKey === key);
    const raws = mine.map((s) => s.raw);
    const m = mean(raws);
    const sd = stdev(raws);
    let note = "";
    if (mine.length === 0) note = "Every score from this judge was left out because of a conflict.";
    else if (mine.length < minScoresToAdjust) note = `Only ${mine.length} score${mine.length === 1 ? "" : "s"}. A judge needs at least ${minScoresToAdjust} to be adjusted, so their raw scores are used.`;
    else if (!(sd > minJudgeSpread)) note = `Their totals are too close together to adjust (spread ${round1(sd)}, needs more than ${minJudgeSpread}), so their raw scores are used.`;
    else if (!(overallSpread > 0)) note = "All scores are the same, so nothing was adjusted.";
    const adjusted = mine.length >= minScoresToAdjust && sd > minJudgeSpread && overallSpread > 0;
    for (const s of mine) s.normalised = adjusted ? clamp(overallMean + ((s.raw - m) / sd) * overallSpread) : s.raw;
    for (const s of mine) s.adjusted = adjusted;
    const diffs = mine
      .map((s) => kept.filter((o) => o.judgeKey !== key && keyOf(o.entryId) === keyOf(s.entryId)).map((o) => o.raw))
      .map((others, i) => (others.length ? raws[i] - mean(others) : null))
      .filter((d) => d !== null);
    const offset = diffs.length ? mean(diffs) : m === null ? null : m - overallMean;
    const lean = offset === null ? null : offset <= -leanThreshold ? "harsh" : offset >= leanThreshold ? "lenient" : "even";
    return {
      key, name, load: mine.length, excluded: checked.scores.filter((s) => s.judgeKey === key && s.conflict).length,
      average: m, spread: sd, offset, compared: diffs.length ? "others" : "overall", lean, adjusted, note,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const first = used[0];
  const results = entries.map((e) => {
    const mine = kept.filter((s) => keyOf(s.entryId) === keyOf(e.id)).sort((a, b) => a.judge.localeCompare(b.judge));
    const out = checked.scores.filter((s) => s.conflict && keyOf(s.entryId) === keyOf(e.id));
    const norms = mine.map((s) => s.normalised);
    const r = {
      id: e.id, name: e.name, track: e.track, team: e.team,
      count: mine.length,
      normalised: mean(norms), raw: mean(mine.map((s) => s.raw)), median: median(norms), spread: stdev(norms),
      top: first && mine.length ? mean(mine.map((s) => (s.values[first.name] / first.max) * 100)) : null,
      judges: mine.map((s) => ({ judge: s.judge, raw: s.raw, normalised: s.normalised, adjusted: s.adjusted, values: s.values, line: s.line })),
      excluded: out.map((s) => ({ judge: s.judge, raw: s.raw, line: s.line })),
      flags: [],
    };
    if (!r.count) r.flags.push({ code: "no-scores", label: "No scores yet", detail: "Nobody has a valid score for this entry, so it is not ranked." });
    else if (r.count < minJudges) r.flags.push({ code: "needs-judge", label: "Needs another judge", detail: `Scored by ${r.count} judge${r.count === 1 ? "" : "s"}. You asked for at least ${minJudges}.` });
    if (r.spread !== null && r.spread > spreadThreshold) r.flags.push({ code: "disagree", label: "Judges disagree", detail: `The judges' scores spread by ${round1(r.spread)} points. The limit is ${spreadThreshold}.` });
    if (out.length) r.flags.push({ code: "conflict", label: "Conflict removed", detail: `${out.map((s) => s.judge).join(", ")} declared a conflict, so their score is left out.` });
    const unadjusted = mine.filter((s) => !s.adjusted);
    if (unadjusted.length && overallSpread > 0) r.flags.push({ code: "raw-used", label: "Raw score used", detail: `${unadjusted.map((s) => s.judge).join(", ")} could not be adjusted, so their raw score counts. The Judges panel says why.` });
    return r;
  });

  const scoredOnce = results.filter((r) => r.count > 0);
  const label = first ? first.name : "the first criterion";
  const overall = rankEntries(scoredOnce, label);
  const tracks = [...new Set(entries.map((e) => e.track).filter(Boolean))];
  const trackRanks = new Map();
  for (const t of tracks) for (const [id, v] of rankEntries(scoredOnce.filter((r) => r.track === t), label).ranks) trackRanks.set(id, v);
  for (const r of results) {
    const o = overall.ranks.get(r.id);
    const t = trackRanks.get(r.id);
    r.rank = o ? o.rank : null;
    r.tied = o ? o.tied : false;
    r.tieNotes = o ? o.notes : [];
    r.trackRank = t ? t.rank : null;
    r.trackTied = t ? t.tied : false;
    if (r.tied) r.flags.unshift({ code: "tied", label: "Tied", detail: o.notes[0] });
  }
  const order = [...overall.order.map((o) => results.find((r) => r.id === o.id)), ...results.filter((r) => !r.count)];

  const scoredKeys = new Set(checked.scores.map((s) => `${s.judgeKey}|${keyOf(s.entryId)}`));
  const coverage = suggestJudges(results, judges, scoredKeys, conflictKeys, minJudges);
  const winners = Object.fromEntries(["", ...tracks].map((t) => [t, podium(scoredOnce.filter((r) => !t || r.track === t), minJudges, label)]));

  return {
    issues, rubric: used, entries: order, judges, coverage, tracks, winners,
    settings: { minJudges, spreadThreshold, leanThreshold, minScoresToAdjust, minJudgeSpread },
    stats: { entries: entries.length, judges: judges.length, scores: kept.length, excluded: checked.scores.length - kept.length, mean: overallMean, spread: overallSpread },
  };
}

// Spreadsheet-safe cell: quotes when needed, and a leading apostrophe on text that a spreadsheet
// would otherwise run as a formula (=, +, -, @).
export function csvCell(value) {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value !== "number" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function resultsCSV(result, { track = "" } = {}) {
  const head = ["rank", "entry_id", "entry", "track", "track_rank", "normalised", "raw", "judges", "spread", "flags"];
  const rows = result.entries
    .filter((r) => !track || r.track === track)
    .map((r) => [
      r.rank, r.id, r.name, r.track, r.trackRank,
      r.count ? round1(r.normalised).toFixed(1) : "", r.count ? round1(r.raw).toFixed(1) : "", r.count,
      r.spread === null ? "" : round1(r.spread).toFixed(1), r.flags.map((f) => f.label).join("; "),
    ]);
  return [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
