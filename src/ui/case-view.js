const CASE_ID = /^[a-z0-9-]+$/;

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function strings(value) {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

/** @param {unknown} id */
export function isValidCaseId(id) {
  // The explicit invalid-character check also rejects trailing line breaks.
  return typeof id === "string" && CASE_ID.test(id) && !/[^a-z0-9-]/.test(id);
}

function labelFor(key) {
  const label = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function sourceUrl(value) {
  const url = text(value);
  // Require an absolute HTTP(S) URL, not a route-relative or protocol-relative link.
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname && (parsed.protocol === "http:" || parsed.protocol === "https:")
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

/**
 * Load a case study into a host element. Checklist progress is local to this
 * mount, with no browser storage or additional dependencies.
 * Call unmount() when leaving the route, including during loading.
 *
 * @param {HTMLElement} container
 * @param {string} id
 * @param {{fetch?: typeof fetch, onLoad?: (data: object) => void}} [options]
 * @returns {{ready: Promise<void>, unmount: () => void}}
 */
export function openCase(container, id, options = {}) {
  const doc = container.ownerDocument;
  const fetchFn = options.fetch ?? ((...args) => fetch(...args));
  let active = true;
  const cleanups = [];

  function element(tag, value = "", className = "") {
    const node = doc.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function liveStatus(value) {
    const node = element("p", value);
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    return node;
  }

  // The announcement lives outside the busy region and remains mounted for
  // the whole view, so asynchronous changes can be announced by assistive technology.
  const announcement = liveStatus("");
  announcement.className = "case-view-announcement";
  const content = element("div", "", "case-view-content");
  container.replaceChildren(announcement, content);

  function backLink() {
    const link = element("a", "Back to the catalog");
    link.href = "#/";
    return link;
  }

  function fallback(title, message) {
    const panel = element("div", "", "case-view-fallback");
    panel.append(element("h2", title), element("p", message), backLink());
    content.replaceChildren(panel);
    announcement.textContent = title + ": " + message;
  }

  function section(title) {
    const node = element("section", "", "case-view-section");
    node.append(element("h3", title));
    return node;
  }

  function list(items, emptyMessage) {
    if (items.length === 0) return element("p", emptyMessage, "case-view-empty");
    const node = element("ul");
    for (const item of items) node.append(element("li", item));
    return node;
  }

  function formatValue(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 }).format(value);
    }
    return text(value) || (typeof value === "boolean" ? String(value) : "");
  }

  function jsonBlock(value) {
    const block = element("pre", "", "case-view-code");
    block.append(element("code", JSON.stringify(value, null, 2)));
    return block;
  }

  function scaleSection(targets) {
    const node = section("Scale targets");
    const entries = isRecord(targets)
      ? Object.entries(targets).filter(
          ([key, value]) =>
            key !== "notes" &&
            (isRecord(value) || Array.isArray(value) || formatValue(value) !== "")
        )
      : [];
    if (entries.length > 0) {
      const details = element("dl", "", "case-view-targets");
      for (const [key, value] of entries) {
        const item = element("div");
        const definition = element("dd");
        if (isRecord(value) || Array.isArray(value)) definition.append(jsonBlock(value));
        else definition.textContent = formatValue(value);
        item.append(element("dt", labelFor(key)), definition);
        details.append(item);
      }
      node.append(details);
    }
    const notes = text(targets?.notes);
    if (notes) node.append(element("p", notes));
    if (entries.length === 0 && !notes) node.append(element("p", "No scale targets provided."));
    return node;
  }

  function requirementsSection(requirements) {
    const node = section("Requirements");
    for (const [key, title] of [
      ["functional", "Functional"],
      ["nonFunctional", "Non-functional"],
      ["outOfScope", "Out of scope"]
    ]) {
      node.append(
        element("h4", title),
        list(strings(requirements?.[key]), "No requirements provided.")
      );
    }
    return node;
  }

  function apiSection(apiSketch) {
    const node = section("API sketch");
    const endpoints = Array.isArray(apiSketch) ? apiSketch.filter(isRecord) : [];
    let count = 0;
    for (const endpoint of endpoints) {
      const title = [text(endpoint.method), text(endpoint.path)].filter(Boolean).join(" ");
      if (!title) continue;
      const card = element("div", "", "case-view-card");
      card.append(element("h4", title));
      for (const [key, label] of [
        ["request", "Request"],
        ["response", "Response"]
      ]) {
        if (endpoint[key] !== undefined) {
          card.append(element("p", label, "case-view-label"), jsonBlock(endpoint[key]));
        }
      }
      if (text(endpoint.notes)) card.append(element("p", text(endpoint.notes)));
      node.append(card);
      count++;
    }
    if (count === 0) node.append(element("p", "No API endpoints provided."));
    return node;
  }

  function modelSection(dataModel) {
    const node = section("Data model");
    const models = isRecord(dataModel) ? Object.entries(dataModel) : [];
    let count = 0;
    for (const [name, model] of models) {
      if (!isRecord(model)) continue;
      const card = element("div", "", "case-view-card");
      card.append(element("h4", name));
      const primaryKey = Array.isArray(model.primaryKey)
        ? strings(model.primaryKey).join(", ")
        : text(model.primaryKey);
      if (primaryKey) card.append(element("p", "Primary key: " + primaryKey));
      const fields = Array.isArray(model.fields) ? model.fields.filter(isRecord) : [];
      const details = element("dl", "", "case-view-fields");
      for (const field of fields) {
        const fieldName = text(field.name);
        if (!fieldName) continue;
        const title = [fieldName, text(field.type)].filter(Boolean).join(" · ");
        details.append(element("dt", title), element("dd", text(field.notes) || "No description."));
      }
      card.append(details);
      if (text(model.notes)) card.append(element("p", text(model.notes)));
      node.append(card);
      count++;
    }
    if (count === 0) node.append(element("p", "No data model provided."));
    return node;
  }

  function checklistSection(checklist) {
    const node = section("Design checklist");
    const items = strings(checklist);
    if (items.length === 0) {
      node.append(element("p", "No checklist items provided."));
      return node;
    }

    const progress = liveStatus("");
    progress.className = "case-view-progress";
    const group = element("fieldset", "", "case-view-checklist");
    group.append(element("legend", "Track your design progress"));
    const inputs = [];
    function update() {
      if (!active) return;
      const completed = inputs.filter((input) => input.checked).length;
      progress.textContent = `${completed} of ${inputs.length} completed`;
    }
    for (const item of items) {
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.checked = false;
      const label = element("label", "", "case-view-checklist-item");
      label.append(checkbox, element("span", item));
      group.append(label);
      inputs.push(checkbox);
      checkbox.addEventListener("change", update);
      cleanups.push(() => checkbox.removeEventListener("change", update));
    }
    update();
    node.append(progress, group);
    return node;
  }

  function sourcesSection(sources) {
    const node = section("Sources");
    const items = Array.isArray(sources) ? sources.filter(isRecord) : [];
    const links = element("ul");
    let count = 0;
    for (const item of items) {
      const title = text(item.title);
      if (!title) continue;
      const li = element("li");
      const url = sourceUrl(item.url);
      if (url) {
        const link = element("a", title);
        link.href = url;
        li.append(link);
      } else {
        li.textContent = title + " (link unavailable)";
      }
      links.append(li);
      count++;
    }
    node.append(count > 0 ? links : element("p", "No sources provided."));
    return node;
  }

  function render(data) {
    const article = element("article", "", "case-view-article");
    const header = element("header", "", "case-view-header");
    header.append(element("h2", text(data.title)));
    const metadata = element("div", "", "case-view-meta");
    if (text(data.domain)) metadata.append(element("span", text(data.domain)));
    if (text(data.difficulty)) {
      const badge = element(
        "span",
        text(data.difficulty),
        "catalog-badge catalog-badge-difficulty"
      );
      badge.setAttribute(
        "data-difficulty",
        text(data.difficulty)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
      );
      metadata.append(badge);
    }
    header.append(metadata, backLink());
    article.append(
      header,
      scaleSection(data.scaleTargets),
      requirementsSection(data.requirements),
      apiSection(data.apiSketch),
      modelSection(data.dataModel),
      checklistSection(data.checklist),
      sourcesSection(data.sources)
    );
    content.replaceChildren(article);
    announcement.textContent = "Case study loaded: " + text(data.title);
  }

  async function load() {
    if (!isValidCaseId(id)) {
      fallback("Invalid case link", "Check the case study URL or return to the catalog.");
      return;
    }
    content.setAttribute("aria-busy", "true");
    content.replaceChildren(element("p", "Loading case study..."));
    announcement.textContent = "Loading case study...";

    let data;
    try {
      const response = await fetchFn(new URL(`../../cases/${id}.json`, import.meta.url));
      if (!active) return;
      if (response.status === 404 || response.status === 410) {
        fallback(
          "Case study not found",
          "This case study is not available. Check the link or return to the catalog."
        );
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
      if (!active) return;
      if (!isRecord(data) || !text(data.title) || data.id !== id) {
        throw new Error("Invalid case study data");
      }
      render(data);
    } catch {
      if (active) {
        fallback("Could not load this case", "Please try again later or return to the catalog.");
      }
      return;
    }
    if (active) options.onLoad?.(data);
  }

  const ready = load().finally(() => {
    // An old request must not clear the busy state of a newer mount.
    if (active) content.setAttribute("aria-busy", "false");
  });

  return {
    ready,
    unmount() {
      if (!active) return;
      active = false;
      for (const cleanup of cleanups) cleanup();
      cleanups.length = 0;
      content.setAttribute("aria-busy", "false");
      container.replaceChildren();
    }
  };
}
