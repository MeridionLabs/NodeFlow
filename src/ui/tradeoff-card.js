const LIST_KEYS = ["pros", "cons", "whenToUse"];
const LIST_HEADINGS = { pros: "Pros", cons: "Cons", whenToUse: "When to use" };

/** Return a safe http(s) URL string, or null for anything else (javascript:, data:, relative, malformed). */
export function safeHttpUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function asText(value) {
  return typeof value === "string" ? value : "";
}

/** Normalise `options` (object keyed by id, or array) into [{ key, option }] pairs. */
function entriesOf(options) {
  if (Array.isArray(options)) {
    return options.map((option, index) => ({ key: String(index), option }));
  }
  if (options && typeof options === "object") {
    return Object.entries(options).map(([key, option]) => ({ key, option }));
  }
  return [];
}

/**
 * Render a parsed trade-off JSON entry as an accessible comparison card.
 * Uses only DOM text nodes (no innerHTML), so untrusted strings are never parsed as markup.
 */
export function createTradeoffCard(data, { document: doc = globalThis.document } = {}) {
  const source = data && typeof data === "object" ? data : {};
  const title = asText(source.title) || asText(source.id) || "Trade-off";

  function el(tag, attrs = {}, text) {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const headingId = `tradeoff-${asText(source.id).replace(/[^A-Za-z0-9_-]/g, "") || "card"}-title`;
  const card = el("section", { class: "tradeoff-card", "aria-labelledby": headingId });
  card.append(el("h2", { id: headingId, class: "tradeoff-card__title" }, title));

  const summary = asText(source.summary);
  if (summary) card.append(el("p", { class: "tradeoff-card__summary" }, summary));

  const entries = entriesOf(source.options);
  if (entries.length) {
    const grid = el("div", { class: "tradeoff-card__options" });
    for (const { key, option } of entries) {
      const fields = option && typeof option === "object" ? option : {};
      const label = asText(fields.label) || asText(fields.title) || asText(fields.name) || key;
      const article = el("article", { class: "tradeoff-card__option" });
      article.append(el("h3", { class: "tradeoff-card__option-title" }, label));
      for (const listKey of LIST_KEYS) {
        const items = Array.isArray(fields[listKey])
          ? fields[listKey].filter((item) => typeof item === "string")
          : [];
        if (!items.length) continue;
        const section = el("section", {
          class: `tradeoff-card__list tradeoff-card__list--${listKey}`
        });
        section.append(el("h4", {}, LIST_HEADINGS[listKey]));
        const list = el("ul");
        for (const item of items) list.append(el("li", {}, item));
        section.append(list);
        article.append(section);
      }
      grid.append(article);
    }
    card.append(grid);
  }

  const sources = Array.isArray(source.sources) ? source.sources : [];
  const links = el("ul");
  let linkCount = 0;
  for (const entry of sources) {
    const href = safeHttpUrl(entry && entry.url);
    if (!href) continue;
    const item = el("li");
    item.append(
      el("a", { href, rel: "noopener noreferrer", target: "_blank" }, asText(entry.title) || href)
    );
    links.append(item);
    linkCount += 1;
  }
  if (linkCount) {
    const footer = el("footer", { class: "tradeoff-card__sources" });
    footer.append(el("h3", {}, "Sources"), links);
    card.append(footer);
  }

  return card;
}
