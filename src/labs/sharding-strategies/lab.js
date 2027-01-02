const KEY_SPACE = 1000;
const REQUESTS = 1000;

function hashKey(key) {
  let value = key + 1;
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value ^ (value >>> 16)) >>> 0;
}

function validateCount(count) {
  if (!Number.isInteger(count) || count < 2 || count > 8) {
    throw new RangeError("Shard count must be an integer from 2 to 8");
  }
}

function validateStrategy(strategy) {
  if (!["hash", "range"].includes(strategy)) throw new RangeError("Unknown strategy");
}

function validateWorkload(workload) {
  if (!["uniform", "skewed"].includes(workload)) throw new RangeError("Unknown workload");
}

function workloadKeys(workload) {
  if (workload === "uniform") return Array.from({ length: REQUESTS }, (_, i) => i);
  return [
    ...Array.from({ length: 300 }, (_, i) => Math.floor((i * KEY_SPACE) / 300)),
    ...Array(700).fill(42)
  ];
}

export function createLabModel({ shardCount = 4, strategy = "hash", workload = "uniform" } = {}) {
  validateCount(shardCount);
  validateStrategy(strategy);
  validateWorkload(workload);

  function evenRanges() {
    return Array.from({ length: shardCount }, (_, i) => ({
      start: Math.floor((i * KEY_SPACE) / shardCount),
      end: Math.floor(((i + 1) * KEY_SPACE) / shardCount)
    }));
  }

  let ranges = evenRanges();

  function getShard(key) {
    if (!Number.isInteger(key) || key < 0 || key >= KEY_SPACE) {
      throw new RangeError("Key must be an integer from 0 to 999");
    }
    const position = strategy === "hash" ? hashKey(key) % KEY_SPACE : key;
    return ranges.findIndex(({ start, end }) => position >= start && position < end);
  }

  function getState() {
    const loads = Array(ranges.length).fill(0);
    for (const key of workloadKeys(workload)) loads[getShard(key)]++;
    const average = REQUESTS / ranges.length;
    return {
      strategy,
      workload,
      shardCount: ranges.length,
      average,
      totalRequests: REQUESTS,
      shards: ranges.map((range, index) => ({
        ...range,
        load: loads[index],
        overloaded: loads[index] > 2 * average
      }))
    };
  }

  function setShardCount(count) {
    validateCount(count);
    shardCount = count;
    ranges = evenRanges();
  }

  function setStrategy(value) {
    validateStrategy(value);
    strategy = value;
    shardCount = ranges.length;
    ranges = evenRanges();
  }

  function setWorkload(value) {
    validateWorkload(value);
    workload = value;
  }

  function splitShard(index) {
    const range = ranges[index];
    if (!range || range.end - range.start < 2 || ranges.length >= 8) return false;
    const mid = Math.floor((range.start + range.end) / 2);
    ranges.splice(index, 1, { start: range.start, end: mid }, { start: mid, end: range.end });
    return true;
  }

  return { getShard, getState, setShardCount, setStrategy, setWorkload, splitShard };
}
