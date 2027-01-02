import test from "node:test";
import assert from "node:assert/strict";
import { createEventQueue } from "../src/sim/event-queue.js";

test("empty queue pop() and peek() return undefined and size() is 0", () => {
  const q = createEventQueue();
  assert.equal(q.size(), 0);
  assert.equal(q.peek(), undefined);
  assert.equal(q.pop(), undefined);
});

test("orders events by atMs ascending", () => {
  const q = createEventQueue();
  q.push({ atMs: 50, seq: 1, id: "e50" });
  q.push({ atMs: 10, seq: 2, id: "e10" });
  q.push({ atMs: 30, seq: 3, id: "e30" });
  q.push({ atMs: 20, seq: 4, id: "e20" });

  assert.equal(q.size(), 4);
  assert.equal(q.peek().id, "e10");

  const popped = [];
  while (q.size() > 0) {
    popped.push(q.pop().id);
  }
  assert.deepEqual(popped, ["e10", "e20", "e30", "e50"]);
  assert.equal(q.pop(), undefined);
});

test("preserves deterministic FIFO tie-breaking for equal atMs values", () => {
  const q = createEventQueue();
  q.push({ atMs: 100, seq: 3, id: "third" });
  q.push({ atMs: 100, seq: 1, id: "first" });
  q.push({ atMs: 100, seq: 2, id: "second" });
  q.push({ atMs: 50, seq: 99, id: "earlier" });

  const order = [];
  while (q.size() > 0) {
    order.push(q.pop().id);
  }
  assert.deepEqual(order, ["earlier", "first", "second", "third"]);
});

test("preserves insertion FIFO order when seq is omitted on equal atMs", () => {
  const q = createEventQueue();
  for (let i = 0; i < 10; i += 1) {
    q.push({ atMs: 25, id: `item-${i}` });
  }

  const order = [];
  while (q.size() > 0) {
    order.push(q.pop().id);
  }
  assert.deepEqual(
    order,
    Array.from({ length: 10 }, (_, i) => `item-${i}`)
  );
});

test("clear() empties the queue", () => {
  const q = createEventQueue();
  q.push({ atMs: 1, seq: 1 });
  q.push({ atMs: 2, seq: 2 });
  assert.equal(q.size(), 2);

  q.clear();
  assert.equal(q.size(), 0);
  assert.equal(q.peek(), undefined);
  assert.equal(q.pop(), undefined);
});

test("handles large volume of events in sorted order", () => {
  const q = createEventQueue();
  const count = 2000;
  for (let i = 0; i < count; i += 1) {
    // Deterministic pseudo-shuffled timestamps
    const atMs = (i * 7919) % 500;
    q.push({ atMs, seq: i });
  }

  assert.equal(q.size(), count);
  let prev = { atMs: -Infinity, seq: -Infinity };
  while (q.size() > 0) {
    const cur = q.pop();
    assert.ok(
      cur.atMs > prev.atMs || (cur.atMs === prev.atMs && cur.seq > prev.seq),
      `Out of order: prev=(${prev.atMs},${prev.seq}) cur=(${cur.atMs},${cur.seq})`
    );
    prev = cur;
  }
});
