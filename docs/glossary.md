# System Design Glossary

A beginner-friendly list of 15 core terms that come up again and again in system design. Each term is explained in simple words, followed by one real-world example so you can picture what it means outside a textbook.

## 1. Latency

Latency is the time taken for a single request to finish — from sending it to getting the response back. Lower latency feels faster to the user.

**Example:** You tap your news app to refresh, and the articles appear two seconds later — that wait is the latency.

## 2. Throughput

Throughput is how much work a system completes in a given period of time, such as requests handled per second. A system can be fast for one user but still struggle to handle many users at once.

**Example:** A ticket booking site that successfully completes 2,000 bookings every minute during a sale is showing high throughput.

## 3. p99 Tail Latency

Percentiles like p99 describe the slower end of request times. A p99 latency of 800 ms means 99% of requests finished within 800 ms, and the slowest 1% took even longer — those slowest requests are the "tail."

**Example:** If 99 out of 100 food orders arrive within 30 minutes but one takes 50 minutes, p99 is what helps you notice that one unlucky order instead of hiding it behind a good average.

## 4. Rate Limiting

Rate limiting puts a cap on how many requests a user or service may make in a time window. Requests beyond the cap are rejected or delayed, which protects the system from overload and misuse.

**Example:** A water tap with a flow regulator lets only a certain amount of water through per minute, no matter how far you open it.

## 5. Consistent Hashing

Consistent hashing places data and servers on the same circular range using a hash function. When a server joins or leaves, only a small portion of the keys need to move to a new server instead of almost everything being reshuffled.

**Example:** Library books are arranged on a circular shelf by call number, so adding one new shelf only affects the books next to it, not the whole library.

## 6. Caching

Caching means keeping a copy of frequently used data somewhere closer or faster to reach, so the system does not have to fetch it from the original source every time.

**Example:** A cafe keeps sugar and cups on the counter during the morning rush instead of running to the storeroom for every single order.

## 7. TTL (Time to Live)

TTL is how long a cached item is allowed to stay valid. Once the TTL expires, the cached copy is treated as stale and fresh data is fetched again.

**Example:** A milk carton has an expiry date printed on it — after that date, you throw it away and buy a fresh one instead of drinking it.

## 8. Sharding

Sharding splits one large dataset into smaller pieces called shards, and each shard is stored on a different server or database. A key decides which shard a piece of data belongs to, so no single machine holds or serves everything.

**Example:** A phone company keeps customer records in separate regional offices by city, so each office only looks after its own customers' files.

## 9. Replication

Replication means storing copies of the same data on multiple machines. If one copy becomes unavailable, another copy can still serve requests, and having copies in different places can also make reads faster.

**Example:** A bank keeps photocopies of an important document in two different branches, so work can continue even if one branch is closed for the day.

## 10. Quorum

A quorum is the minimum number of copies that must agree before an operation is considered successful. For example, in a system with 5 replicas, a write might need confirmation from 3 of them before it is accepted.

**Example:** Five friends each hold a copy of the class notice, and the notice is only changed once at least three of them confirm the new version.

## 11. CAP Theorem

The CAP theorem says that when a distributed system is cut off by a network partition (nodes cannot talk to each other), it cannot fully provide both consistency (everyone sees the same latest data) and availability (every request gets a response). During a partition, the system has to lean towards one of the two.

**Example:** Two offices lose their phone connection to each other. One office keeps accepting bookings (available), but its records may temporarily differ from the other office — consistency has to wait until the connection returns.

## 12. Circuit Breaker

A circuit breaker watches a service that keeps failing. After repeated failures it "opens" and stops sending requests to that service for a while, giving it time to recover, and then cautiously tries again.

**Example:** The fuse in a house switchboard trips when there is a short circuit, cutting the power to that line so the fault can be fixed instead of causing more damage.

## 13. Backpressure

Backpressure is a signal from a slow receiver to a fast sender saying "send less, I cannot keep up." The sender then slows down or pauses, which prevents queues from growing without bound and the receiver from crashing.

**Example:** A waiter carrying too many plates asks the kitchen to slow down on new orders until the tables ahead of him are served.

## 14. Idempotency

An operation is idempotent if doing it more than once has the same effect as doing it once. This makes retries safe, because repeating the operation does not change the result again.

**Example:** You press the "pay" button on a payment app twice by mistake, but because both taps carry the same payment request, you are charged only once.

## 15. DLQ (Dead Letter Queue)

A dead letter queue is a holding area for messages that repeatedly fail processing. Instead of blocking the main queue, failed messages are set aside here so they can be inspected, fixed, or retried later.

**Example:** Postal letters that cannot be delivered are kept at the post office's undelivered section, where staff can check the address and try again later.
