import { createLabModel, movedPercentage, RING_SIZE } from "./lab.js";

const NS = "http://www.w3.org/2000/svg";
const COLORS = [
  "#4263eb",
  "#0b8f70",
  "#c26712",
  "#a43c9e",
  "#697b18",
  "#b34b54",
  "#467b99",
  "#7652b4"
];

export function mountLab(container) {
  const model = createLabModel();
  const keys = Array.from({ length: 2000 }, (_, i) => `key-${i}`);
  let moved = 0;

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  const title = element("h2", "Consistent hashing ring");
  const intro = element(
    "p",
    "Add or remove caches and adjust virtual nodes to see how key ownership changes."
  );
  const controls = element("div");
  controls.className = "lab-controls";
  const add = element("button", "Add cache");
  const label = element("label", "Virtual nodes per cache ");
  const count = element("input");
  count.type = "number";
  count.min = "1";
  count.max = "200";
  count.value = String(model.getVnodes());
  label.append(count);
  controls.append(add, label);
  const status = element("p");
  status.setAttribute("role", "status");
  const diagram = document.createElementNS(NS, "svg");
  diagram.setAttribute("viewBox", "0 0 320 320");
  diagram.setAttribute("role", "img");
  diagram.setAttribute("aria-label", "Hash ring showing virtual nodes and sample keys");
  const legend = element("ul");
  container.replaceChildren(title, intro, controls, status, diagram, legend);

  function shape(tag, attributes, description) {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (description) {
      const caption = document.createElementNS(NS, "title");
      caption.textContent = description;
      node.append(caption);
    }
    diagram.append(node);
  }

  function point(position, radius) {
    const angle = (position / RING_SIZE) * 2 * Math.PI - Math.PI / 2;
    return [160 + radius * Math.cos(angle), 160 + radius * Math.sin(angle)];
  }

  function render() {
    const nodes = model.getNodes();
    const colors = new Map(nodes.map((node, i) => [node, COLORS[i]]));
    diagram.replaceChildren();
    shape("circle", { cx: 160, cy: 160, r: 120, fill: "none", stroke: "currentColor" });
    for (const { node, index, position } of model.getRing()) {
      const [cx, cy] = point(position, 120);
      shape(
        "circle",
        { cx, cy, r: 3, fill: colors.get(node) },
        `${node}, virtual node ${index + 1}`
      );
    }
    for (const { key, node, position } of model.getKeyDistribution(keys.slice(0, 24))) {
      const [cx, cy] = point(position, 98);
      shape("circle", { cx, cy, r: 3, fill: colors.get(node) }, `${key}: ${node}`);
    }
    const distribution = model.getKeyDistribution(keys);
    legend.replaceChildren(
      ...nodes.map((node) => {
        const item = element(
          "li",
          `${node}: ${distribution.filter((entry) => entry.node === node).length} keys`
        );
        item.style.borderLeft = `5px solid ${colors.get(node)}`;
        item.style.paddingLeft = "8px";
        const removeNode = element("button", `Remove ${node}`);
        removeNode.disabled = nodes.length <= 1;
        removeNode.addEventListener("click", () => {
          change(() => model.removeNode(node));
          add.focus();
        });
        item.append(" ", removeNode);
        return item;
      })
    );
    status.textContent = `${nodes.length} caches · ${moved.toFixed(1)}% keys moved on the last change. Outer dots are virtual nodes; inner dots are sample keys.`;
    add.disabled = nodes.length >= COLORS.length;
  }

  function change(update) {
    const before = model.getKeyDistribution(keys);
    update();
    moved = movedPercentage(before, model.getKeyDistribution(keys));
    render();
  }

  add.addEventListener("click", () =>
    change(() => {
      const names = COLORS.map((_, index) => `Cache ${String.fromCharCode(65 + index)}`);
      model.addNode(names.find((name) => !model.getNodes().includes(name)));
    })
  );
  count.addEventListener("change", () => {
    const value = Number(count.value);
    if (!Number.isInteger(value) || value < 1 || value > 200) {
      count.value = String(model.getVnodes());
      return;
    }
    change(() => model.setVnodes(value));
  });
  render();
}
