# Database Replication & Leader Election

One node is the leader and takes all writes. It sends each write to the followers, which keep a copy and can answer reads. This lab shows what the delay between them means for a client, and what happens to recent writes when the leader stops.

## Two ways to acknowledge a write

- **Asynchronous:** the leader answers the client at once and copies the write later. Writes are fast, but the leader may hold the only copy for a while.
- **Synchronous:** the leader answers only after every running follower has the write and a majority of the cluster holds it. The client waits for the network, but an acknowledged write survives the loss of the leader.

With a network lag of `L` steps, a synchronous write is acknowledged `L` steps after it was sent. An asynchronous write is acknowledged after 0 steps and is at risk for `L` steps.

## Stale reads

A follower answers from its own copy. Until the newest write arrives, the answer is stale. With **read-after-write** on, a node that is behind passes the read to the leader, so clients see their own writes at the cost of more load on the leader.

## Electing a new leader

When the leader stops, the followers wait for a timeout and then vote. A new leader needs votes from a majority of all nodes, including stopped ones:

`majority = floor(nodes / 2) + 1`

The node with the most complete log wins and a new **term** starts. Terms number the leaders in order, so an old leader that comes back can tell that it has been replaced. It then drops the writes the new leader does not have.

## Things to try

1. In asynchronous mode, press **Write** and stop `node-1` before pressing **Step**. Step until a new leader is elected. The write was acknowledged, but it is lost.
2. Do the same in synchronous mode. The client never got an acknowledgement, so nothing it relied on is lost.
3. Write, then read from a follower with and without read-after-write.
4. Stop so many nodes that no majority is left. No leader can be elected until you start one again.

## What the model leaves out

- Nodes stop and start, but the network never splits, so there are never two leaders at once.
- Messages on their way are lost when the leader stops.
- All followers have the same lag, and only one value is stored.

## Credits

The voting rule, terms and log comparison follow the ideas in Diego Ongaro and John Ousterhout's Raft paper, [In Search of an Understandable Consensus Algorithm](https://raft.github.io/raft.pdf). The two replication modes are described in the PostgreSQL manual under [Log-Shipping Standby Servers](https://www.postgresql.org/docs/current/warm-standby.html). The model and the text were written for NodeFlow.
