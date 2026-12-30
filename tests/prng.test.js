import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32, createRng } from "../src/sim/prng.js";

test("mulberry32 is deterministic for the same seed", () => {
  const rng1 = mulberry32(12345);
  const rng2 = mulberry32(12345);
  const seq1 = Array.from({ length: 100 }, () => rng1());
  const seq2 = Array.from({ length: 100 }, () => rng2());
  assert.deepEqual(seq1, seq2, "same seed must produce identical sequences");
});

test("mulberry32 differs for different seeds", () => {
  const rng1 = mulberry32(1);
  const rng2 = mulberry32(2);
  const seq1 = Array.from({ length: 50 }, () => rng1());
  const seq2 = Array.from({ length: 50 }, () => rng2());
  assert.notDeepEqual(seq1, seq2, "different seeds should diverge quickly");
});

test("mulberry32 outputs are in [0, 1)", () => {
  const rng = mulberry32(99);
  for (let i = 0; i < 10000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1, `value ${v} out of [0,1)`);
  }
});

test("mulberry32 has no duplicates in a large sample (collision resistance)", () => {
  const rng = mulberry32(7);
  const seen = new Set();
  let dupes = 0;
  for (let i = 0; i < 100000; i++) {
    const v = rng();
    if (seen.has(v)) dupes++;
    seen.add(v);
  }
  // 2^32 possible values; expect negligible collisions in 100k samples.
  assert.ok(dupes < 5, `unexpected duplicate rate: ${dupes}`);
});

test("mulberry32 is uniform (chi-square sanity on 10 buckets)", () => {
  const rng = mulberry32(42);
  const buckets = new Array(10).fill(0);
  const n = 100000;
  for (let i = 0; i < n; i++) {
    buckets[Math.floor(rng() * 10)]++;
  }
  // Expected 10000 per bucket; allow generous bounds for statistical sanity.
  for (const count of buckets) {
    assert.ok(count > 9000 && count < 11000, `bucket out of range: ${count}`);
  }
});

test("createRng int() is inclusive of min and max", () => {
  const rng = createRng(3);
  let sawMin = false;
  let sawMax = false;
  for (let i = 0; i < 5000; i++) {
    const v = rng.int(5, 10);
    assert.ok(v >= 5 && v <= 10, `int out of range: ${v}`);
    if (v === 5) sawMin = true;
    if (v === 10) sawMax = true;
  }
  assert.ok(sawMin, "min value never observed");
  assert.ok(sawMax, "max value never observed");
});

test("createRng float() respects bounds", () => {
  const rng = createRng(11);
  for (let i = 0; i < 5000; i++) {
    const v = rng.float(-10, 10);
    assert.ok(v >= -10 && v < 10, `float out of range: ${v}`);
  }
});

test("createRng bool() with p=0/1 is deterministic", () => {
  const r0 = createRng(5);
  for (let i = 0; i < 100; i++) assert.equal(r0.bool(0), false);
  const r1 = createRng(6);
  for (let i = 0; i < 100; i++) assert.equal(r1.bool(1), true);
});

test("createRng shuffle does not mutate input and preserves elements", () => {
  const rng = createRng(17);
  const input = [1, 2, 3, 4, 5, 6, 7, 8];
  const shuffled = rng.shuffle(input);
  assert.deepEqual(input, [1, 2, 3, 4, 5, 6, 7, 8], "input must not be mutated");
  assert.deepEqual(
    shuffled.slice().sort((a, b) => a - b),
    input,
    "same multiset"
  );
  assert.notDeepEqual(shuffled, input, "shuffle should reorder for this seed (probabilistically)");
});

test("createRng shuffle is deterministic for the same seed", () => {
  const a = createRng(123).shuffle([1, 2, 3, 4, 5, 6]);
  const b = createRng(123).shuffle([1, 2, 3, 4, 5, 6]);
  assert.deepEqual(a, b);
});

test("simulation reproducibility: same seed + same ops = same result", () => {
  function simulate(seed, steps) {
    const rng = createRng(seed);
    const total = [];
    for (let i = 0; i < steps; i++) {
      total.push(rng.int(0, 100));
    }
    return total;
  }
  assert.deepEqual(simulate(2024, 200), simulate(2024, 200));
  assert.notDeepEqual(simulate(2024, 200), simulate(2025, 200));
});
