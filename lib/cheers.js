// Congratulations when an agent adds a unit or gets one online: a personal message on their phone
// (with their own numbers), a shout-out to the rest of the team, and the "Team wins" card on Home.
import { q } from "./db.js";
import { pushTo } from "./notify.js";
import { deliverDue } from "./reminders.js";

export const SCHEMA = `
create table if not exists cheers (
  id bigserial primary key,
  user_id uuid references users(id) on delete cascade,
  name text not null default '',
  agent_key text not null default '',
  kind text not null default 'added',
  what text not null default '',
  n_month int not null default 0,
  at timestamptz not null default now()
);
create index if not exists cheers_at on cheers (at desc);
alter table cheers add column if not exists ref text not null default '';
alter table cheers add column if not exists photos int not null default 0;`;

const BLD = ["", "Peninsula One", "Peninsula Two", "Peninsula Three", "Peninsula Four", "Peninsula Five", "Business Bay"];
const TYPE = ["studio", "1 bed", "2 bed", "3 bed", "4 bed"];
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const first = u => String(u.name || u.email || "").split(" ")[0];
export const homeOf = d => `${TYPE[Math.max(0, Math.min(4, parseInt(d.beds, 10) || 0))] || "home"}${d.layout === "duplex" || d.layout === "loft" ? " duplex" : ""} in ${BLD[+d.b] || "the Peninsula"}`;

// Personal messages: congratulate, then push to keep going. {n} = their count this month.
const ME = {
  added: [
    "That's your {n} listing this month. Every listing is a new chance to close: keep doing exactly this.",
    "That makes it your {n} listing this month. The agent with the most listings gets the most calls. Keep going!",
    "{n} listing this month and counting. Owners talk to each other: call the next one today.",
    "Your {n} listing this month. Now get it online and price it like an expert. Proud of you."],
  online: [
    "It's live: clients can find it day and night. That's {n} online this month. Keep it up!",
    "Online on every platform: {n} this month. More listings, more viewings, more deals. Next one!",
    "{n} online this month. You're building your pipeline the right way. Keep doing what you're doing."],
  photos: [
    "Real photos make all the difference: this one will get the calls. Keep doing it on every listing.",
    "Real photos are what clients click on first. That's how a top agent lists. Keep it up!"]
};

// Motivation, sent as its own message after the congratulations.
const PUSH = [
  "Next step: get it online on Bayut and Property Finder today. A listing nobody sees can't sell.",
  "Call the next owner today. Owners talk to each other: one listing brings the next.",
  "Be the expert: know the last deals in the building and the price per sq ft. That's how you win the owner and the buyer.",
  "More listings, more calls, more viewings, more deals. Keep the momentum this week.",
  "Negotiate like an expert: price it right (within 7% of the market) and it sells faster."];
const aed = n => "AED " + Math.round(Number(n)).toLocaleString("en-US");

// For the rest of the team when a colleague adds a unit: their turn.
const TEAM = [
  "Your turn: one call to an owner today can be your next listing.",
  "Every listing brings calls, calls bring viewings, viewings bring deals. Who's next?",
  "The agent with the most listings gets the most calls. Add yours today.",
  "Owners talk to each other: ask your owners for their neighbours today.",
  "Keep the momentum: one more unit this week puts you ahead of the goal."];

// Messages land in each person's Reminders (always visible in the app) and are pushed to their phone at once.
async function note(userId, fromUser, text, link) {
  await q("insert into reminders (user_id, at, text, by_user, by_name, via, link) values ($1, now(), $2, $3, $4, 'cheer', $5)",
    [userId, text.slice(0, 300), fromUser.id, fromUser.name || fromUser.email || "", link]);
}

