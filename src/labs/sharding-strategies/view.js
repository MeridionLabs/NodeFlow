import { createLabModel } from "./lab.js";

export function mountLab(container) {
  const model = createLabModel();

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  const title = element("h2", "Sharding strategies");
  const intro = element(
    "p",
    "Compare how keys are routed and split a shard to explore uneven traffic."
  );
  const controls = element("div");
  controls.className = "lab-controls";

  function selectControl(labelText, options, initial, onChange) {
    const label = element("label", labelText + " ");
    const select = element("select");
    for (const [value, text] of options) {
      const option = element("option", text);
      option.value = value;
      select.append(option);
    }
    select.value = initial;
    select.addEventListener("change", () => {
      onChange(select.value);
      render();
    });
    label.append(select);
    controls.append(label);
    return select;
  }

  const count = selectControl(
    "Shard count",
    Array.from({ length: 7 }, (_, i) => [String(i + 2), String(i + 2)]),
    "4",
    (value) => model.setShardCount(Number(value))
  );
  selectControl(
    "Strategy",
    [
      ["hash", "Hash"],
      ["range", "Range"]
    ],
    "hash",
    (value) => model.setStrategy(value)
  );
  selectControl(
    "Workload",
    [
      ["uniform", "Uniform"],
      ["skewed", "Skewed Celebrity Key"]
    ],
    "uniform",
    (value) => model.setWorkload(value)
  );
  const status = element("p");
  status.setAttribute("role", "status");
  status.tabIndex = -1;
  const chart = element("div");
  container.replaceChildren(title, intro, controls, status, chart);

  function render() {
    const state = model.getState();
    count.value = String(state.shardCount);
    status.textContent = `${state.totalRequests} requests · Average ${state.average.toFixed(1)} per shard. Hot shards exceed twice the average.`;
    const max = Math.max(...state.shards.map((shard) => shard.load), 1);
    chart.replaceChildren(
      ...state.shards.map((shard, index) => {
        const row = element("section");
        row.className = "shard-row";
        const heading = element(
          "h3",
          `Shard ${index + 1}: ${shard.load} requests${shard.overloaded ? " · Hot" : ""}`
        );
        const range = element("p", `Interval [${shard.start}, ${shard.end})`);
        const track = element("div");
        track.className = "load-track";
        track.setAttribute("aria-hidden", "true");
        const bar = element("div");
        bar.className = shard.overloaded ? "load-bar hot" : "load-bar";
        bar.style.width = `${(100 * shard.load) / max}%`;
        track.append(bar);
        const split = element("button", `Split shard ${index + 1}`);
        split.disabled = state.shardCount >= 8 || shard.end - shard.start < 2;
        split.addEventListener("click", () => {
          model.splitShard(index);
          render();
          status.focus();
        });
        row.append(heading, range, track, split);
        return row;
      })
    );
  }

  render();
}
