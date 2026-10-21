// Browser glue for Judging Desk. All the decisions live in judging.js; this file reads the inputs and draws the page.
// There are no network calls: files are read with FileReader and the sample is bundled in sample/sample.js.
import { DEFAULTS, parseEntries, parseScores, parseRubric, parseConflicts, defaultRubric, analyse, resultsCSV, round1 } from "./judging.js";
import * as sample from "./sample/sample.js";

const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids) if (kid !== null && kid !== undefined) e.append(kid);
  return e;
};
const fmt = (x) => (x === null || x === undefined ? "" : round1(x).toFixed(1));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const BADGE = { "needs-judge": "warn", "no-scores": "warn", disagree: "alert", conflict: "accent", tied: "accent", "raw-used": "" };

let rubric = [];
let result = null;

function announce(msg) {
  $("live").textContent = "";
  setTimeout(() => { $("live").textContent = msg; }, 30);
}

function readInto(input, onText) {
  input.addEventListener("change", () => {
    const file = input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onText(String(reader.result));
    reader.readAsText(file);
    input.value = "";
  });
}

// The rubric follows the scores header. Weights already typed in are kept for criteria with the same name.
function refreshRubric() {
  const { criteria } = parseScores($("scores").value);
  rubric = defaultRubric(criteria, rubric);
  renderRubric();
}

function renderRubric() {
  const table = $("rubric");
  table.hidden = !rubric.length;
  $("rubric-empty").hidden = rubric.length > 0;
  table.tBodies[0].replaceChildren(...rubric.map((r, i) => {
    const input = (field, min, label) => {
      const id = `rubric-${field}-${i}`;
      const box = el("input", { id, type: "number", min, step: "any", inputmode: "decimal", value: String(r[field]), "aria-label": label });
      box.addEventListener("input", () => {
        const n = Number(box.value);
        if (box.value !== "" && Number.isFinite(n)) { r[field] = n; rerun(); }
      });
      return box;
    };
    return el("tr", {},
      el("th", { scope: "row", text: r.name }),
      el("td", {}, input("weight", "0", `Weight for ${r.name}`)),
      el("td", {}, input("max", "1", `Max score for ${r.name}`)));
  }));
}

function settings() {
  const min = Math.max(1, Math.round(Number($("min-judges").value)) || DEFAULTS.minJudges);
  const spread = Number($("spread").value) > 0 ? Number($("spread").value) : DEFAULTS.spreadThreshold;
  return { minJudges: min, spreadThreshold: spread };
}

function run({ jump = false } = {}) {
  const errors = $("errors");
  const e = parseEntries($("entries").value);
  const s = parseScores($("scores").value);
  const c = parseConflicts($("conflicts").value);
  const blocking = [...e.issues, ...s.issues].filter((i) => i.level === "error");
  if (!$("entries").value.trim() || !$("scores").value.trim()) {
    errors.hidden = false;
    errors.textContent = "Add both lists first: the entries and the scores. Or press \"Load the sample\" to see how it works.";
    $("results").hidden = true;
    return;
  }
  if (!e.entries.length || !s.rows.length || !s.criteria.length) {
    errors.hidden = false;
    const why = blocking.length ? blocking : [{ message: "Each list needs a header row and at least one row below it." }];
    errors.replaceChildren(el("p", { text: "These lists could not be read:" }), el("ul", {}, ...why.map((i) => el("li", { text: i.message }))));
    $("results").hidden = true;
    return;
  }
  errors.hidden = true;
  result = analyse({ entries: e.entries, scoreRows: s.rows, criteria: s.criteria, rubric, conflicts: c.pairs, ...settings() });
  result.issues = [...e.issues, ...s.issues, ...c.issues, ...result.issues];
  $("results").hidden = false;
  render();
  if (jump) $("results-h").focus();
  announce(`Ranked ${plural(result.stats.entries, "entry", "entries")}.`);
}

let timer = null;
function rerun() {
  if (!result) return;
  clearTimeout(timer);
  timer = setTimeout(run, 250);
}

function badges(r, track) {
  const tied = track ? r.trackTied : r.tied;
  const flags = r.flags.filter((f) => f.code !== "tied");
  if (tied) flags.unshift({ code: "tied", label: "Tied" });
  if (!flags.length) return el("span", { class: "sub no-flags", text: "None" });
  return el("span", { class: "badges" }, ...flags.map((f) => el("span", { class: `badge ${BADGE[f.code] ? `badge-${BADGE[f.code]}` : ""}`, text: f.label })));
}

