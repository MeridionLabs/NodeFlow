/**
 * Pure, zero-dependency Mermaid flowchart exporter for NodeFlow topologies.
 */

const VALID_DIRECTIONS = new Set(["LR", "TD"]);

const MERMAID_RESERVED_IDS = new Set([
  "class",
  "classdef",
  "click",
  "direction",
  "end",
  "flowchart",
  "graph",
  "linkstyle",
  "style",
  "subgraph"
]);

function compareStrings(a, b) {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function getNodeRawId(node) {
  return String(node?.id ?? "");
}

function getNodeLabel(node) {
  const raw = node?.label ?? node?.name ?? node?.id ?? "";
  return String(raw);
}

function sanitizeBaseId(rawId) {
  let cleaned = rawId
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!cleaned || /^[0-9]/.test(cleaned) || MERMAID_RESERVED_IDS.has(cleaned.toLowerCase())) {
    cleaned = cleaned ? `n_${cleaned}` : "n_node";
  }
  return cleaned;
}

function buildSanitizedIdMap(sortedNodes) {
  const used = new Set();
  const idMap = new Map();
  for (const node of sortedNodes) {
    const rawId = getNodeRawId(node);
    const base = sanitizeBaseId(rawId);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    idMap.set(rawId, candidate);
  }
  return idMap;
}

function escapeMermaidLabel(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/#/g, "&#35;")
    .replace(/\|/g, "&#124;")
    .replace(/\r\n|\r|\n/g, "<br/>");
}

function normalizeDirection(direction = "LR") {
  const normalized = String(direction).toUpperCase();
  if (!VALID_DIRECTIONS.has(normalized)) {
    throw new Error(`Unsupported Mermaid direction "${direction}". Expected "LR" or "TD".`);
  }
  return normalized;
}

/**
 * Convert a NodeFlow topology into a deterministic Mermaid flowchart definition.
 *
 * @param {object} [topology]
 * @param {Array<{id: string, label?: string, name?: string, type?: string, componentId?: string}>} [topology.nodes]
 * @param {Array<{id?: string, from: string, to: string, label?: string}>} [topology.edges]
 * @param {object} [options]
 * @param {"LR" | "TD"} [options.direction="LR"]
 * @returns {string}
 */
export function topologyToMermaid(topology = {}, options = {}) {
  const direction = normalizeDirection(options.direction);
  const rawNodes = Array.isArray(topology?.nodes) ? topology.nodes : [];
  const rawEdges = Array.isArray(topology?.edges) ? topology.edges : [];

  const validNodes = rawNodes.filter((node) => node && getNodeRawId(node).length > 0);
  const sortedNodes = validNodes.slice().sort((a, b) => {
    const byId = compareStrings(getNodeRawId(a), getNodeRawId(b));
    if (byId !== 0) {
      return byId;
    }
    return compareStrings(getNodeLabel(a), getNodeLabel(b));
  });

  // Deduplicate identical raw IDs deterministically (first sorted entry wins).
  const uniqueNodes = [];
  const seenRawIds = new Set();
  for (const node of sortedNodes) {
    const rawId = getNodeRawId(node);
    if (seenRawIds.has(rawId)) {
      continue;
    }
    seenRawIds.add(rawId);
    uniqueNodes.push(node);
  }

  const idMap = buildSanitizedIdMap(uniqueNodes);
  const lines = [`flowchart ${direction}`];

  for (const node of uniqueNodes) {
    const safeId = idMap.get(getNodeRawId(node));
    const safeLabel = escapeMermaidLabel(getNodeLabel(node));
    lines.push(`  ${safeId}["${safeLabel}"]`);
  }

  const validEdges = rawEdges
    .filter((edge) => {
      if (!edge) {
        return false;
      }
      const from = String(edge.from ?? "");
      const to = String(edge.to ?? "");
      return idMap.has(from) && idMap.has(to);
    })
    .map((edge) => ({
      from: idMap.get(String(edge.from)),
      to: idMap.get(String(edge.to)),
      label: edge.label !== undefined && edge.label !== null ? String(edge.label) : "",
      id: edge.id !== undefined && edge.id !== null ? String(edge.id) : ""
    }))
    .sort((a, b) => {
      return (
        compareStrings(a.from, b.from) ||
        compareStrings(a.to, b.to) ||
        compareStrings(a.label, b.label) ||
        compareStrings(a.id, b.id)
      );
    });

  for (const edge of validEdges) {
    if (edge.label.length > 0) {
      lines.push(`  ${edge.from} -->|"${escapeMermaidLabel(edge.label)}"| ${edge.to}`);
    } else {
      lines.push(`  ${edge.from} --> ${edge.to}`);
    }
  }

  return `${lines.join("\n")}\n`;
}
