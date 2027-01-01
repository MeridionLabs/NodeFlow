import test from "node:test";
import assert from "node:assert/strict";
import { createLabModel } from "../src/labs/cache-lru/lab.js";

const keys = (state) => state.entries.map((entry) => entry.key);

test("GET promotes a hit and the next PUT evicts the least recently used key", () => {
  const cache = createLabModel({ capacity: 3 });
  cache.put("A");
  cache.put("B");
  cache.put("C");
  assert.deepEqual(keys(cache.get("A")), ["B", "C", "A"]);
  const state = cache.put("D");
  assert.deepEqual(keys(state), ["C", "A", "D"]);
  assert.match(state.narration, /evicted B/);
});

test("misses leave order unchanged and only GET affects the hit ratio", () => {
  const cache = createLabModel({ capacity: 2 });
  cache.put("A");
  cache.put("B");
  const miss = cache.get("C");
  assert.deepEqual(keys(miss), ["A", "B"]);
  assert.equal(miss.misses, 1);
  assert.equal(miss.hitRatio, 0);
  cache.get("A");
  const state = cache.getState();
  assert.equal(state.hits, 1);
  assert.equal(state.misses, 1);
  assert.equal(state.hitRatio, 0.5);
});

test("updating a key promotes it without evicting another key", () => {
  const cache = createLabModel({ capacity: 2 });
  cache.put("A", "first");
  cache.put("B");
  const state = cache.put("A", "updated");
  assert.deepEqual(state.entries, [
    { key: "B", value: "B" },
    { key: "A", value: "updated" }
  ]);
  assert.match(state.narration, /updated/);
  assert.equal(state.hits + state.misses, 0);
});

test("capacity one evicts on a new key and reset clears counters", () => {
  const cache = createLabModel({ capacity: 1 });
  cache.put("A");
  cache.get("A");
  assert.deepEqual(keys(cache.put("B")), ["B"]);
  const state = cache.reset();
  assert.deepEqual(state.entries, []);
  assert.equal(state.hits, 0);
  assert.equal(state.misses, 0);
  assert.equal(state.capacity, 1);
});

test("invalid input is rejected without changing the cache", () => {
  for (const capacity of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => createLabModel({ capacity }), RangeError);
  }
  const cache = createLabModel();
  cache.put("A");
  assert.throws(() => cache.get(" "), TypeError);
  assert.throws(() => cache.put(null), TypeError);
  assert.deepEqual(keys(cache.getState()), ["A"]);
});

test("changing a returned entries array does not reorder the cache", () => {
  const cache = createLabModel();
  cache.put("A");
  const snapshot = cache.put("B");
  snapshot.entries.reverse();
  snapshot.entries[0].key = "changed";
  assert.deepEqual(keys(cache.getState()), ["A", "B"]);
});
