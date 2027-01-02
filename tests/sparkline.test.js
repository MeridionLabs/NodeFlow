import test from "node:test";
import assert from "node:assert/strict";
import { renderSparkline } from "../src/ui/sparkline.js";

function render(values) {
  const doc = {
    createElementNS(namespace, name) {
      assert.equal(namespace, "http://www.w3.org/2000/svg");
      return {
        name,
        attrs: {},
        children: [],
        setAttribute(key, value) {
          this.attrs[key] = String(value);
        },
        append(child) {
          this.children.push(child);
        }
      };
    }
  };
  return renderSparkline(values, { label: "p95", document: doc });
}

test("empty and single samples are accessible without drawing a false trend", () => {
  const empty = render([]);
  assert.equal(empty.name, "svg");
  assert.equal(empty.attrs.role, "img");
  assert.match(empty.attrs["aria-label"], /p95.*no data/);
  assert.equal(empty.children.length, 0);
  const one = render([5]);
  assert.equal(one.children[0].name, "circle");
  assert.match(one.attrs["aria-label"], /p95.*5/);
});

test("scales in input order and uses the theme accent", () => {
  const chart = render([-2, 2, 0]);
  assert.equal(chart.children[0].attrs.points, "2,30 50,2 98,16");
  assert.equal(chart.children[0].attrs.stroke, "var(--color-accent)");
  assert.equal(render([4, 4]).children[0].attrs.points, "2,16 98,16");
  assert.equal(render([-Number.MAX_VALUE, Number.MAX_VALUE]).children[0].attrs.points, "2,30 98,2");
});
