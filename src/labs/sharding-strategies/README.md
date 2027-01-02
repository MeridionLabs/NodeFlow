# Sharding Strategies

A shard owns a portion of a data set. Range sharding sends nearby keys to
nearby ranges, which can help range queries but can concentrate traffic.
Hash sharding first maps keys to a mixed position and then assigns that
position to a shard. This usually spreads distinct keys more evenly.

The lab routes 1,000 requests over keys from 0 to 999. Uniform traffic
requests each key once. The skewed preset adds 700 requests for key 42
to 300 evenly spaced requests. A shard is flagged when its load exceeds
twice the average load, calculated as total requests divided by shard count.

Split a shard at the midpoint of its assigned interval to see how load
changes. A single popular key still belongs to one shard after a split.
Handling that bottleneck can require caching or distributing reads.

The hash and workload are deterministic teaching examples. The model
does not simulate migration cost, replication, or query latency.
