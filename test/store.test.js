import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStore } from "../store.js";

function fakeStorage() {
  const m = new Map();
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    map: m,
  };
}

test("store saves, reads back and clears only its own tool's keys", () => {
  const s = fakeStorage();
  s.setItem("event-checkin:guests", "[1]");
  const store = makeStore("judging-desk", s);
  assert.equal(store.get("session"), null);
  assert.equal(store.set("session", { a: 1 }), true);
  assert.deepEqual(store.get("session"), { a: 1 });
  store.set("other", 2);
  store.clear();
  assert.equal(store.get("session"), null);
  assert.equal(s.getItem("event-checkin:guests"), "[1]");
});

test("store survives corrupt JSON and a full or blocked storage", () => {
  const s = fakeStorage();
  s.setItem("t:bad", "{not json");
  const store = makeStore("t", s);
  assert.equal(store.get("bad"), null);
  s.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(store.set("x", 1), false);
});
