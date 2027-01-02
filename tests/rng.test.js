import test from "node:test";
import assert from "node:assert/strict";
import { createRng } from "../src/sim/rng.js";

test("the default stream starts at the Mulberry32 seed 1 values", () => {
  const rng = createRng();
  assert.equal(rng(), 0.6270739405881613);
  assert.equal(rng(), 0.002735721180215478);
});

test("independent streams replay the same unsigned seed in [0, 1)", () => {
  for (const seed of [0, 1, 42, 0xffffffff]) {
    const first = createRng(seed);
    const second = createRng(seed);
    for (let i = 0; i < 1000; i++) {
      const value = first();
      assert.ok(value >= 0 && value < 1);
      assert.equal(value, second());
    }
  }
});
