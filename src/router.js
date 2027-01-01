/**
 * Hash routes for GitHub Pages. Matching uses only the fragment, so a
 * subpath such as /NodeFlow/ does not change the route.
 *
 * @param {string} hash location.hash, with or without a leading "#"
 * @returns {{ name: "home" | "lab" | "canvas" | "case" | "calc" | "notFound", params: Record<string, string> }}
 */
export function parseRoute(hash) {
  const withoutHash = String(hash ?? "").replace(/^#/, "");
  const pathOnly = withoutHash.split("?")[0];
  const pathname = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;

  const segments = [];
  for (const part of pathname.split("/")) {
    if (part === "") continue;
    let decoded;
    try {
      decoded = decodeURIComponent(part);
    } catch {
      return { name: "notFound", params: { path: pathname } };
    }
    segments.push(decoded);
  }

  if (segments.length === 0) {
    return { name: "home", params: {} };
  }

  const [head, id, extra] = segments;
  if (extra !== undefined) {
    return { name: "notFound", params: { path: pathname } };
  }

  if (head === "labs" && id) {
    return { name: "lab", params: { id } };
  }
  if (head === "canvas" && !id) {
    return { name: "canvas", params: {} };
  }
  if (head === "cases" && id) {
    return { name: "case", params: { id } };
  }
  if (head === "calc" && !id) {
    return { name: "calc", params: {} };
  }

  return { name: "notFound", params: { path: pathname } };
}

/**
 * Call onRoute immediately and on every hashchange (including back/forward).
 * @param {(route: ReturnType<typeof parseRoute>) => void} onRoute
 * @returns {() => void} remove the listener
 */
export function startRouter(onRoute) {
  const emit = () => onRoute(parseRoute(window.location.hash));
  window.addEventListener("hashchange", emit);
  emit();
  return () => window.removeEventListener("hashchange", emit);
}
