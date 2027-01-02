function validateNumber(name, value, min = 0, max = Infinity) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`Invalid value for ${name}`);
  }
}

function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let index = 0;

  while (value >= 1000 && index < units.length - 1) {
    value /= 1000;
    index++;
  }

  return `${Number(value.toFixed(2))} ${units[index]}`;
}

export function calculateQps({ dau, actionsPerUserPerDay, peakMultiplier, readRatio }) {
  validateNumber("dau", dau);
  validateNumber("actionsPerUserPerDay", actionsPerUserPerDay);
  validateNumber("peakMultiplier", peakMultiplier, 1);
  validateNumber("readRatio", readRatio, 0, 1);

  const avgQps = (dau * actionsPerUserPerDay) / 86400;
  const peakQps = avgQps * peakMultiplier;
  const readQps = avgQps * readRatio;
  const writeQps = avgQps * (1 - readRatio);

  return { avgQps, peakQps, readQps, writeQps };
}

export function calculateStorage({ writesPerDay, avgRecordBytes, replicationFactor, years }) {
  validateNumber("writesPerDay", writesPerDay);
  validateNumber("avgRecordBytes", avgRecordBytes);
  validateNumber("replicationFactor", replicationFactor, 1);
  validateNumber("years", years);

  const dailyBytes = writesPerDay * avgRecordBytes * replicationFactor;
  const yearlyBytes = dailyBytes * 365;
  const totalBytes = yearlyBytes * years;

  return {
    dailyBytes,
    yearlyBytes,
    totalBytes,
    dailyFormatted: formatBytes(dailyBytes),
    yearlyFormatted: formatBytes(yearlyBytes),
    totalFormatted: formatBytes(totalBytes)
  };
}

export function calculateBandwidth({ qps, avgPayloadBytes, cdnOffloadRatio }) {
  validateNumber("qps", qps);
  validateNumber("avgPayloadBytes", avgPayloadBytes);
  validateNumber("cdnOffloadRatio", cdnOffloadRatio, 0, 1);

  const ingressMbps = (qps * avgPayloadBytes * 8) / 1000000;
  const egressMbps = ingressMbps;
  const originEgressMbps = egressMbps * (1 - cdnOffloadRatio);

  return { ingressMbps, egressMbps, originEgressMbps };
}

export function calculateCacheSize({ dailyReads, avgObjectBytes, hotKeyFraction }) {
  validateNumber("dailyReads", dailyReads);
  validateNumber("avgObjectBytes", avgObjectBytes);
  validateNumber("hotKeyFraction", hotKeyFraction, 0, 1);

  const cacheBytes = dailyReads * avgObjectBytes * hotKeyFraction;
  const recommendedGb = cacheBytes / 1000000000;

  return { cacheBytes, recommendedGb };
}
