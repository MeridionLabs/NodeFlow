# Consistent Hashing Ring

Add and remove caches to observe how keys move around a circular hash space. Each
key belongs to the first virtual node clockwise from its hash position, wrapping
to the start when needed. Virtual nodes give each physical cache several
positions, which generally spreads ownership more evenly.

The moved percentage is the number of sampled keys whose physical owner changed
divided by the number of sampled keys, multiplied by 100. Adding a cache moves
only keys that the new cache takes over. Changing the virtual-node count can
also move keys between existing caches.

The model uses a deterministic 32-bit hash for demonstration and 2,000 fixed
keys. The diagram shows 24 of those keys inside the ring. This is an educational
simulation and does not model replication or real cache traffic.

Try increasing the virtual-node count, then add a cache and compare the moved
percentage across configurations.
