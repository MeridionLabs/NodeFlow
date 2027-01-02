# LRU Cache Eviction

An LRU cache keeps the keys used most recently when space runs out. The view
shows keys from least recently used (LRU) to most recently used (MRU).

A successful GET moves a key to the MRU end. A miss leaves the order unchanged.
PUT inserts or updates a key at the MRU end. When a new key arrives at a full
cache, the key at the LRU end is removed first.

The hit ratio is hits / (hits + misses). Only GET operations count toward this
ratio. Before the first GET, the view shows a dash.

Try putting A, B, and C into a cache of capacity three. Get A, then put D.
B should leave the cache because A was used more recently.

The model uses JavaScript's insertion-ordered Map. See the
[Map reference](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map)
for iteration behavior.
