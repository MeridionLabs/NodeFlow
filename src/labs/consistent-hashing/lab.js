// A stable 32-bit hash with a final mixing step for nearby input strings.
export function hashKey(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export const RING_SIZE = 2 ** 32;

function validateVnodes(count) {
  if (!Number.isInteger(count) || count < 1 || count > 200) {
    throw new RangeError("Virtual nodes must be an integer from 1 to 200");
  }
}

export function createLabModel({ nodes = ["Cache A", "Cache B", "Cache C"], vnodes = 50 } = {}) {
  validateVnodes(vnodes);
  const members = new Set();
  let ring = [];

  function rebuild() {
    ring = [...members].flatMap((node) =>
      Array.from({ length: vnodes }, (_, index) => ({
        node,
        index,
        position: hashKey(JSON.stringify([node, index]))
      }))
    );
    ring.sort(
      (a, b) =>
        a.position - b.position || (a.node < b.node ? -1 : a.node > b.node ? 1 : a.index - b.index)
    );
  }

  function addNode(node) {
    if (typeof node !== "string" || !node.trim()) {
      throw new TypeError("Node name must be a nonempty string");
    }
    if (members.has(node)) return false;
    members.add(node);
    rebuild();
    return true;
  }

  function removeNode(node) {
    if (!members.delete(node)) return false;
    rebuild();
    return true;
  }

  function setVnodes(count) {
    validateVnodes(count);
    vnodes = count;
    rebuild();
  }

  function getOwner(key) {
    if (!ring.length) return null;
    const position = hashKey(key);
    let low = 0;
    let high = ring.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (ring[mid].position < position) low = mid + 1;
      else high = mid;
    }
    return ring[low % ring.length].node;
  }

  function getKeyDistribution(keys) {
    return keys.map((key) => ({ key, position: hashKey(key), node: getOwner(key) }));
  }

  for (const node of nodes) addNode(node);
  return {
    addNode,
    removeNode,
    setVnodes,
    getOwner,
    getKeyDistribution,
    getNodes: () => [...members],
    getVnodes: () => vnodes,
    getRing: () => ring.map((point) => ({ ...point }))
  };
}

// Compare ownership for the same keys before and after a topology change.
export function movedPercentage(before, after) {
  if (!before.length) return 0;
  const owners = new Map(before.map(({ key, node }) => [key, node]));
  return (
    (100 * after.filter(({ key, node }) => owners.has(key) && owners.get(key) !== node).length) /
    before.length
  );
}
