const SVG_NS = "http://www.w3.org/2000/svg";
const accent = "var(--color-accent)";

/** Render a trend in a fixed viewBox so the dock can resize it with CSS. */
export function renderSparkline(values, { label = "Trend", document: doc = document } = {}) {
  function element(name, attrs) {
    const node = doc.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  const samples = values.filter(Number.isFinite);
  const count = samples.length;
  let min = Infinity;
  let max = -Infinity;
  for (const value of samples) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const description = count ? `latest ${samples[count - 1]}, range ${min} to ${max}` : "no data";
  const svg = element("svg", {
    viewBox: "0 0 100 32",
    role: "img",
    "aria-label": `${label}: ${description}`
  });
  if (!count) return svg;
  if (count === 1) {
    svg.append(element("circle", { cx: 50, cy: 16, r: 2, fill: accent }));
    return svg;
  }

  // Halve the endpoints only when subtracting them would overflow.
  const factor = Number.isFinite(max - min) ? 1 : 0.5;
  const span = max * factor - min * factor;
  const points = samples.map((value, i) => {
    const x = 2 + (96 * i) / (count - 1);
    const ratio = span ? (value * factor - min * factor) / span : 0.5;
    return `${x},${30 - 28 * ratio}`;
  });
  svg.append(
    element("polyline", {
      points: points.join(" "),
      fill: "none",
      stroke: accent,
      "stroke-width": 2,
      "stroke-linejoin": "round"
    })
  );
  return svg;
}