function whyPanel(r) {
  const box = el("div", {});
  if (!r.count) {
    box.append(el("p", { text: "No judge has a valid score for this entry yet, so it has no rank." }));
  } else {
    box.append(el("p", { text: r.count === 1
      ? `Score ${fmt(r.normalised)} comes from one judge's adjusted score, below.`
      : `Score ${fmt(r.normalised)} is the mean of the ${r.count} adjusted scores below. The median is ${fmt(r.median)}.` }));
    const head = el("tr", {}, el("th", { scope: "col", text: "Judge" }), ...result.rubric.map((c) => el("th", { scope: "col", class: "num", text: c.name })),
      el("th", { scope: "col", class: "num", text: "Raw" }), el("th", { scope: "col", class: "num", text: "Adjusted" }));
    const rows = r.judges.map((j) => el("tr", {},
      el("th", { scope: "row", text: j.judge }),
      ...result.rubric.map((c) => el("td", { class: "num", text: String(j.values[c.name]) })),
      el("td", { class: "num", text: fmt(j.raw) }),
      el("td", { class: "num", text: j.adjusted ? fmt(j.normalised) : `${fmt(j.normalised)} (raw)` })));
    box.append(el("div", { class: "table-scroll" }, el("table", {}, el("thead", {}, head), el("tbody", {}, ...rows))));
  }
  const notes = [
    ...r.excluded.map((x) => `Left out: ${x.judge} gave ${fmt(x.raw)} out of 100, but declared a conflict with this entry.`),
    ...r.flags.filter((f) => f.code !== "tied" && f.code !== "conflict").map((f) => f.detail),
    ...r.tieNotes,
  ];
  if (notes.length) box.append(el("ul", {}, ...notes.map((n) => el("li", { text: n }))));
  return box;
}

