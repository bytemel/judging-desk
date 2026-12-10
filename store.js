// Saves a tool's working state on this device only, in localStorage. Nothing is uploaded.
// Every key starts with the tool's name: the GitHub Pages tools share one origin, so clearing
// one tool must never touch another tool's data (an event's guest list, for example).
export function makeStore(tool, storage = globalThis.localStorage) {
  const prefix = `${tool}:`;
  return {
    get(name) {
      try { const v = storage.getItem(prefix + name); return v === null ? null : JSON.parse(v); } catch { return null; }
    },
    set(name, value) {
      try { storage.setItem(prefix + name, JSON.stringify(value)); return true; } catch { return false; }
    },
    clear() {
      try {
        for (let i = storage.length - 1; i >= 0; i--) { const key = storage.key(i); if (key && key.startsWith(prefix)) storage.removeItem(key); }
      } catch { /* storage blocked: nothing was saved either */ }
    },
  };
}
