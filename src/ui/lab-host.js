const LAB_ID = /^[a-z0-9-]+$/;

/** @param {unknown} id */
export function isValidLabId(id) {
  return typeof id === "string" && LAB_ID.test(id);
}

function loadLabView(id) {
  if (!isValidLabId(id)) {
    throw new Error("Invalid lab id");
  }
  return import(`../labs/${id}/view.js`);
}

async function readJson(fetchFn, url) {
  const response = await fetchFn(url);
  if (response.status === 404 || response.status === 410) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isComingSoon(entry) {
  const status = text(entry?.status).toLowerCase();
  return status === "coming soon" || status === "coming-soon";
}

function getMount(view) {
  if (typeof view?.mount === "function") {
    return view.mount;
  }
  if (typeof view?.default === "function") {
    return view.default;
  }
  // Support lab-specific names such as mountLoadBalancerView.
  const named = Object.keys(view ?? {}).filter(
    (key) => /^mount[A-Z]\w*View$/.test(key) && typeof view[key] === "function"
  );
  return named.length === 1 ? view[named[0]] : null;
}

function logError(error) {
  console.error(error);
}

function disposeView(view, content, context, mounted, result) {
  try {
    let cleaned;
    if (typeof result === "function") {
      cleaned = result();
    } else if (typeof view?.unmount === "function" && mounted) {
      cleaned = view.unmount(content, context);
    }
    if (cleaned && typeof cleaned.catch === "function") {
      cleaned.catch(logError);
    }
  } catch (error) {
    logError(error);
  }
  content.replaceChildren();
}

/**
 * Load and mount one Concept Lab. Call unmount() when leaving the route,
 * including while the lab is still loading.
 *
 * @param {HTMLElement} container
 * @param {string} id
 * @param {object} [options]
 * @param {typeof fetch} [options.fetch]
 * @param {(id: string) => Promise<any>} [options.loadView]
 * @param {(meta: object) => void} [options.onLoad]
 * @returns {{ ready: Promise<void>, unmount: () => void }}
 */
export function openLab(container, id, options = {}) {
  const doc = container.ownerDocument;
  const fetchFn = options.fetch ?? ((...args) => fetch(...args));
  const loadView = options.loadView ?? loadLabView;
  const content = doc.createElement("div");
  let active = true;
  let cleanup = null;

  function element(tag, value = "", className = "") {
    const node = doc.createElement(tag);
    node.textContent = value;
    if (className) {
      node.className = className;
    }
    return node;
  }

  function fallback(title, message) {
    const panel = element("div", "", "lab-host-fallback");
    panel.setAttribute("role", "status");
    const back = element("p");
    const link = element("a", "Back to the catalog");
    link.href = "#/";
    back.append(link);
    panel.append(element("h2", title), element("p", message), back);
    content.replaceChildren();
    container.replaceChildren(panel);
  }

  async function load() {
    if (!isValidLabId(id)) {
      fallback("Invalid lab link", "This lab link is not valid. Choose a lab from the catalog.");
      return;
    }

    const loading = element("p", "Loading lab...");
    loading.setAttribute("role", "status");
    container.replaceChildren(loading);
    container.setAttribute("aria-busy", "true");

    let meta;
    let entry;
    try {
      const [catalogResult, metaResult] = await Promise.allSettled([
        readJson(fetchFn, new URL("../../data/catalog.json", import.meta.url)),
        readJson(fetchFn, new URL(`../labs/${id}/meta.json`, import.meta.url))
      ]);
      if (!active) {
        return;
      }

      if (catalogResult.status === "fulfilled" && Array.isArray(catalogResult.value)) {
        entry = catalogResult.value.find((item) => item && item.id === id);
      }
      if (metaResult.status === "fulfilled") {
        meta = metaResult.value;
      }

      if (isComingSoon(entry) || isComingSoon(meta)) {
        const title = text(meta?.title) || text(entry?.title);
        fallback(
          title || "Coming soon",
          "This Concept Lab is coming soon. In the meantime, choose another lab from the catalog."
        );
        return;
      }

      if (metaResult.status === "rejected") {
        throw metaResult.reason;
      }
      if (meta === null || meta === undefined) {
        fallback(
          text(entry?.title) || "Lab unavailable",
          "This Concept Lab is not available yet. Choose another lab from the catalog."
        );
        return;
      }
      if (typeof meta !== "object" || Array.isArray(meta)) {
        throw new Error("Invalid lab metadata");
      }
    } catch (error) {
      if (active) {
        logError(error);
        fallback(
          "Could not load this lab",
          "Something went wrong while loading this Concept Lab. Please try again later or choose another lab."
        );
      }
      return;
    }

    let view;
    try {
      // Recheck immediately before importing untrusted route input.
      if (!isValidLabId(id)) {
        throw new Error("Invalid lab id");
      }
      view = await loadView(id);
    } catch {
      if (active) {
        fallback(
          text(meta.title) || "Lab unavailable",
          "The interactive view for this Concept Lab is not available right now. Choose another lab from the catalog or try again later."
        );
      }
      return;
    }
    if (!active) {
      return;
    }

    const mount = getMount(view);
    if (!mount) {
      fallback(
        text(meta.title) || "Lab unavailable",
        "The interactive view for this Concept Lab is not available right now. Choose another lab from the catalog."
      );
      return;
    }

    const context = { id, meta };
    const title = text(meta.title) || text(entry?.title) || id;
    const header = element("div", "", "lab-host-header");
    header.append(element("h2", title));
    const details = [
      text(meta.difficulty),
      text(meta.category),
      typeof meta.estimatedMinutes === "number" && Number.isFinite(meta.estimatedMinutes)
        ? `${meta.estimatedMinutes} min`
        : ""
    ].filter(Boolean);
    if (details.length > 0) {
      header.append(element("p", details.join(" · "), "lab-host-details"));
    }
    if (text(meta.summary)) {
      header.append(element("p", text(meta.summary)));
    }
    content.className = "lab-host-content";
    container.replaceChildren(header, content);

    try {
      const result = await mount(content, context);
      if (!active) {
        disposeView(view, content, context, true, result);
        return;
      }
      cleanup = () => disposeView(view, content, context, true, result);
      options.onLoad?.(meta);
    } catch (error) {
      logError(error);
      if (active) {
        cleanup = null;
        fallback(
          title,
          "Something went wrong while starting this Concept Lab. Please try again later or choose another lab."
        );
      } else {
        content.replaceChildren();
      }
    }
  }

  const ready = load().finally(() => {
    container.setAttribute("aria-busy", "false");
  });

  return {
    ready,
    unmount() {
      if (!active) {
        return;
      }
      active = false;
      const run = cleanup;
      cleanup = null;
      if (run) {
        run();
      }
      container.replaceChildren();
    }
  };
}
