// Which 3D model (app/plan3d.js) a home's floor plan shows: [plan image, layout in the plan caption (null for any), model].
// The same table is in the app (P3D_MAP in app/index.html); keep the two in step when a model is added.
// Clients don't get the floor plan, only this model name: the 3D tour shows the layout, never the unit number or floor.
const MAP = [["plan-p3-1bed-d", null, "plan-p3-1bed-d"], ["plan-p2-1bed-ta", null, "p2-1bed-ta"], ["p2-ta", null, "p2-1bed-ta"], ["p2-te", null, "p2-2bed-te"], ["p1-th-308", null, "p1-2bed-th"],
  ["p3-l4-24", /Studio Type A\b/, "p3-studio-a"], ["p3-l26-48", /Studio Type A\b/, "p3-studio-a"], ["p3-l4-24", /1 Bedroom Type E2\b/, "p3-1bed-e2"], ["p3-l26-48", /1 Bedroom Type E2\b/, "p3-1bed-e2"], ["p3-l26-48", /2 Bedroom Type B1\b/, "p3-2bed-b1"],
  ["p4-l6", /Studio Type A\b/, "p4-studio-a"], ["p4-l7-22", /1 Bedroom Type B\b/, "p4-1bed-b"], ["p4-l24-47", /1 Bedroom Type B\b/, "p4-1bed-b"], ["p4-l24-47", /2 Bedroom Type B\b/, "p4-2bed-b"],
  ["p5-t-typ2", /Studio A3\b/, "p5-studio-a3"], ["p5-t-typ1", /2 Bedroom A2\b/, "p5-2bed-a2"]];
// The starting homes whose floor plan is built into the app rather than stored on the offer.
const BUILT_IN = { "p3-1bed-674": "plan-p3-1bed-d", "p2-1bed-688": "p2-1bed-ta" };

export function model3d(id, d) {
  const p = d && d.plan;
  if (!p || typeof p !== "object") return BUILT_IN[id] || null;
  const k = String(p.u || p.k || "").replace(/^.*\//, "").replace(/\.(webp|jpe?g|png)$/i, "").replace(/-s$/, ""), c = String(p.c || "");
  const r = MAP.find(([f, re]) => f === k && (!re || re.test(c)));
  return r ? r[2] : null;
}
