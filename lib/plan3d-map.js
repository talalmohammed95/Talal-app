// Which 3D model (app/plan3d.js) a home's floor plan shows: [plan image, layout in the plan caption (null for any), model].
// The same table is in the app (P3D_MAP in app/index.html); keep the two in step when a model is added.
// Clients don't get the floor plan, only this model name: the 3D tour shows the layout, never the unit number or floor.
const MAP = [["plan-p3-1bed-d", null, "plan-p3-1bed-d"], ["plan-p2-1bed-ta", null, "p2-1bed-ta"], ["p2-ta", null, "p2-1bed-ta"], ["p2-te", null, "p2-2bed-te"], ["p2-tc", null, "p2-studio-tc"], ["p1-th-308", null, "p1-2bed-th"],
  ["p3-l4-24", /Studio Type A\b/, "p3-studio-a"], ["p3-l26-48", /Studio Type A\b/, "p3-studio-a"], ["p3-l4-24", /1 Bedroom Type E2\b/, "p3-1bed-e2"], ["p3-l26-48", /1 Bedroom Type E2\b/, "p3-1bed-e2"], ["p3-l26-48", /2 Bedroom Type B1\b/, "p3-2bed-b1"], ["p3-l4-24", /2 Bedroom Type A\b/, "p3-2bed-a"],
  ["p4-l6", /Studio Type A\b/, "p4-studio-a"], ["p4-l7-22", /1 Bedroom Type B\b/, "p4-1bed-b"], ["p4-l24-47", /1 Bedroom Type B\b/, "p4-1bed-b"], ["p4-l24-47", /2 Bedroom Type B\b/, "p4-2bed-b"],
  ["p5-t-typ2", /Studio A3\b/, "p5-studio-a3"], ["p5-t-typ1", /2 Bedroom A2\b/, "p5-2bed-a2"]];
// The starting homes whose floor plan is built into the app rather than stored on the offer.
const BUILT_IN = { "p3-1bed-674": "plan-p3-1bed-d", "p2-1bed-688": "p2-1bed-ta" };

// Every layout that has a 3D model: building, bedrooms (0 = studio), the type's name and its total size in sq ft
// (the developer's figure where the plan gives one, otherwise the model's own measured size).
export const LAYOUTS = [
  ["plan-p3-1bed-d", 3, 1, "D", 674], ["p3-1bed-e2", 3, 1, "E2", 695], ["p3-studio-a", 3, 0, "A", 412], ["p3-2bed-b1", 3, 2, "B1", 1011], ["p3-2bed-a", 3, 2, "A", 970],
  ["p2-studio-tc", 2, 0, "TC", 408], ["p2-1bed-ta", 2, 1, "TA", 688], ["p2-2bed-te", 2, 2, "TE", 949], ["p1-2bed-th", 1, 2, "TH", 922],
  ["p4-studio-a", 4, 0, "A", 451], ["p4-1bed-b", 4, 1, "B", 861], ["p4-2bed-b", 4, 2, "B", 1453],
  ["p5-studio-a3", 5, 0, "A3", 511], ["p5-2bed-a2", 5, 2, "A2", 1307]];
const bedsOf = d => { const n = parseInt(d.beds, 10); return Number.isFinite(n) ? n : /studio/i.test(String(d.layout || d.title || "")) ? 0 : null; };

// The layout a home has: { k: model, typical: true when it is matched by size rather than by its own plan or type }.
// 1) its floor plan, 2) a built-in starting home, 3) the type named in its text ("the Type E2 layout"),
// 4) the layout of the same building and bedrooms within 6% of its size, shown as a typical layout.
export function layout3d(id, d) {
  d = d || {};
  const p = d.plan;
  if (p && typeof p === "object") {
    const k = String(p.u || p.k || "").replace(/^.*\//, "").replace(/\.(webp|jpe?g|png)$/i, "").replace(/-s$/, ""), c = String(p.c || "");
    const r = MAP.find(([f, re]) => f === k && (!re || re.test(c)));
    if (r) return { k: r[2] };
  }
  if (BUILT_IN[id]) return { k: BUILT_IN[id] };
  const b = +d.b, beds = bedsOf(d);
  if (!b || beds === null) return null;
  const mine = LAYOUTS.filter(x => x[1] === b && x[2] === Math.min(beds, 9));
  const text = [d.layout, d.hl, d.title].filter(x => typeof x === "string").join(" ");
  const named = mine.find(x => new RegExp("\\btype\\s*" + x[3] + "\\b", "i").test(text));
  if (named) return { k: named[0] };
  const size = +String(d.size || "").replace(/[^\d.]/g, "");
  if (!size) return null;
  const near = mine.map(x => [x, Math.abs(x[4] - size) / x[4]]).filter(([, r]) => r <= 0.06).sort((a, z) => a[1] - z[1])[0];
  return near ? { k: near[0][0], typical: true } : null;
}

export function model3d(id, d) { const r = layout3d(id, d); return r ? r.k : null; }
// Adds the 3D layout to a home's data: m3d (model) and m3dTypical (matched by size, so "a typical layout").
export function with3d(id, d, out) { delete out.m3d; delete out.m3dTypical; const r = layout3d(id, d); if (r) { out.m3d = r.k; if (r.typical) out.m3dTypical = true; } return out; }
