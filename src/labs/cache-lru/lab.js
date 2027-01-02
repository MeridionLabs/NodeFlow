/** Create an LRU cache model. Entries are ordered from least to most recently used. */
export function createLabModel({ capacity = 3 } = {}) {
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    throw new RangeError("Capacity must be a positive integer.");
  }

  const entries = new Map();
  let hits = 0;
  let misses = 0;
  let narration = "The cache is empty.";

  function state() {
    const total = hits + misses;
    return {
      capacity,
      entries: [...entries].map(([key, value]) => ({ key, value })),
      hits,
      misses,
      hitRatio: total ? hits / total : 0,
      narration
    };
  }

  function checkKey(key) {
    if (typeof key !== "string" || !key.trim()) {
      throw new TypeError("Enter a non-empty key.");
    }
  }

  function get(key) {
    checkKey(key);
    if (!entries.has(key)) {
      misses += 1;
      narration = `GET ${key} missed. Recency stays the same.`;
      return state();
    }
    hits += 1;
    const value = entries.get(key);
    entries.delete(key);
    entries.set(key, value);
    narration = `GET ${key} hit. It is now the most recently used key.`;
    return state();
  }

  function put(key, value = key) {
    checkKey(key);
    let evicted;
    const existed = entries.has(key);
    if (existed) {
      entries.delete(key);
    } else if (entries.size === capacity) {
      evicted = entries.keys().next().value;
      entries.delete(evicted);
    }
    entries.set(key, value);
    narration =
      evicted !== undefined
        ? `PUT ${key} evicted ${evicted}, the least recently used key.`
        : `PUT ${key} ${existed ? "updated" : "inserted"} it as the most recently used key.`;
    return state();
  }

  function reset() {
    entries.clear();
    hits = 0;
    misses = 0;
    narration = "The cache is empty.";
    return state();
  }

  return { get, put, reset, getState: state };
}
