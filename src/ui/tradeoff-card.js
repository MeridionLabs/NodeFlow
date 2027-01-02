const LISTS = [
  ["pros", "Pros"],
  ["cons", "Cons"],
  ["whenToUse", "When to use"]
];

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function items(value) {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function compact(value) {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Use the name from an "A vs B" title when it matches the key, e.g. "nosql" is "NoSQL". */
function optionLabel(key, title) {
  const named = title.split(/\s+vs\.?\s+/i).find((part) => compact(part) === compact(key));
  if (named) return named;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_\s]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Return a normalized http(s) URL, or null for anything else. */
function safeUrl(value) {
  try {
    const url = new URL(text(value));
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Build a comparison card from a parsed `data/tradeoffs/*.json` file.
 * Missing or malformed fields are left out. All strings are set as text, never as HTML.
 *
 * @param {object} data
 * @param {object} [options]
 * @param {Document} [options.document]
 * @param {number} [options.headingLevel] Level of the card title, from 1 to 4. Default 2.
 * @returns {HTMLElement}
 */
export function createTradeoffCard(data, options = {}) {
  const { document: doc = globalThis.document, headingLevel = 2 } = options;
  const level = Math.min(4, Math.max(1, Math.trunc(headingLevel) || 2));

  function element(name, className, content) {
    const node = doc.createElement(name);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  }

  function list(className, children) {
    const node = element("ul", className);
    for (const child of children) {
      const item = element("li");
      item.append(child);
      node.append(item);
    }
    return node;
  }

  const title = text(data?.title) || "Trade-off comparison";
  const card = element("article", "tradeoff-card");
  card.setAttribute("aria-label", title);
  card.append(element(`h${level}`, "tradeoff-card-title", title));

  const summary = text(data?.summary);
  if (summary) card.append(element("p", "tradeoff-card-summary", summary));

  const entries =
    data?.options && typeof data.options === "object" ? Object.entries(data.options) : [];
  if (entries.length) {
    const grid = element("div", "tradeoff-card-options");
    for (const [key, option] of entries) {
      const column = element("section", "tradeoff-option");
      const label = optionLabel(key, title);
      column.setAttribute("aria-label", label);
      column.append(element(`h${level + 1}`, "tradeoff-option-title", label));
      for (const [field, heading] of LISTS) {
        const values = items(option?.[field]);
        if (!values.length) continue;
        column.append(
          element(`h${level + 2}`, "tradeoff-option-heading", heading),
          list(`tradeoff-option-list tradeoff-option-${field}`, values)
        );
      }
      grid.append(column);
    }
    card.append(grid);
  }

  const sources = [];
  for (const source of Array.isArray(data?.sources) ? data.sources : []) {
    const href = safeUrl(source?.url);
    const name = text(source?.title) || href;
    if (!name) continue;
    if (!href) {
      sources.push(name);
      continue;
    }
    const link = element("a", "", name);
    link.setAttribute("href", href);
    link.setAttribute("rel", "noopener noreferrer");
    sources.push(link);
  }
  if (sources.length) {
    const footer = element("footer", "tradeoff-card-sources");
    footer.append(
      element(`h${level + 1}`, "tradeoff-option-heading", "Sources"),
      list("tradeoff-option-list", sources)
    );
    card.append(footer);
  }

  return card;
}
