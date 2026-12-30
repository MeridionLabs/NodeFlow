# Simulation Math: Percentiles, Queueing, and Metrics

A conceptual guide to the statistical and queueing-theory foundations behind NodeFlow's discrete-event simulator. Written for contributors and learners — no advanced math required.

---

## Why Percentiles Matter

When you run a load test, you get a distribution of response times:

```
Request #    Latency (ms)
1            12
2            14
3            13
4            45     ← GC pause
5            11
6            12
7            13
8            67     ← lock contention
9            11
10           12
```

**Average (mean) = 21 ms** — but 80% of requests were < 15 ms. The mean is skewed by outliers.

**Percentiles** tell you what _most_ users experience:

| Percentile   | Meaning                              | In this example |
| ------------ | ------------------------------------ | --------------- |
| p50 (median) | 50% of requests are faster than this | 12.5 ms         |
| p95          | 95% of requests are faster than this | 45 ms           |
| p99          | 99% of requests are faster than this | 67 ms           |

> **Rule of thumb:** If p99 ≫ p50, you have tail latency problems. A system with p50=10ms but p99=2000ms feels "usually fast, occasionally broken."

---

## What NodeFlow Tracks

`metrics.js` (planned) will compute these from the discrete-event simulation:

| Metric               | Formula / Definition                      | Why It Matters                |
| -------------------- | ----------------------------------------- | ----------------------------- |
| **p50 latency**      | Median of all completed request latencies | Typical user experience       |
| **p95 latency**      | 95th percentile                           | SLA target for most users     |
| **p99 latency**      | 99th percentile                           | Tail latency, worst-case feel |
| **Throughput (RPS)** | Completed requests / simulated seconds    | Capacity measurement          |
| **Error rate**       | Failed requests / total requests          | Reliability                   |
| **Queue depth**      | Requests waiting at each node (max/avg)   | Backpressure visibility       |
| **Cache hit ratio**  | Cache hits / (hits + misses)              | Cache effectiveness           |

All latencies are **virtual-time milliseconds** from the seeded PRNG simulation — fully reproducible.

---

## Latency Percentiles: Formal Definition

Given a sorted list of _n_ latency samples $L_1 \le L_2 \le \dots \le L_n$:

$$p_k = L_{\lceil k/100 \times n \rceil}$$

NodeFlow uses the **nearest-rank method** (same as Prometheus `histogram_quantile`). For streaming computation without storing all samples, the simulator uses a **t-digest** or **HDR histogram** approximation (TBD in implementation).

---

## Queueing Theory Basics

NodeFlow's simulator models systems as networks of **queues**. Each node (service, cache, load balancer) has:

- **Arrival process** — how requests enter (Poisson, constant rate, bursty)
- **Service process** — how long each request takes (deterministic, exponential, custom)
- **Queue discipline** — FIFO, priority, etc. (NodeFlow: FIFO)
- **Capacity** — max concurrent requests (or infinite)

### Little's Law

The most fundamental queueing identity:

$$L = \lambda \times W$$

| Symbol    | Meaning                                                     |
| --------- | ----------------------------------------------------------- |
| $L$       | Average number of requests in the system (queue + service)  |
| $\lambda$ | Throughput (arrival rate = completion rate in steady state) |
| $W$       | Average time a request spends in the system (latency)       |

**Practical use:** If you measure RPS ($\lambda$) and average latency ($W$), Little's Law gives you the average concurrency ($L$). Or: if you know max concurrency and target latency, you can derive max throughput.

### Utilization & Saturation

For a single server with service time $S$ and arrival rate $\lambda$:

$$\rho = \lambda \times S \quad \text{(utilization, must be $< 1$ for stability)}$$

As $\rho \to 1$, queue depth and latency explode non-linearly. This is why **running at 80% utilization** is a common operational rule — headroom for bursts.

### M/M/1 Queue (Reference Model)

| Assumption                                      | Formula                                          |
| ----------------------------------------------- | ------------------------------------------------ |
| Poisson arrivals, exponential service, 1 server |                                                  |
| Mean queue length                               | $L_q = \frac{\rho^2}{1-\rho}$                    |
| Mean system time (latency)                      | $W = \frac{S}{1-\rho}$                           |
| p99 latency approx                              | $W_{99} \approx 4.6 \times W$ (exponential tail) |

