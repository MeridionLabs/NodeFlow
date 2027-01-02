import test from "node:test";
import assert from "node:assert/strict";
import {
  createLabModel,
  hashKey,
  movedPercentage,
  RING_SIZE
} from "../src/labs/consistent-hashing/lab.js";

const keys = Array.from({ length: 10000 }, (_, i) => `key-${i}`);

test("hashes and ownership are deterministic regardless of insertion order", () => {
  const first = createLabModel({ nodes: ["A", "B"], vnodes: 50 });
  const second = createLabModel({ nodes: ["B", "A"], vnodes: 50 });
  assert.equal(hashKey("key-1"), hashKey("key-1"));
  assert.ok(hashKey("key-1") >= 0 && hashKey("key-1") < RING_SIZE);
  assert.deepEqual(first.getRing(), second.getRing());
  assert.deepEqual(first.getKeyDistribution(keys), second.getKeyDistribution(keys));
});

for (const vnodes of [50, 100]) {
  test(`adding a cache with ${vnodes} virtual nodes moves approximately one share`, () => {
    const model = createLabModel({ nodes: ["A", "B", "C", "D"], vnodes });
    const before = model.getKeyDistribution(keys);
    model.addNode("E");
    const after = model.getKeyDistribution(keys);
    const moved = movedPercentage(before, after);
    assert.ok(moved > 14 && moved < 26, `Moved ${moved}%`);
    for (let i = 0; i < keys.length; i++) {
      if (before[i].node !== after[i].node) assert.equal(after[i].node, "E");
    }
    model.removeNode("E");
    assert.deepEqual(model.getKeyDistribution(keys), before);
  });
}

test("empty rings, duplicates, and virtual node changes are handled", () => {
  const model = createLabModel({ nodes: [], vnodes: 1 });
  assert.equal(model.getOwner("x"), null);
  assert.equal(model.addNode("A"), true);
  assert.equal(model.addNode("A"), false);
  assert.equal(model.getOwner("x"), "A");
  model.setVnodes(50);
  assert.equal(model.getRing().length, 50);
  assert.throws(() => model.setVnodes(0), RangeError);
  assert.throws(() => model.addNode(" "), TypeError);
  assert.equal(model.removeNode("missing"), false);
  assert.equal(movedPercentage([], []), 0);
});
