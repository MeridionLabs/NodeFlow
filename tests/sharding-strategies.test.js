import test from "node:test";
import assert from "node:assert/strict";
import { createLabModel } from "../src/labs/sharding-strategies/lab.js";

test("uniform range traffic follows key boundaries", () => {
  const model = createLabModel({ shardCount: 4, strategy: "range" });
  assert.equal(model.getShard(0), 0);
  assert.equal(model.getShard(249), 0);
  assert.equal(model.getShard(250), 1);
  assert.equal(model.getShard(999), 3);
  assert.deepEqual(
    model.getState().shards.map((shard) => shard.load),
    [250, 250, 250, 250]
  );
});

test("hash routing is deterministic and spreads uniform traffic", () => {
  const first = createLabModel();
  const second = createLabModel();
  assert.deepEqual(first.getState(), second.getState());
  for (const shard of first.getState().shards) {
    assert.ok(shard.load > 180 && shard.load < 320);
    assert.equal(shard.overloaded, false);
  }
  assert.equal(
    first.getState().shards.reduce((sum, shard) => sum + shard.load, 0),
    1000
  );
});

test("celebrity traffic flags a hot shard and splitting cannot divide a single key", () => {
  const model = createLabModel({ strategy: "range", workload: "skewed" });
  const hot = model.getShard(42);
  assert.equal(model.getState().shards[hot].overloaded, true);
  assert.equal(model.splitShard(hot), true);
  assert.equal(model.getState().shards.length, 5);
  assert.ok(model.getState().shards[model.getShard(42)].load >= 700);
  assert.equal(model.getState().shards[model.getShard(42)].overloaded, true);
});

test("settings reset ranges and invalid input is rejected", () => {
  const model = createLabModel();
  model.splitShard(0);
  model.setShardCount(3);
  model.setStrategy("range");
  model.setWorkload("skewed");
  assert.equal(model.getState().shards.length, 3);
  assert.equal(model.getState().workload, "skewed");
  assert.equal(model.splitShard(99), false);
  assert.throws(() => model.setShardCount(1), RangeError);
  assert.throws(() => model.setStrategy("other"), RangeError);
  assert.throws(() => model.setWorkload("other"), RangeError);
  assert.throws(() => model.getShard(1000), RangeError);
});