Real systems deviate (service times aren't exponential), but the **qualitative shape holds**: latency grows sharply as utilization approaches 1.

---

## Discrete-Event Simulation in NodeFlow

### Virtual Time

- No `Date.now()` — time advances by jumping to the next scheduled event.
- **Deterministic**: same seed → same event sequence → same metrics.
- Enables **fast-forwarding** (simulate hours in milliseconds) and **exact replay**.

### Event Queue (Min-Heap)

Events are tuples `(time, type, payload)`. The engine:

1. Pops earliest event
2. Advances virtual clock to event time
3. Executes handler (may schedule new events)
4. Repeats until queue empty or time limit reached

### Seeded PRNG (Mulberry32)

```js
// Deterministic, fast, good statistical properties
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```

All randomness (inter-arrival times, service times, failure injections) uses this. **No `Math.random()`** in `src/sim/`.

---

## Metrics Collection Algorithm

For each completed request, the simulator records:

- `startTime` (virtual clock when request entered system)
- `endTime` (virtual clock when response returned)
- `path` (sequence of nodes visited)
- `outcome` (ok / error / timeout)

At the end of a simulation run, metrics are computed:

```js
function computePercentiles(samples, percentiles = [50, 95, 99]) {
  const sorted = [...samples].sort((a, b) => a - b);
  return percentiles.map((p) => {
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, idx)];
  });
}
```

Throughput = `completedCount / (endTime - startTime)` where times are virtual seconds.

---

## Failure Injection & Resilience Metrics

`failures.js` injects:

- **Kill node** — drop all in-flight requests, reject new ones
- **Inject latency** — add fixed/jittered delay to service time
- **Packet drop** — randomly discard requests (simulate network loss)
- **Traffic spike** — multiply arrival rate for a window

Metrics captured **during and after** failures:

- Error rate spike
- Latency degradation (p99 before vs during)
- Recovery time (time to return to baseline p50/p99)
- Queue buildup / drain rate

---

## Reading a NodeFlow Metrics Panel

When you run a lab or canvas simulation, the metrics dock shows:

```
┌────────────────────────────────────────────────────────────┐
│  Throughput:  1,247 RPS    │  Error Rate:  0.3%            │
│  p50:   12 ms  │  p95:  38 ms  │  p99:  112 ms  │          │
│  Queue Depth (max/avg):  42 / 3.1                          │
│  Cache Hit Ratio:  87.4%                                    │
│  ────────────────────────────────────────────────────────  │
│  ████████████░░░░░░░░░░░░  Latency distribution (p50-p99)  │
└────────────────────────────────────────────────────────────┘
```

**Interpretation checklist:**

- [ ] p99 < 2× p95? (healthy tail)
- [ ] Error rate < 1%? (SLO)
- [ ] Queue depth not growing unbounded? (stable)
- [ ] Cache hit ratio > 80%? (effective caching)

---

## Further Reading

- **Queueing Theory:** _Queueing Systems_ by Leonard Kleinrock (classic)
- **Latency Percentiles:** "How NOT to Measure Latency" — Gil Tene (Azul)
- **t-digest:** "Computing Extremely Accurate Quantiles Using t-Digests" — Ted Dunning
- **HDR Histogram:** "A High Dynamic Range Histogram" — Gil Tene
- **Little's Law:** "A Proof of the Queuing Formula: L = λW" — John Little (1961)

---

## Contributing

When you implement or modify `metrics.js`:

1. Keep it **pure** — no DOM, no `Math.random()`, no `Date.now()`
2. Use the seeded PRNG from `engine.js` (`ctx.rng()`)
3. Add unit tests in `tests/` for percentile accuracy
4. Document any approximation algorithm (t-digest bucket count, etc.)

See [CONTRIBUTING.md](../CONTRIBUTING.md) and [docs/how-to-contribute-a-module.md](../docs/how-to-contribute-a-module.md).
