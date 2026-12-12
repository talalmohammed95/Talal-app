// Fills the gaps on every home that has a unit number, from what the app knows: the developer brochures
// (type, size, view, floor plan with the unit marked) and the floor from the unit number (1203 is the 12th floor).
// Only empty or "On request" fields are filled; nothing an agent wrote is changed. Each run's changes are kept for the admin.
import { q } from "./db.js";
import { guideRows, matchGuide, splitUnit } from "./guide.js";
import { unitKey } from "./contacts.js";

export const SCHEMA = `create table if not exists autofill_log (id bigserial primary key, at timestamptz not null default now(), changes jsonb not null default '[]');`;

const empty = v => v == null || String(v).trim() === "" || /^(on request|tbc|—|-|n\/a)$/i.test(String(v).trim());
const ORD = n => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
const num = v => { const n = parseFloat(String(v ?? "").replace(/[^0-9.]/g, "")); return Number.isFinite(n) && n > 0 ? n : null; };

export async function autoFill() {
  const rows = await guideRows();
  const [{ rows: O }, { rows: L }] = await Promise.all([
    q("select id, data from offers where coalesce(data->>'unit','') <> ''"),
    // The holiday home partner's homes are theirs: nothing from the owners' database is added to them.
    q("select l.id, l.data from listings l join users u on u.id = l.user_id where coalesce(l.data->>'unit','') <> '' and u.role <> 'partner'")]);
  // Sizes and types from the Peninsula contacts (the owners list), by building and unit number.
  const { rows: C } = await q("select building, unit_key, data from contacts where unit_key <> '' and building between 1 and 5");
  const cIdx = new Map(); for (const c of C) cIdx.set(c.building + ":" + c.unit_key, c.data || {});
  const fromContacts = (b, tower, unit) => { const k = unitKey(unit), t = String(tower || "").toLowerCase(); return cIdx.get(b + ":" + k) || (t && cIdx.get(b + ":" + t + k)) || (/^[a-z]\d/.test(k) && cIdx.get(b + ":" + k.slice(1))) || null; };
  const changes = [];
  for (const [table, list] of [["offers", O], ["listings", L]]) for (const r of list) {
    const d = r.data, b = +d.b; if (!b) continue;
    const g = matchGuide(rows, b, d.tower || "", d.unit) || {}, u = splitUnit(d.unit), set = {};
    // Floor from the unit number.
    const fl = g.floor ?? (u && u.floor);
    if (fl != null && fl > 0 && (empty(d.floor) || /^(low|mid|high)/i.test(String(d.floor)) || /low\s*\/\s*mid/i.test(String(d.floor)))) set.floor = ORD(fl);
    if (g.type) {
      if (num(d.size) == null && g.size) set.size = g.size;
      if ((d.beds == null || d.beds === "") && g.beds != null) set.beds = table === "listings" ? String(g.beds) : g.beds;
      if (!d.layout && g.layout && (d.beds == null || d.beds === "" || +d.beds === +g.beds)) set.layout = g.layout;
      if (empty(d.view) && g.view) set.view = g.view;
      if (table === "offers" && !d.plan && g.src && (d.beds == null || +d.beds === +g.beds)) set.plan = { u: g.src, c: "Floor plan · " + g.type + (g.size ? " · " + g.size.toLocaleString("en-US") + " sq ft" : ""), from: "brochure", ...(g.mark ? { mark: g.mark } : {}) };
      if (table === "listings" && !d.plan && g.src && (d.beds == null || d.beds === "" || +d.beds === +g.beds)) set.plan = { u: g.src, c: "Floor plan · " + g.type, from: "brochure", ...(g.mark ? { mark: g.mark } : {}) };
      if (table === "offers" && !d.unitType && g.type) set.unitType = g.type;
    }
    const cd = fromContacts(b, d.tower, d.unit);
    if (cd && num(d.size) == null && !set.size && num(cd.size)) set.size = Math.round(num(cd.size));
    if (cd && (d.beds == null || d.beds === "") && set.beds == null && cd.beds != null && cd.beds !== "") set.beds = table === "listings" ? String(cd.beds) : +cd.beds;
    // A brochure type that disagrees with the beds the agent entered is reported, not changed.
    const clash = g.type && d.beds != null && d.beds !== "" && g.beds != null && +d.beds !== +g.beds ? `brochure says ${g.type}` : "";
    if (!Object.keys(set).length && !clash) continue;
    if (Object.keys(set).length) { set.autoFilled = { at: new Date().toISOString(), fields: Object.keys(set) }; await q(`update ${table} set data = data || $2::jsonb where id = $1`, [r.id, JSON.stringify(set)]); }
    changes.push({ table, id: r.id, b, unit: d.unit, agent: d.agent || "", filled: Object.fromEntries(Object.entries(set).filter(([k]) => k !== "autoFilled" && k !== "plan").map(([k, v]) => [k, v])), plan: !!set.plan, clash });
  }
  if (changes.length) await q("insert into autofill_log (changes) values ($1)", [JSON.stringify(changes)]);
  console.log(`Auto-fill: ${changes.filter(c => Object.keys(c.filled).length || c.plan).length} homes completed, ${changes.filter(c => c.clash).length} to check`);
  return changes;
}

export async function autoFillReport() {
  const { rows } = await q("select at, changes from autofill_log order by at desc limit 30");
  return rows.map(r => ({ at: r.at, changes: r.changes }));
}
