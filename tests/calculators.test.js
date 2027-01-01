import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateQps,
  calculateStorage,
  calculateBandwidth,
  calculateCacheSize
} from "../calculators/capacity.js";

test("calculates average, peak, read and write QPS", () => {
  const result = calculateQps({
    dau: 86400,
    actionsPerUserPerDay: 10,
    peakMultiplier: 3,
    readRatio: 0.8
  });

  assert.equal(result.avgQps, 10);
  assert.equal(result.peakQps, 30);
  assert.equal(result.readQps, 8);
  assert.ok(Math.abs(result.writeQps - 2) < 0.000001);
});

test("returns zero QPS for zero users", () => {
  assert.deepEqual(
    calculateQps({
      dau: 0,
      actionsPerUserPerDay: 10,
      peakMultiplier: 3,
      readRatio: 0.5
    }),
    {
      avgQps: 0,
      peakQps: 0,
      readQps: 0,
      writeQps: 0
    }
  );
});

test("calculates replicated storage over multiple years", () => {
  const result = calculateStorage({
    writesPerDay: 1000,
    avgRecordBytes: 1000,
    replicationFactor: 2,
    years: 2
  });

  assert.equal(result.dailyBytes, 2000000);
  assert.equal(result.yearlyBytes, 730000000);
  assert.equal(result.totalBytes, 1460000000);
  assert.equal(result.dailyFormatted, "2 MB");
  assert.equal(result.totalFormatted, "1.46 GB");
});

test("calculates bandwidth and CDN offload", () => {
  const result = calculateBandwidth({
    qps: 1000,
    avgPayloadBytes: 1000,
    cdnOffloadRatio: 0.75
  });

  assert.equal(result.ingressMbps, 8);
  assert.equal(result.egressMbps, 8);
  assert.equal(result.originEgressMbps, 2);
});

test("full CDN offload reduces origin egress to zero", () => {
  const result = calculateBandwidth({
    qps: 1000,
    avgPayloadBytes: 1000,
    cdnOffloadRatio: 1
  });

  assert.equal(result.originEgressMbps, 0);
});

test("calculates cache size in decimal gigabytes", () => {
  const result = calculateCacheSize({
    dailyReads: 1000000,
    avgObjectBytes: 1000,
    hotKeyFraction: 0.2
  });

  assert.equal(result.cacheBytes, 200000000);
  assert.equal(result.recommendedGb, 0.2);
});

test("rejects invalid QPS inputs", () => {
  for (const dau of [-1, NaN, Infinity]) {
    assert.throws(
      () =>
        calculateQps({
          dau,
          actionsPerUserPerDay: 10,
          peakMultiplier: 2,
          readRatio: 0.5
        }),
      RangeError
    );
  }
});

test("rejects invalid replication factor", () => {
  assert.throws(
    () =>
      calculateStorage({
        writesPerDay: 100,
        avgRecordBytes: 1000,
        replicationFactor: 0,
        years: 1
      }),
    RangeError
  );
});

test("rejects invalid CDN offload ratio", () => {
  assert.throws(
    () =>
      calculateBandwidth({
        qps: 100,
        avgPayloadBytes: 1000,
        cdnOffloadRatio: 1.5
      }),
    RangeError
  );
});

test("rejects invalid cache fraction", () => {
  assert.throws(
    () =>
      calculateCacheSize({
        dailyReads: 1000,
        avgObjectBytes: 500,
        hotKeyFraction: -0.2
      }),
    RangeError
  );
});
