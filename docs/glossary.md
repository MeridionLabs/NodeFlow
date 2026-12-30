# System Design Glossary

A starter glossary of 15 foundational terms used throughout NodeFlow's Concept Labs, case studies, and Architecture Canvas. Each entry is written in plain language with a one-line definition, a short explanation, and where it shows up in NodeFlow.

---

## 1. Rate Limiting

**Definition:** Controlling how many requests a client or service can make within a time window.

**Explanation:** Rate limiting protects downstream services from being overwhelmed by throttling or rejecting excess requests. Common algorithms include Token Bucket and Leaky Bucket. When a client exceeds its allowance, the server typically responds with HTTP `429 Too Many Requests`.

**NodeFlow:** Implemented in the Token Bucket Rate Limiter Concept Lab (`src/labs/rate-limiter-token-bucket/`).

---

## 2. Token Bucket

**Definition:** A rate-limiting algorithm that permits bursts up to a bucket's capacity while enforcing a long-term average rate.

**Explanation:** Tokens are added to a bucket at a fixed rate. Each request consumes one token. If the bucket is empty, the request is rejected or delayed. Unexpended tokens accumulate up to the bucket capacity, allowing short bursts.

**NodeFlow:** Core component of the Token Bucket lab; simulated as a `src/sim/components/` node.

---

## 3. Load Balancing

**Definition:** Distributing incoming requests across multiple backend servers to optimize resource use and avoid overloading any single node.

**Explanation:** Strategies include Round Robin, Least Connections, Weighted Round Robin, and IP Hash. A load balancer sits in front of a pool of servers and forwards each request to the healthiest available backend.

**NodeFlow:** Planned as a Concept Lab in Month 1, Week 2 of the roadmap.

---

## 4. Caching

**Definition:** Storing copies of frequently accessed data in a fast-access layer to reduce latency and load on the primary data store.

**Explanation:** A cache holds key-value pairs with an optional TTL (time-to-live). On a cache hit, data is served immediately; on a miss, the system fetches from the source and populates the cache. Common eviction policies: LRU (Least Recently Used) and LFU (Least Frequently Used).

**NodeFlow:** Planned Cache lab with LRU and LFU policies.

---

## 5. LRU (Least Recently Used)

**Definition:** A cache eviction policy that discards the least recently accessed item when the cache is full.

**Explanation:** Each cache entry tracks its last access time. When capacity is reached and a new entry must be added, the entry with the oldest access timestamp is removed. LRU approximates the principle that recently used data is likely to be used again soon.

**NodeFlow:** Component planned in `src/sim/components/cache.js`.

---

## 6. Consistent Hashing

**Definition:** A hashing technique that minimizes key remapping when nodes are added or removed from a distributed system.

**Explanation:** Both keys and nodes are placed on a logical ring using a hash function. A key is assigned to the first node encountered moving clockwise around the ring. When a node is added or removed, only the keys near that node's position are remapped — far fewer than traditional modulo hashing.

**NodeFlow:** Planned as a Concept Lab in Month 1, Week 3.

---

## 7. Sharding

**Definition:** Horizontally partitioning a dataset across multiple databases or shards so each shard holds a subset of the data.

**Explanation:** A shard key (e.g., `user_id`) determines which shard a record lives on. Sharding improves write throughput and query performance by parallelizing work across independent shards. The challenge is choosing a shard key that distributes load evenly.

**NodeFlow:** Planned Sharding & Replication labs in Month 1, Week 4.

---

## 8. Replication

**Definition:** Maintaining copies of the same data on multiple nodes for availability, durability, and read scalability.

**Explanation:** Leader-based replication sends writes to a primary (leader) node, which streams changes to followers. Followers can serve read traffic. If the leader fails, a follower is promoted. Trade-offs include consistency vs. availability and replication lag.

**NodeFlow:** Planned Replication & Leader Election lab.

---

## 9. Leader Election

**Definition:** A distributed algorithm for choosing a single coordinator node among a cluster of peers.

**Explanation:** When the current leader fails, the remaining nodes run an election to pick a new leader. This avoids split-brain scenarios where multiple nodes believe they are the leader. Common approaches: Raft, Paxos, and heartbeat-based timeouts.

**NodeFlow:** Part of the Replication & Leader Election lab.

---

## 10. Circuit Breaker

**Definition:** A pattern that prevents a service from repeatedly calling a failing dependency, giving it time to recover.

**Explanation:** The breaker has three states: Closed (requests pass through), Open (requests fail fast without calling the dependency), and Half-Open (a limited trial request tests recovery). After repeated failures, the breaker trips Open; after a timeout, it moves to Half-Open.

**NodeFlow:** Planned for Month 2 (circuit breakers, retries, message queues).

---

## 11. Retry with Backoff

**Definition:** Automatically reissuing a failed request after a delay, increasing the delay on successive failures.

**Explanation:** Retries handle transient failures (network blips, temporary overload). Exponential backoff doubles the wait between attempts (e.g., 100ms, 200ms, 400ms) often with jitter to prevent thundering herds. Retries must be idempotent to avoid duplicate side effects.

**NodeFlow:** Planned for Month 2 resilience patterns.

---

## 12. Throughput (RPS)

**Definition:** The number of requests a system can process per second.

**Explanation:** Measured as Requests Per Second (RPS) or Transactions Per Second (TPS). Throughput depends on per-request latency, concurrency, and hardware. A system can have high throughput but high latency if it processes many requests slowly in parallel.

**NodeFlow:** Tracked by `metrics.js` in `src/sim/`.

---

## 13. Latency Percentiles (p50, p95, p99)

**Definition:** Latency values below which a given percentage of requests complete.

**Explanation:** p50 (median) means half of requests are faster than this value. p95 means 95% complete within this time; 5% are slower outliers. p99 captures the tail experience. High p99 with low p50 indicates occasional severe delays (tail latency).

**NodeFlow:** Collected by the metrics collector in `src/sim/metrics.js`.

---

## 14. Availability

**Definition:** The proportion of time a system is operational and able to serve requests.

**Explanation:** Often expressed as "nines" (e.g., 99.9% = "three nines", roughly 43 minutes of downtime per month). Availability is improved through redundancy, failover, and fast recovery. The CAP theorem trades availability against consistency during network partitions.

**NodeFlow:** A key goal of replication, leader election, and failure injection labs.

---

## 15. Idempotency

**Definition:** An operation that produces the same result no matter how many times it is applied.

**Explanation:** Idempotent operations are safe to retry. Reading a value is idempotent; debiting an account is not unless a unique request ID is used to detect and discard duplicates. Idempotency is essential when combining retries with network uncertainty.

**NodeFlow:** Relevant when implementing retries and circuit breakers; mentioned in case-study checklists.

---

## How to Use This Glossary

- Read a term before starting the lab that uses it.
- Link terms from lab `README.md` files so learners can jump to definitions.
- Suggest new terms in GitHub Discussions or open a PR to add missing entries.

_Maintained as part of NodeFlow's documentation track. Contributions welcome — see CONTRIBUTING.md._
