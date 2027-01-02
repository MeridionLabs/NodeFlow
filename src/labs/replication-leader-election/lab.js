export const LIMITS = {
  followers: { min: 2, max: 5 },
  lagSteps: { min: 1, max: 5 },
  electionTimeoutSteps: { min: 1, max: 10 }
};

export const MODES = ["async", "sync"];

function checkInteger(name, value) {
  const { min, max } = LIMITS[name];
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}`);
  }
}

function checkMode(mode) {
  if (!MODES.includes(mode)) {
    throw new RangeError(`mode must be one of: ${MODES.join(", ")}`);
  }
}

/**
 * Deterministic model of one leader with 2 to 5 followers.
 *
 * Time moves only through `step()`. A write reaches each follower `lagSteps` steps later.
 *
 * - `async`: the client gets its acknowledgement as soon as the leader has the write.
 * - `sync`: the client waits until every running follower has the write, and the copies
 *   form a majority of the cluster.
 *
 * When the leader stops, the rest wait `electionTimeoutSteps` steps. If a majority of the
 * cluster is running, the node with the most complete log becomes leader in a new term.
 *
 * @param {object} [params]
 * @param {number} [params.followers]
 * @param {"async"|"sync"} [params.mode]
 * @param {number} [params.lagSteps]
 * @param {number} [params.electionTimeoutSteps]
 */
export function createLabModel({
  followers = 3,
  mode = "async",
  lagSteps = 2,
  electionTimeoutSteps = 3
} = {}) {
  checkInteger("followers", followers);
  checkInteger("lagSteps", lagSteps);
  checkInteger("electionTimeoutSteps", electionTimeoutSteps);
  checkMode(mode);

  const nodes = Array.from({ length: followers + 1 }, (_, index) => ({
    id: `node-${index + 1}`,
    up: true,
    log: [],
    inbox: []
  }));
  const majority = Math.floor(nodes.length / 2) + 1;
  const writes = [];
  const events = [];
  let tick = 0;
  let term = 1;
  let leader = nodes[0];
  let electionDueAt = null;
  // Newest write a client may rely on. Used to tell whether a read is stale.
  let latestVisible = null;

  function record(message) {
    events.push({ tick, term, message });
  }

  function getNode(id) {
    const node = nodes.find((candidate) => candidate.id === id);
    if (!node) {
      throw new RangeError(`Unknown node "${id}"`);
    }
    return node;
  }

  const lastEntry = (node) => node.log.at(-1) ?? null;
  const runningFollowers = () => nodes.filter((node) => node.up && node !== leader);

  function send(node, message) {
    // Messages keep their order even if the lag was lowered in the meantime.
    const previous = node.inbox.at(-1)?.arrivesAt ?? 0;
    node.inbox.push({ ...message, arrivesAt: Math.max(previous, tick + lagSteps) });
  }

  function sendFullLog(node) {
    node.inbox = [];
    send(node, { log: [...leader.log] });
  }

  function acknowledgeWrites() {
    if (!leader) {
      return;
    }
    for (const entry of writes) {
      if (entry.status !== "pending") {
        continue;
      }
      const copies = nodes.filter((node) => node.up && node.log.includes(entry)).length;
      const everyFollower = runningFollowers().every((node) => node.log.includes(entry));
      if (everyFollower && copies >= majority) {
        entry.status = "acknowledged";
        latestVisible = entry;
        record(`Write ${entry.version} acknowledged after ${copies} copies.`);
      }
    }
  }

  function deliver() {
    for (const node of nodes) {
      while (node.up && node.inbox.length > 0 && node.inbox[0].arrivesAt <= tick) {
        const message = node.inbox.shift();
        if (message.log) {
          node.log = [...message.log];
        } else {
          node.log.push(message.entry);
        }
      }
    }
  }

  /** Raft-style comparison: a newer last term wins, then the longer log, then the lower id. */
  function mostCompleteLog(candidates) {
    return candidates.reduce((best, node) => {
      const termGap = (lastEntry(node)?.term ?? 0) - (lastEntry(best)?.term ?? 0);
      return termGap > 0 || (termGap === 0 && node.log.length > best.log.length) ? node : best;
    });
  }

  function elect() {
    const voters = nodes.filter((node) => node.up);
    if (voters.length < majority) {
      return;
    }
    term += 1;
    leader = mostCompleteLog(voters);
    electionDueAt = null;
    leader.inbox = [];
    record(`${leader.id} won the election with ${voters.length} of ${nodes.length} votes.`);

    for (const entry of writes) {
      if (!leader.log.includes(entry)) {
        if (entry.status === "acknowledged" || entry.status === "unconfirmed") {
          record(
            entry.status === "acknowledged"
              ? `Write ${entry.version} was acknowledged but is lost.`
              : `Write ${entry.version} is gone. Its client never got an answer.`
          );
          entry.status = entry.status === "acknowledged" ? "lost" : "dropped";
        }
      }
    }
    latestVisible = lastEntry(leader);
    for (const node of runningFollowers()) {
      sendFullLog(node);
    }
  }

  return {
    /** Accept a client write on the leader. Returns null while there is no leader. */
    write() {
      if (!leader) {
        record("Write refused: there is no leader.");
        return null;
      }
      const entry = {
        version: writes.length + 1,
        term,
        status: mode === "async" ? "acknowledged" : "pending"
      };
      writes.push(entry);
      leader.log.push(entry);
      for (const node of runningFollowers()) {
        send(node, { entry });
      }
      if (mode === "async") {
        latestVisible = entry;
      }
      record(
        mode === "async"
          ? `Write ${entry.version} acknowledged by ${leader.id} alone.`
          : `Write ${entry.version} waits for the followers.`
      );
      return { ...entry };
    },

    /**
     * Read the newest value from one node. With `readAfterWrite`, a node that has not caught
     * up passes the read on to the leader.
     *
     * @param {string} id
     * @param {{ readAfterWrite?: boolean }} [options]
     */
    read(id, { readAfterWrite = false } = {}) {
      const requested = getNode(id);
      const unavailable = { ok: false, servedBy: null, version: null, stale: false };
      if (!requested.up) {
        return { ...unavailable, reason: "node_down" };
      }

      const isStale = (node) => {
        const last = lastEntry(node);
        const missesLatest = latestVisible !== null && !node.log.includes(latestVisible);
        // A restarted old leader can still hold a write that the new leader never had.
        const divergedFromLeader = leader !== null && last !== null && !leader.log.includes(last);
        return missesLatest || divergedFromLeader;
      };

      let node = requested;
      if (readAfterWrite && isStale(node)) {
        if (!leader) {
          return { ...unavailable, reason: "no_leader" };
        }
        node = leader;
      }
      return {
        ok: true,
        servedBy: node.id,
        version: lastEntry(node)?.version ?? null,
        stale: isStale(node)
      };
    },

    /** Stop a node. Its log stays on disk, but messages on their way to it are lost. */
    stopNode(id) {
      const node = getNode(id);
      if (!node.up) {
        return false;
      }
      node.up = false;
      node.inbox = [];
      record(`${node.id} stopped.`);

      if (node === leader) {
        leader = null;
        electionDueAt = tick + electionTimeoutSteps;
        for (const follower of nodes) {
          follower.inbox = [];
        }
        for (const entry of writes) {
          if (entry.status === "pending") {
            entry.status = "unconfirmed";
          }
        }
      }
      acknowledgeWrites();
      return true;
    },

    /** Start a stopped node as a follower. It copies the log of the current leader. */
    startNode(id) {
      const node = getNode(id);
      if (node.up) {
        return false;
      }
      node.up = true;
      record(`${node.id} started as a follower.`);
      if (leader) {
        sendFullLog(node);
      }
      return true;
    },

    setMode(nextMode) {
      checkMode(nextMode);
      mode = nextMode;
    },

    setLagSteps(steps) {
      checkInteger("lagSteps", steps);
      lagSteps = steps;
    },

    step() {
      tick += 1;
      deliver();
      acknowledgeWrites();
      if (!leader && tick >= electionDueAt) {
        elect();
      }
    },

    getState() {
      return {
        tick,
        term,
        mode,
        lagSteps,
        majority,
        leaderId: leader?.id ?? null,
        electionInSteps: leader ? null : Math.max(0, electionDueAt - tick),
        nodes: nodes.map((node) => ({
          id: node.id,
          up: node.up,
          role: !node.up ? "stopped" : node === leader ? "leader" : "follower",
          versions: node.log.map((entry) => entry.version),
          inFlight: node.inbox.length,
          behind: leader ? leader.log.filter((entry) => !node.log.includes(entry)).length : null
        })),
        writes: writes.map((entry) => ({ ...entry })),
        events: events.map((event) => ({ ...event }))
      };
    }
  };
}