function renderTable() {
  const track = $("track").value;
  const list = result.entries.filter((r) => !track || r.track === track);
  const body = $("table").tBodies[0];
  body.replaceChildren();
  for (const r of list) {
    const rank = track ? r.trackRank : r.rank;
    const id = `why-${r.id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
    const button = el("button", { type: "button", class: "btn btn-link", "aria-expanded": "false", "aria-controls": id, text: "Why this rank?" });
    const sub = [r.id, r.track, r.team].filter(Boolean).join(", ");
    body.append(el("tr", {},
      el("td", { class: "rank", "data-label": "Rank", text: rank === null ? "" : String(rank) }),
      el("td", { class: "full" }, el("span", { class: "name", text: r.name }), el("span", { class: "sub", text: sub })),
      el("td", { class: "num score", "data-label": "Score", text: r.count ? fmt(r.normalised) : "None" }),
      el("td", { class: "num", "data-label": "Raw", text: fmt(r.raw) }),
      el("td", { class: "num", "data-label": "Judges", text: String(r.count) }),
      el("td", { class: "num", "data-label": "Spread", text: r.spread === null ? "" : fmt(r.spread) }),
      el("td", { class: "full" }, badges(r, track)),
      el("td", { class: "why-cell" }, button)));
    const why = el("tr", { id, class: "why-row", hidden: true }, el("td", { colspan: "8" }));
    button.addEventListener("click", () => {
      const open = button.getAttribute("aria-expanded") === "true";
      if (!open) why.firstChild.replaceChildren(whyPanel(r));
      button.setAttribute("aria-expanded", String(!open));
      button.textContent = open ? "Why this rank?" : "Hide details";
      why.hidden = open;
    });
    body.append(why);
  }
}

function renderWinners() {
  const tracks = result.tracks.length ? result.tracks : [""];
  $("winners").replaceChildren(...tracks.map((t) => {
    const list = t ? result.winners[t] : result.entries.filter((r) => r.rank !== null && r.rank <= 3);
    const place = (r) => (t ? r.trackRank : r.rank);
    return el("div", {}, el("h3", { text: t || "Overall" }), list.length
      ? el("ol", {}, ...list.map((r) => el("li", {},
        el("span", { class: "place", text: `${place(r)}${(t ? r.trackTied : r.tied) ? "=" : ""}` }),
        el("span", {}, el("span", { class: "name", text: r.name }), el("span", { class: "sub", text: `${r.id}, score ${fmt(r.normalised)}${r.flags.some((f) => f.code === "needs-judge") ? ", needs another judge" : ""}` })))))
      : el("p", { class: "hint", text: "No scored entries yet." }));
  }));
}

function renderJudges() {
  const lean = { harsh: ["Harsh", "warn"], lenient: ["Lenient", "warn"], even: ["Even", ""] };
  $("judges").tBodies[0].replaceChildren(...result.judges.map((j) => {
    const diff = j.offset === null ? "" : `${fmt(Math.abs(j.offset))} ${j.offset < 0 ? "lower" : "higher"}${j.compared === "overall" ? " than the overall average" : ""}`;
    const [label, tone] = lean[j.lean] || ["", ""];
    return el("tr", {},
      el("th", { scope: "row" }, el("span", { class: "name", text: j.name }), j.note ? el("span", { class: "sub", text: j.note }) : null),
      el("td", { class: "num", "data-label": "Scored", text: String(j.load) + (j.excluded ? ` (+${j.excluded} left out)` : "") }),
      el("td", { class: "num", "data-label": "Average given", text: fmt(j.average) }),
      el("td", { "data-label": "Compared with others", text: diff }),
      el("td", { "data-label": "Reading" }, label ? el("span", { class: `badge ${tone ? `badge-${tone}` : ""}`, text: label }) : ""));
  }));
}

function renderCoverage() {
  const box = $("coverage");
  if (!result.coverage.length) {
    box.replaceChildren(el("p", { text: `Every entry has at least ${plural(result.settings.minJudges, "judge")}.` }));
    return;
  }
  box.replaceChildren(
    el("p", { class: "hint", text: "Suggestions go to the judges with the fewest scores who have no conflict and have not seen the entry." }),
    el("ul", { class: "cover" }, ...result.coverage.map((c) => el("li", {},
      el("span", { class: "name", text: `${c.name} (${c.entryId})` }),
      el("p", { class: "sub", text: `${[c.track, `${plural(c.count, "judge")} so far`].filter(Boolean).join(", ")}. Needs ${c.need} more.` }),
      el("p", { text: c.suggestions.length ? `Ask ${c.suggestions.map((s) => `${s.judge} (${s.load} scored)`).join(" and ")}.` : "" }),
      c.short ? el("p", { class: "sub", text: "Not enough free judges. Add a judge or lower the number needed." }) : null))));
}

function render() {
  const { stats, issues, coverage } = result;
  $("summary").textContent = `${plural(stats.entries, "entry", "entries")}, ${plural(stats.judges, "judge")}, ${plural(stats.scores, "score")} used`
    + `${stats.excluded ? ` (${stats.excluded} left out for a conflict)` : ""}. `
    + (coverage.length ? `${plural(coverage.length, "entry", "entries")} need${coverage.length === 1 ? "s" : ""} another judge.` : "Every entry has enough judges.");
  const box = $("issues");
  box.hidden = !issues.length;
  if (issues.length) {
    box.querySelector("summary").textContent = `${plural(issues.length, "problem")} in the files. Show them`;
    box.querySelector("ul").replaceChildren(...issues.slice(0, 100).map((i) => el("li", { text: i.message })));
  }
  const select = $("track");
  const keep = select.value;
  select.replaceChildren(el("option", { value: "", text: "All tracks" }), ...result.tracks.map((t) => el("option", { value: t, text: t })));
  select.value = result.tracks.includes(keep) ? keep : "";
  select.closest(".field").hidden = !result.tracks.length;
  renderTable();
  renderWinners();
  renderJudges();
  renderCoverage();
  $("print-note").textContent = `Printed from Judging Desk on ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}. Scores are adjusted for harsh and lenient judges.`;
}

function download() {
  const blob = new Blob(["﻿" + resultsCSV(result, { track: $("track").value })], { type: "text/csv;charset=utf-8" });
  const a = el("a", { href: URL.createObjectURL(blob), download: "judging-results.csv" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  announce("Results CSV downloaded.");
}

readInto($("entries-file"), (text) => { $("entries").value = text; announce("Entries loaded."); });
readInto($("scores-file"), (text) => { $("scores").value = text; refreshRubric(); announce("Scores loaded."); });
readInto($("rubric-file"), (text) => {
  const parsed = parseRubric(text);
  if (parsed.rubric.length) { rubric = parsed.rubric; renderRubric(); rerun(); }
  announce(parsed.issues.length ? parsed.issues.map((i) => i.message).join(" ") : "Rubric imported.");
});
let typing = null;
$("scores").addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(refreshRubric, 300); });
for (const id of ["min-judges", "spread", "conflicts"]) $(id).addEventListener("input", rerun);
$("track").addEventListener("change", renderTable);
$("rank").addEventListener("click", () => run({ jump: true }));
$("download").addEventListener("click", download);
$("print").addEventListener("click", () => window.print());
$("sample").addEventListener("click", () => {
  $("entries").value = sample.entries;
  $("scores").value = sample.scores;
  $("conflicts").value = sample.conflicts;
  rubric = parseRubric(sample.rubric).rubric;
  renderRubric();
  run({ jump: true });
});