export async function cheer(user, data, kind, ref = "") {
  if (!user || !["agent", "admin"].includes(user.role)) return;
  const name = first(user), d = data || {}, what = homeOf(d);
  // "added": their units added this month (this one included); "online": the listings they got online this month.
  const { rows: [r] } = kind === "added"
    ? await q(`select (select count(*) from listings where user_id = $1 and created_at >= date_trunc('month', now() + interval '4 hours') - interval '4 hours')
        + (select count(*) from offers where data->>'agent' = $2 and coalesce(data->>'fromListing','') = '' and created_at >= date_trunc('month', now() + interval '4 hours') - interval '4 hours') as n`, [user.id, user.agent_key || "-"]).then(x => ({ rows: [{ n: +x.rows[0].n }] }))
    : await q(`select count(*)::int + 1 as n from cheers where user_id = $1 and kind = $2 and at >= date_trunc('month', now() + interval '4 hours') - interval '4 hours'`, [user.id, kind]);
  const n = Math.max(1, r.n);
  const photos = Array.isArray(d.photos) ? d.photos.length : 0;
  await q("insert into cheers (user_id, name, agent_key, kind, what, n_month, ref, photos) values ($1, $2, $3, $4, $5, $6, $7, $8)", [user.id, name, user.agent_key || "", kind, what, n, String(ref || "").slice(0, 64), photos]);
  const msgs = ME[kind] || ME.added, body = msgs[(n - 1) % msgs.length].replace("{n}", ord(n));
  const price = d.deal === "rent" ? (Number(d.price) ? aed(d.price) + " a year" : "") : [Number(d.price) ? aed(d.price) : "", Number(d.rent) ? "or " + aed(d.rent) + " a year" : ""].filter(Boolean).join(" ");
  try {
    // 1. The agent: congratulations, then a separate motivation message.
    await note(user.id, user, `Congratulations, ${name}! ${kind === "online" ? "Your " + what + " is online." : kind === "photos" ? "Your " + what + " now has real photos." : "You added a " + what + "."} ${body}`, "/app/#wins");
    await note(user.id, user, `Keep going, ${name}: ${PUSH[(n - 1) % PUSH.length]}`, kind === "online" ? "/app/#wins" : "/app/");
    // 2. Talal and Mr Munir: the details of the new unit.
    const { rows: bosses } = await q("select id from users where status = 'active' and role in ('admin','ceo') and id <> $1", [user.id]);
    const det = [what, d.size ? Math.round(d.size) + " sq ft" : "", d.floor ? String(d.floor).slice(0, 20) + (/floor/i.test(d.floor) ? "" : " floor") : "", price, d.unit ? "unit " + String(d.unit).slice(0, 12) : ""].filter(Boolean).join(" · ");
    for (const b of bosses) await note(b.id, user, `${kind === "online" ? "Online" : "New unit"}: ${name} ${kind === "online" ? "got a listing online" : "added a unit"} (${ord(n)} this month). ${det}${d.priceReview && d.priceReview.status === "pending" ? " · waiting for your price approval" : ""}`, d.priceReview && d.priceReview.status === "pending" ? "/app/#approvals" : "/app/#wins");
    // 3. The other agents: a short shout-out on their phones.
    const { rows } = await q("select id from users where status = 'active' and role = 'agent' and id <> $1", [user.id]);
    // The rest of the team: the shout-out plus a motivation line for them, kept in their Reminders and pushed.
    for (const x of rows) await note(x.id, user, `Well done, ${name}! ${name} ${kind === "online" ? "got a " + what + " online" : "just added a " + what} (${ord(n)} this month). ${TEAM[(n + x.id.charCodeAt(0)) % TEAM.length]}`, "/app/#wins");
    await deliverDue({ force: true });
  } catch (e) { console.error("cheer", e); }
}

export async function recentCheers(days = 7) {
  const { rows } = await q(`select c.id, c.name, c.agent_key, c.kind, c.what, c.n_month, c.at, c.user_id, c.ref, c.photos, u.name as full_name from cheers c left join users u on u.id = c.user_id where c.at > now() - make_interval(days => $1) order by c.at desc limit 30`, [days]);
  return rows.map(r => ({ id: String(r.id), name: r.name, fullName: r.full_name || r.name, agentKey: r.agent_key, kind: r.kind, what: r.what, n: r.n_month, at: r.at, userId: r.user_id, ref: r.ref, photos: r.photos }));
}
