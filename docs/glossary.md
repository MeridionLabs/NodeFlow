# System Design Glossary

Short definitions and examples for common system design terms.

## Latency

Latency is the time between sending a request and receiving its response.

_Example:_ A search takes 180 milliseconds from the moment you press Enter until results appear.

## Throughput

Throughput is how much work a system completes in a given amount of time, often measured in requests per second.

_Example:_ A payment service that completes 800 checkouts each second has a throughput of 800 requests per second for that workload.

## p99 tail latency

p99 latency is the response-time value at or below which 99% of requests finish; the slowest 1% take at least that long.

_Example:_ If a page's p99 latency is 900 milliseconds, 99 out of 100 page requests finish in 900 milliseconds or less.

## Rate limiting

Rate limiting caps how many requests a client can make during a time window, helping a service stay usable during bursts or abuse.

_Example:_ An API allows each account 60 requests per minute and rejects excess calls until the next window.

## Consistent hashing

Consistent hashing maps keys and servers onto the same circular range so that adding or removing a server moves only some keys.

_Example:_ When a cache server is added, only the keys in its slice of the hash ring need to be reassigned.

## Caching

Caching keeps copies of frequently needed data in a faster place so future reads can avoid slower storage or computation.

_Example:_ A news site stores its popular home page response in memory instead of rebuilding it for every visitor.

## TTL (time to live)

TTL is a time limit after which stored data is treated as expired and should be refreshed or removed.

_Example:_ A password-reset link expires after 15 minutes so an old link can no longer be used.

## Sharding

Sharding splits a dataset into separate partitions and assigns each partition to a different machine or database.

_Example:_ An online store places customer records on different database servers according to customer ID ranges.

## Replication

Replication keeps copies of the same data on multiple machines, often to improve availability or serve reads closer to users.

_Example:_ A database copies new account records to a standby server so it can take over if the primary fails.

## Quorum

A quorum is the minimum number of replicas that must agree or respond before a distributed operation is accepted.

_Example:_ With five copies of a record, a system may require three replicas to confirm a write before reporting success.

## CAP theorem

CAP describes a trade-off during a network partition: a distributed system cannot guarantee both that every request gets a response and that every response reflects one consistent view of the data.

_Example:_ If two data centers lose contact, a banking service may reject some writes until they reconnect rather than risk accepting conflicting balances.

## Circuit breaker

A circuit breaker stops sending requests to a dependency that is failing, then allows limited checks later to see whether it has recovered.

_Example:_ A checkout service pauses calls to a down shipping API and retries a small number after a short wait.

## Backpressure

Backpressure slows or limits incoming work when a downstream part of a system cannot keep up, preventing an ever-growing backlog.

_Example:_ A video upload service asks clients to wait when its processing queue is full.

## Idempotency

An operation is idempotent when repeating the same request has the same effect as doing it once.

_Example:_ Retrying a payment request with the same idempotency key creates one charge instead of charging the card twice.

## DLQ (dead-letter queue)

A dead-letter queue stores messages that could not be processed successfully after the normal retry attempts, so they can be inspected or handled later.

_Example:_ An invoice message that repeatedly fails validation is moved to a separate queue for an operator to review.
