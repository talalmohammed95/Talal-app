// Creates the tables if they don't exist yet and loads the starting offers into an empty database.
// Runs during every Vercel build and once per server start. Safe to run again.
import { SCHEMA as REMINDERS_SCHEMA } from "./reminders.js";
import { SCHEMA as CHEERS_SCHEMA } from "./cheers.js";
import { SCHEMA as OWNERMATCH_SCHEMA, matchOwners } from "./ownermatch.js";
import { SCHEMA as AUTOFILL_SCHEMA, autoFill } from "./autofill.js";
import { q } from "./db.js";
import { OFFERS, SETTINGS } from "./seed.js";
import { UPDATES, NEW, PHONES, PLATFORMS } from "./teamsplit.js";
import { bedsNum, layoutOf } from "./contacts.js";

const SCHEMA = `
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null default '',
  pass_hash text not null,
  role text not null default 'agent' check (role in ('admin', 'agent')),
  status text not null default 'pending' check (status in ('pending', 'active', 'blocked')),
  email_verified boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists users_only_one_admin on users (role) where role = 'admin';

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user on sessions (user_id);

create table if not exists tokens (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('verify', 'reset')),
  expires_at timestamptz not null,
  used boolean not null default false
);

create table if not exists offers (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id) on delete set null
);
create table if not exists settings (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists activity (
  id bigserial primary key,
  at timestamptz not null default now(),
  by_user uuid references users(id) on delete set null,
  by_email text,
  text text not null
);
create table if not exists user_state (
  user_id uuid primary key references users(id) on delete cascade,
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table offers add column if not exists created_at timestamptz not null default now();
create table if not exists offer_history (
  id bigserial primary key,
  offer_id text not null,
  at timestamptz not null default now(),
  by_email text,
  kind text not null,
  old_value text,
  new_value text,
  title text
);
create index if not exists offer_history_recent on offer_history (at desc);
-- Who an account belongs to: admin, agent (Orla team), ceo (sees the team, can't change anything), broker (agent at another agency), client (buyer or tenant).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'users_role_check' and pg_get_constraintdef(oid) like '%partner%') then
    alter table users drop constraint if exists users_role_check;
    alter table users add constraint users_role_check check (role in ('admin', 'agent', 'ceo', 'broker', 'client', 'partner'));
  end if;
end $$;
alter table users add column if not exists company text not null default '';
alter table users add column if not exists phone text not null default '';
-- Which agent name on the offers (settings.agents key) this account is. Owner contacts are shown only to that agent.
alter table users add column if not exists agent_key text not null default '';
alter table users add column if not exists invited_by uuid references users(id) on delete set null;
-- Photos and floor plans the admin uploads for offers.
create table if not exists media (
  id uuid primary key default gen_random_uuid(),
  mime text not null,
  data bytea not null,
  by_user uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
-- Videos are stored in pieces (phone videos are bigger than one upload can carry).
alter table media add column if not exists parts int not null default 0;
alter table media add column if not exists url text; -- set once the video has moved to Vercel Blob
alter table media add column if not exists size bigint;
create table if not exists media_parts (
  media_id uuid not null references media(id) on delete cascade,
  n int not null,
  data bytea not null,
  primary key (media_id, n)
);
-- Agents' own units, with owners' details: only the agent who added one and the admin can read it.
create table if not exists listings (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists listings_user on listings (user_id);
-- Viewing and information requests from clients and external agents, for the listing agent.
create table if not exists leads (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid references users(id) on delete cascade,
  offer_id text not null,
  agent_key text not null default '',
  kind text not null check (kind in ('viewing', 'details')),
  title text,
  done boolean not null default false
);
create index if not exists leads_agent on leads (agent_key, at desc);
alter table leads add column if not exists day text;
alter table leads add column if not exists slot text;
alter table leads add column if not exists note text;
alter table leads add column if not exists phone text;
alter table leads add column if not exists source text not null default 'web'; -- 'agent': a viewing the agent did and logged in the app
alter table leads add column if not exists name text; -- a visitor without an account who booked from the website
-- Phones and computers that turned on notifications (Web Push).
create table if not exists push_subs (
  endpoint text primary key,
  user_id uuid not null references users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
-- The team's documents library: brochures, floor plans, price lists. Files are stored in 2 MB parts.
create table if not exists docs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  building int,
  kind text not null default 'other',
  beds int,
  mime text,
  size bigint not null default 0,
  parts int not null default 0,
  url text,
  by_user uuid references users(id) on delete set null,
  by_name text,
  created_at timestamptz not null default now()
);
create table if not exists doc_parts (
  doc_id uuid not null references docs(id) on delete cascade,
  idx int not null,
  data bytea not null,
  primary key (doc_id, idx)
);
-- The Peninsula contacts database (owners, tenants, buyers), imported by the admin from Excel or CSV.
-- phone_keys holds the last 9 digits of each phone, so 050…, +971 50… and 97150… all match.
create table if not exists contacts (
  id bigserial primary key,
  name text not null default '',
  phones text[] not null default '{}',
  phone_keys text[] not null default '{}',
  email text not null default '',
  building int,
  unit text not null default '',
  unit_key text not null default '',
  data jsonb not null default '{}',
  imported_at timestamptz not null default now()
);
create index if not exists contacts_phone_keys on contacts using gin (phone_keys);
create index if not exists contacts_unit_key on contacts (unit_key);
-- Registered deals in the Peninsula (sales and rents), imported by the admin from DXB Interact or DLD exports.
create table if not exists market_deals (
  id bigserial primary key,
  kind text not null check (kind in ('sale', 'rent')),
  deal_date date,
  building int not null,
  tower text not null default '',
  beds int,
  layout text not null default '',
  size numeric,
  price numeric not null,
  floor text not null default '',
  source text not null default '',
  imported_at timestamptz not null default now()
);
create index if not exists market_deals_find on market_deals (building, kind, beds, deal_date desc);
alter table market_deals add column if not exists furn text not null default '';
-- The team chat: the admin, the agents and the CEO.
create table if not exists team_chat (
  id bigserial primary key,
  user_id uuid references users(id) on delete set null,
  name text not null default '',
  role text not null default '',
  text text not null,
  at timestamptz not null default now(),
  deleted boolean not null default false
);
-- Team inquiries (Talal, 5 Dec 2026): an agent posts a serious client inquiry; the rest of the team sees it and offers
-- matching homes. Team only (agents, admin, CEO). Replies hold who offered which home, never owners' details.
create table if not exists team_inquiries (
  id bigserial primary key,
  user_id uuid references users(id) on delete set null,
  agent_key text not null default '',
  name text not null default '',
  deal text not null default 'sale',
  beds text not null default '',
  buildings text not null default '',
  budget numeric,
  note text not null default '',
  status text not null default 'open',
  replies jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
-- Visitors' journeys on the website and the app (anonymous): each visit (sid) as page views, taps, time per part of the page and scroll depth.
create table if not exists site_events (
  id bigserial primary key,
  at timestamptz not null default now(),
  day date not null default ((now() at time zone 'Asia/Dubai')::date),
  vid text not null,
  sid text not null,
  kind text not null,
  path text not null default '',
  label text not null default '',
  area text not null default '',
  ms int,
  role text not null default 'visitor',
  device text not null default '',
  country text not null default '',
  ref text not null default ''
);
create index if not exists site_events_day on site_events (day);
create index if not exists site_events_sid on site_events (sid, at);
-- What the CEO and the admin teach the AI assistant.
create table if not exists ai_notes (
  id bigserial primary key,
  kind text not null default 'knowledge' check (kind in ('rule', 'knowledge', 'quick')),
  title text not null default '',
  text text not null,
  active boolean not null default true,
  by_user uuid references users(id) on delete set null,
  by_name text not null default '',
  updated_at timestamptz not null default now()
);
-- Each person's own notes on each home. Only that person sees them.
create table if not exists home_notes (
  user_id uuid not null references users(id) on delete cascade,
  offer_id text not null,
  text text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, offer_id)
);
-- Tasks the admin or the CEO gives an agent. Only that agent, the admin and the CEO see them.
create table if not exists tasks (
  id bigserial primary key,
  agent_key text not null,
  title text not null,
  notes text not null default '',
  due date,
  done boolean not null default false,
  done_at timestamptz,
  by_user uuid references users(id) on delete set null,
  by_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists tasks_agent on tasks (agent_key, done);
-- The CEO's weekly summaries, one per week (the Sunday it was made).
create table if not exists weekly_reports (
  week text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
-- Anonymous website visits: a random id per browser, the page, where they came from. No names or IP addresses.
create table if not exists visits (
  id bigserial primary key,
  at timestamptz not null default now(),
  day date not null default ((now() at time zone 'Asia/Dubai')::date),
  vid text not null,
  path text not null default '',
  ref text not null default '',
  country text not null default '',
  device text not null default '',
  lang text not null default '',
  role text not null default 'visitor',
  offer_id text
);
create index if not exists visits_day on visits (day);
alter table visits add column if not exists user_id uuid references users(id) on delete set null;
create index if not exists visits_user on visits (user_id, at desc);
create table if not exists throttle (
  key text primary key,
  count int not null,
  reset_at timestamptz not null
);
-- The unit guide: what the developer brochures say about each unit (type, size, view, floor plan page), read by the AI.
create table if not exists unit_guide (
  id bigserial primary key,
  building int not null,
  tower text not null default '',
  unit text not null default '',
  stack text not null default '',
  floor_from int,
  floor_to int,
  type text not null default '',
  beds int,
  layout text not null default '',
  size int,
  balcony int,
  view text not null default '',
  doc_id uuid references docs(id) on delete cascade,
  page int,
  created_at timestamptz not null default now()
);
create index if not exists unit_guide_b on unit_guide (building, stack);
-- Floor plan pages from the brochures, as images the phones can show quickly.
create table if not exists guide_plans (
  doc_id uuid not null references docs(id) on delete cascade,
  page int not null,
  data bytea not null,
  primary key (doc_id, page)
);
alter table docs add column if not exists read_at timestamptz;
alter table docs add column if not exists read_rows int;
alter table docs add column if not exists read_note text;
`;

// Expired sessions, sign-up links and rate-limit counters are cleared out.
const HOUSEKEEPING = [
  "sessions where expires_at < now()",
  "tokens where expires_at < now()",
  "throttle where reset_at < now()",
  "visits where at < now() - interval '400 days'"
].map(t => "DELETE FROM " + t).join(";\n");

export async function migrate() {
  await q(SCHEMA);
  await q(REMINDERS_SCHEMA);
  await q(CHEERS_SCHEMA);
  await q(OWNERMATCH_SCHEMA);
  await q(AUTOFILL_SCHEMA);
  await q("insert into settings (id, data) values ('app', $1) on conflict (id) do nothing", [SETTINGS]);
  // Once: add Derya and Love to an agent list saved before they joined, keeping every agent already there.
  await q(`update settings set data = jsonb_set(data, '{agents}', $1::jsonb || coalesce(data->'agents', '{}'::jsonb)) || '{"agentsAddedDeryaLove": true}'::jsonb
           where id = 'app' and not (data ? 'agentsAddedDeryaLove')`,
    [JSON.stringify({ derya: SETTINGS.agents.derya, love: SETTINGS.agents.love })]);
  const { rows } = await q("select count(*)::int as n from offers");
  let seeded = 0;
  if (rows[0].n === 0) {
    for (const o of OFFERS) {
      const { id, ...data } = o;
      await q("insert into offers (id, data) values ($1, $2) on conflict (id) do nothing", [id, data]);
      seeded++;
    }
  }
  // Once: the Peninsula Four 2 bed (canal view) is Blendjana's listing (her flyer), not Talal's.
  await q(`update offers set data = jsonb_set(data, '{agent}', '"blendjana"') where id = 'p4-2bed-1453' and data->>'agent' = 'talal'
           and not exists (select 1 from settings where id = 'app' and data ? 'movedP4ToBlendjana')`);
  await q(`update settings set data = data || '{"movedP4ToBlendjana": true}'::jsonb where id = 'app' and not (data ? 'movedP4ToBlendjana')`);
  // Once: the team's units from the 20–26 Nov performance report. They count in team performance (teamUnit);
  // other offers stay on the site but don't count. Platforms become Bayut and Property Finder.
  const { rows: [done] } = await q("select (data ? 'teamSplit20Nov') as d from settings where id = 'app'");
  if (done && !done.d) {
    for (const [id, patch] of Object.entries(UPDATES))
      await q("update offers set data = data || $2::jsonb where id = $1", [id, JSON.stringify({ ...patch, teamUnit: true })]);
    for (const [id, data] of Object.entries(NEW))
      await q("insert into offers (id, data, created_at) values ($1, $2, '2026-11-20') on conflict (id) do nothing", [id, { ...data, teamUnit: true }]);
    await q(`update settings set data = jsonb_set(jsonb_set(data, '{goal}', coalesce(data->'goal', $1::jsonb) || jsonb_build_object('platforms', $2::jsonb, 'start', '2026-11-20')),
             '{agents}', coalesce(data->'agents', '{}'::jsonb)) || '{"teamSplit20Nov": true}'::jsonb where id = 'app'`,
      [JSON.stringify(SETTINGS.goal), JSON.stringify(PLATFORMS)]);
    for (const [k, phone] of Object.entries(PHONES))
      await q(`update settings set data = jsonb_set(data, array['agents', $1, 'phone'], to_jsonb($2::text)) where id = 'app' and data->'agents' ? $1 and coalesce(data->'agents'->$1->>'phone', '') = ''`, [k, phone]);
  }
  // Once: the Peninsula Four 1 bed at AED 1,725,000 showed twice (under Talal and under Blendjana). It's Blendjana's only.
  const { rows: [dup] } = await q("select (data ? 'dupP4OneBed') as d from settings where id = 'app'");
  if (dup && !dup.d) {
    await q(`update offers o set data = o.data || jsonb_build_object('agent', 'blendjana', 'teamUnit', true,
               'hl', btrim(regexp_replace(o.data->>'hl', '\\s*Also offered by Blendjana[^.]*\\.?', '', 'i')))
               || case when not (o.data ? 'online') and t.data ? 'online' then jsonb_build_object('online', t.data->'online') else '{}'::jsonb end
             from (select coalesce((select data from offers where id = 'p4-1bed-553-t'), '{}'::jsonb) as data) t where o.id = 'p4-1bed-553'`);
    await q("delete from offers where id = 'p4-1bed-553-t'");
    await q(`update offers set data = jsonb_set(data, '{hl}', to_jsonb(btrim(regexp_replace(data->>'hl', '\\s*Also offered by Blendjana[^.]*\\.?', '', 'i'))))
             where data->>'agent' = 'blendjana' and data->>'hl' ilike '%also offered by blendjana%'`);
    await q(`update settings set data = data || '{"dupP4OneBed": true}'::jsonb where id = 'app'`);
  }
  // Once: 4-bed units in the owners list were read as 3-bed, and lofts and duplexes had no layout. Read their type again.
  const { rows: [ctl] } = await q("select (data ? 'contactsLayout') as d from settings where id = 'app'");
  if (ctl && !ctl.d) {
    const { rows } = await q("select id, data->>'type' as type from contacts where coalesce(data->>'type', '') <> ''");
    const fix = rows.map(r => ({ id: r.id, beds: bedsNum(r.type), layout: layoutOf(r.type) }));
    for (let i = 0; i < fix.length; i += 2000)
      await q(`update contacts c set data = (c.data - 'beds' - 'layout') || jsonb_strip_nulls(jsonb_build_object('beds', x.beds, 'layout', nullif(x.layout, '')))
               from jsonb_to_recordset($1::jsonb) as x(id bigint, beds int, layout text) where c.id = x.id`, [JSON.stringify(fix.slice(i, i + 2000))]);
    await q(`update settings set data = data || '{"contactsLayout": true}'::jsonb where id = 'app'`);
  }
  // Once: Peninsula Three unit 2107 (owner file of 27 Nov 2026) in the admin's own units, as a coming-soon listing until Form A is signed.
  const { rows: [p3u] } = await q("select (data ? 'unitP3_2107') as d from settings where id = 'app'");
  if (p3u && !p3u.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      const today = new Date().toISOString().slice(0, 10), tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
      await q("insert into listings (id, user_id, data) values ('l-k4vtr2', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "2107", b: "3", beds: "1", deal: "sale", price: 1950000, size: "695", floor: "21st", view: "Skyline & full Burj Khalifa",
        status: "Ready", furn: "Fully furnished", owner: "Valeria Zamparelli", phone: "+39 388 352 4891", agent: "talal", date: today,
        future: true, remindAt: tomorrow, remindNote: "Call Valeria (WhatsApp, English or Italian): sell, rent or keep? Vacant or tenanted? Lowest price? Then Form A.",
        notes: "1 Bedroom Type E2, city side (not canal). Also for rent: AED 130,000 a year furnished, flexible cheques. Market: AED 1.85M–2.0M; 5 DLD sales in 90 days, average AED 1,888,000. Owner abroad (Italy). Source: Business Bay 2026 list.",
        plan: { u: "/img/plans/p3-l4-24.webp", c: "Floor plan · 1 Bedroom Type E2 (floors 4 to 24)", from: "brochure" } }]);
      await q(`update settings set data = data || '{"unitP3_2107": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 818 for sale, AED 1,900,000, listed under Giulia (Talal, 9 Dec 2026).
  // Saved in Giulia's own units when her account exists (else the admin's, with Giulia as the agent). Owner phone stays private.
  const { rows: [u818] } = await q("select (data ? 'unitP3_818') as d from settings where id = 'app'");
  if (u818 && !u818.d) {
    const { rows: [gu] } = await q("select id from users where agent_key = 'giulia' order by created_at limit 1");
    const { rows: [adm] } = process.env.ADMIN_EMAIL ? await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]) : { rows: [] };
    const owner = (gu || adm || {}).id;
    if (owner) {
      await q("insert into listings (id, user_id, data) values ('l-p9qz7e', $1, $2) on conflict (id) do nothing", [owner, {
        unit: "818", b: "3", beds: "1", deal: "sale", price: 1900000, size: "668.86", floor: "8th", status: "Ready", furn: "Unfurnished",
        phone: "+971 58 547 1705", agent: "giulia", date: new Date().toISOString().slice(0, 10),
        notes: "1 bed, 668.86 sq ft, for sale at AED 1,900,000. Owner's number from Talal (9 Dec 2026); owner name to confirm. The walkthrough video shows an empty home with herringbone floors and a city view; it carries another agency's logo, so it is not used on our listing. Next: confirm the view, vacant or tenanted, then Form A." }]);
      await q(`update settings set data = data || '{"unitP3_818": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 1402 for rent, AED 120,000 a year, available 25 Dec 2026, in Talal's own units (14 Dec 2026).
  // The owner's name and number stay with Talal (and the CEO). Size and type come from the brochure (auto-fill).
  const { rows: [u1402] } = await q("select (data ? 'unitP3_1402') as d from settings where id = 'app'");
  if (u1402 && !u1402.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      await q("insert into listings (id, user_id, data) values ('l-r7m3wq', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "1402", b: "3", beds: "1", deal: "rent", price: 120000, floor: "14th", status: "Ready", availableFrom: "2026-12-25",
        owner: "Kos", phone: "055 583 7552", agent: "talal", date: new Date().toISOString().slice(0, 10),
        notes: "1 bed for rent, AED 120,000 a year, available from 25 Dec 2026. Owner: Kos (055 583 7552). Photos to add: the ones on the Colife listing." }]);
      await q(`update settings set data = data || '{"unitP3_1402": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Five 3-bed duplex with canal view for rent, AED 850,000 a year, in Talal's own units (14 Dec 2026).
  // Unit number, owner and photos still to come from Talal.
  const { rows: [p5dx] } = await q("select (data ? 'unitP5_3dx') as d from settings where id = 'app'");
  if (p5dx && !p5dx.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      await q("insert into listings (id, user_id, data) values ('l-d5x8kn', $1, $2) on conflict (id) do nothing", [adm.id, {
        b: "5", beds: "3", layout: "duplex", deal: "rent", price: 850000, view: "Dubai Canal", status: "Ready", agent: "talal",
        date: new Date().toISOString().slice(0, 10),
        notes: "3 bed duplex with canal view for rent, AED 850,000 a year. Listed on dayf.homes. To add: unit number, owner, size and photos." }]);
      await q(`update settings set data = data || '{"unitP5_3dx": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 4210 for rent, AED 87,000 a year in 4 cheques, in Talal's own units (17 Dec 2026).
  // Studio and view from the brochure (stack 10, floors 26-48). Owner, size and photos still to come from Talal.
  const { rows: [u4210] } = await q("select (data ? 'unitP3_4210') as d from settings where id = 'app'");
  if (u4210 && !u4210.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      await q("insert into listings (id, user_id, data) values ('l-t4r2q7', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "4210", b: "3", beds: "0", deal: "rent", price: 87000, cheques: "4", floor: "42nd", view: "Skyline & Burj Khalifa", status: "Ready",
        agent: "talal", date: new Date().toISOString().slice(0, 10),
        notes: "Studio for rent, AED 87,000 a year in 4 cheques. To add: owner, size and photos." }]);
      await q(`update settings set data = data || '{"unitP3_4210": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 3412 for rent, AED 185,000 a year in 4 cheques, in Talal's own units (18 Dec 2026).
  // 2 bed and canal view from the brochure (stack 12, floors 26-48). Client details are added by Talal in the app, not kept in code.
  const { rows: [u3412] } = await q("select (data ? 'unitP3_3412') as d from settings where id = 'app'");
  if (u3412 && !u3412.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      await q("insert into listings (id, user_id, data) values ('l-a3k9x2', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "3412", b: "3", beds: "2", deal: "rent", price: 185000, cheques: "4", floor: "34th", view: "Dubai Canal", status: "Ready",
        agent: "talal", date: new Date().toISOString().slice(0, 10),
        notes: "2 bed for rent, AED 185,000 a year in 4 cheques. To add: client details (in the app), size and photos." }]);
      await q(`update settings set data = data || '{"unitP3_3412": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Talal shares 4210 and 3412 (both Peninsula Three, for rent) to the website (18 Dec 2026).
  // Same offer as the app's Share button makes; the unit number stays off the offer (the team sees it through the listing).
  const { rows: [sh18] } = await q("select (data ? 'shared4210_3412') as d from settings where id = 'app'");
  if (sh18 && !sh18.d) {
    for (const [lid, oid, beds, floor] of [["l-t4r2q7", "s-l-t4r2q7", 0, "42nd"], ["l-a3k9x2", "s-l-a3k9x2", 2, "34th"]]) {
      const { rows: [l] } = await q("select data from listings where id = $1", [lid]);
      if (!l || l.data.sharedOffer) continue;
      const d = { ...l.data, shareTo: "all", sharedOffer: oid };
      await q("update listings set data = $1, updated_at = now() where id = $2", [d, lid]);
      await q(`insert into offers (id, data, updated_at) values ($1, $2, now()) on conflict (id) do nothing`, [oid, {
        b: 3, beds, deal: "rent", title: `${["Studio", "1 bed", "2 bed"][beds]}, ${floor} floor`, price: null, rent: Number(d.price) || null, size: Number(d.size) || null,
        floor, view: d.view || "On request", furn: d.furn || "—", baths: "—", status: "Ready", avail: "Available", agent: "talal", cheques: d.cheques || undefined,
        teamOnly: false, fromListing: lid, src: "Shared by the listing agent" }]);
    }
    await q(`update settings set data = data || '{"shared4210_3412": true}'::jsonb where id = 'app'`);
  }
  // Once: Peninsula Three unit 1302 for sale, AED 1,900,000, unfurnished, in Talal's own units (18 Dec 2026).
  // 1 bed (Type D) and view from the brochure (stack 02, floors 4-24). Owner, size and photos still to come from Talal.
  const { rows: [u1302] } = await q("select (data ? 'unitP3_1302') as d from settings where id = 'app'");
  if (u1302 && !u1302.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      await q("insert into listings (id, user_id, data) values ('l-s1m3d8', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "1302", b: "3", beds: "1", deal: "sale", price: 1900000, floor: "13th", view: "Skyline & partial Burj Khalifa", status: "Ready", furn: "Unfurnished",
        agent: "talal", date: new Date().toISOString().slice(0, 10),
        notes: "1 bed for sale, AED 1,900,000, unfurnished. To add: owner, size and photos." }]);
      await q(`update settings set data = data || '{"unitP3_1302": true}'::jsonb where id = 'app'`);
    }
  }
  // Real photos of 1302 from Talal (18 Dec 2026). Only added while the listing has no photos, so later changes in the app win.
  {
    const ph = [["living-view", "Living room with balcony and city view"], ["living", "Living room and kitchen"], ["living-kitchen", "Open kitchen and entrance"],
      ["kitchen", "Fitted kitchen with built-in oven"], ["living-window", "Living room with floor-to-ceiling window"], ["bedroom", "Bedroom with built-in wardrobe"],
      ["bedroom-wardrobe", "Bedroom, second view"]].map(([k, c]) => ({ u: `/img/u1s3d8-${k}.webp`, c, t: "p" }));
    await q(`update listings set data = data || jsonb_build_object('photos', $1::jsonb) where id = 'l-s1m3d8' and jsonb_array_length(coalesce(data->'photos', '[]'::jsonb)) = 0`, [JSON.stringify(ph)]);
    await q(`update listings set data = data || '{"notes": "1 bed for sale, AED 1,900,000, unfurnished. Real photos added. To add: owner and size."}'::jsonb where id = 'l-s1m3d8' and data->>'notes' = '1 bed for sale, AED 1,900,000, unfurnished. To add: owner, size and photos.'`);
  }
  // Once: Peninsula Three unit 1312 for rent, AED 170,000 a year in 4 cheques, in Talal's own units (21 Dec 2026).
  // 1 bed (Type C) and Burj Khalifa & canal view from the brochure (stack 12, floors 4-24). Photos, size and owner still to come.
  const { rows: [u1312] } = await q("select (data ? 'unitP3_1312') as d from settings where id = 'app'");
  if (u1312 && !u1312.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      await q("insert into listings (id, user_id, data) values ('l-p8vw3k', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "1312", b: "3", beds: "1", deal: "rent", price: 170000, cheques: "4", floor: "13th", view: "Burj Khalifa & Dubai Canal", status: "Ready",
        agent: "talal", date: new Date().toISOString().slice(0, 10),
        notes: "1 bed for rent, AED 170,000 a year in 4 cheques. To add: photos, size, furnishing and owner details (in the app)." }]);
      await q(`update settings set data = data || '{"unitP3_1312": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 3101 for rent, AED 220,000 a year, in Talal's own units, with his walkthrough video (21 Dec 2026).
  // 2 bed (Type B) and canal & skyline view from the brochure (stack 01, floors 26-48); furnished, as the video shows.
  // Photos are stills from the video. The owner's details are added by Talal in the app, not kept in code.
  const { rows: [u3101] } = await q("select (data ? 'unitP3_3101') as d from settings where id = 'app'");
  if (u3101 && !u3101.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      const ph = [["canal-view", "Balcony view over the Dubai Canal"], ["living", "Living room with balcony"], ["kitchen-island", "Marble kitchen island and living room"],
        ["kitchen", "Fitted kitchen with oven and gas hob"], ["balcony", "Balcony with loungers and city view"], ["bedroom", "Bedroom with floor-to-ceiling window"],
        ["bedroom-view", "Bedroom view over Business Bay and the canal"]].map(([k, c]) => ({ u: `/img/u3h1qk-${k}.webp`, c, t: "p" }));
      await q("insert into listings (id, user_id, data) values ('l-h1qk7d', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "3101", b: "3", beds: "2", deal: "rent", price: 220000, floor: "31st", view: "Dubai Canal & skyline", status: "Ready", furn: "Fully furnished",
        agent: "talal", date: new Date().toISOString().slice(0, 10), video: "/video/p3-h1qk7d.mp4", photos: ph,
        notes: "2 bed for rent, AED 220,000 a year, furnished, canal view. Photos are stills from Talal's walkthrough video. To add: owner details (in the app), cheques and size." }]);
      await q(`update settings set data = data || '{"unitP3_3101": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 619 for rent, AED 172,000 a year in 4 cheques, in Talal's own units, with his walkthrough video (18 Dec 2026).
  // 2 bed and canal view from the brochure (stack 19, floors 4-24); furnished, as the video shows. Photos are stills from the video.
  // The owner's details are added by Talal in the app, not kept in code. Size (1,150 sq ft) is set with the other sizes below.
  const { rows: [u619] } = await q("select (data ? 'unitP3_619') as d from settings where id = 'app'");
  if (u619 && !u619.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      const ph = [["balcony", "Balcony over the Dubai Canal"], ["living", "Living and dining room with balcony"], ["sofa", "Living room with canal view"],
        ["kitchen", "Kitchen and dining table"], ["second-room", "Second room with desk, sofa and canal view"], ["bedroom", "Bedroom"], ["bath", "Bathroom with walk-in shower"]]
        .map(([k, c]) => ({ u: `/img/u6i9nq-${k}.webp`, c, t: "p" }));
      await q("insert into listings (id, user_id, data) values ('l-i6n9rq', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "619", b: "3", beds: "2", deal: "rent", price: 172000, cheques: "4", floor: "6th", view: "Dubai Canal", status: "Ready", furn: "Fully furnished",
        agent: "talal", date: new Date().toISOString().slice(0, 10), video: "/video/p3-i6n9rq.mp4", photos: ph,
        notes: "2 bed for rent, AED 172,000 a year in 4 cheques, furnished, canal view. Photos are stills from Talal's walkthrough video. To add: owner details (in the app)." }]);
      await q(`update settings set data = data || '{"unitP3_619": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Talal shares 619 (for rent) and 1302 (for sale), both Peninsula Three, to the website (18 Dec 2026).
  // Same offer as the app's Share button makes, with the listing's real photos and video; the unit number stays off the offer.
  const { rows: [sh18b] } = await q("select (data ? 'shared619_1302') as d from settings where id = 'app'");
  if (sh18b && !sh18b.d) {
    for (const lid of ["l-i6n9rq", "l-s1m3d8"]) {
      const { rows: [l] } = await q("select data from listings where id = $1", [lid]);
      if (!l || l.data.sharedOffer) continue;
      const oid = "s-" + lid, d = { ...l.data, shareTo: "all", sharedOffer: oid }, beds = parseInt(d.beds, 10) || 0, rent = d.deal === "rent";
      await q("update listings set data = $1, updated_at = now() where id = $2", [d, lid]);
      await q(`insert into offers (id, data, updated_at) values ($1, $2, now()) on conflict (id) do nothing`, [oid, {
        b: 3, beds, deal: rent ? "rent" : "sale", title: `${["Studio", "1 bed", "2 bed", "3 bed"][beds]}, ${d.floor} floor`,
        price: rent ? null : Number(d.price) || null, rent: rent ? Number(d.price) || null : null, size: Number(d.size) || null,
        floor: d.floor, view: d.view || "On request", furn: d.furn || "—", baths: "—", status: "Ready", avail: "Available", agent: "talal", cheques: d.cheques || undefined,
        photos: Array.isArray(d.photos) ? d.photos.map(p => ({ u: p.u, c: p.c, t: "p" })) : undefined, video: d.video || undefined,
        teamOnly: false, fromListing: lid, src: "Shared by the listing agent" }]);
    }
    await q(`update settings set data = data || '{"shared619_1302": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal shares 3101 to the website.
  const { rows: [sh3101] } = await q("select (data ? 'shared3101') as d from settings where id = 'app'");
  if (sh3101 && !sh3101.d) {
    for (const lid of ["l-h1qk7d"]) {
      const { rows: [l] } = await q("select data from listings where id = $1", [lid]);
      if (!l || l.data.sharedOffer) continue;
      const oid = "s-" + lid, d = { ...l.data, shareTo: "all", sharedOffer: oid }, beds = parseInt(d.beds, 10) || 0, rent = d.deal === "rent";
      await q("update listings set data = $1, updated_at = now() where id = $2", [d, lid]);
      await q(`insert into offers (id, data, updated_at) values ($1, $2, now()) on conflict (id) do nothing`, [oid, {
        b: 3, beds, deal: rent ? "rent" : "sale", title: `${["Studio", "1 bed", "2 bed", "3 bed"][beds]}, ${d.floor} floor`,
        price: rent ? null : Number(d.price) || null, rent: rent ? Number(d.price) || null : null, size: Number(d.size) || null,
        floor: d.floor, view: d.view || "On request", furn: d.furn || "—", baths: "—", status: "Ready", avail: "Available", agent: "talal", cheques: d.cheques || undefined,
        photos: Array.isArray(d.photos) ? d.photos.map(p => ({ u: p.u, c: p.c, t: "p" })) : undefined, video: d.video || undefined,
        teamOnly: false, fromListing: lid, src: "Shared by the listing agent" }]);
    }
    await q(`update settings set data = data || '{"shared3101": true}'::jsonb where id = 'app'`);
  }
  // Sizes from Talal (18 Dec 2026): 4210 is 410 sq ft, 3412 is 1,100 sq ft, 1302 is 674 sq ft, 619 is 1,150 sq ft; 1402 is 680 sq ft, 4401 is 1,000 sq ft, B606 (offer p4-studio-100) is 430 sq ft (21 Dec). Only fills an empty size, so a later edit in the app wins.
  for (const [lid, oid, size] of [["l-t4r2q7", "s-l-t4r2q7", 410], ["l-a3k9x2", "s-l-a3k9x2", 1100], ["l-s1m3d8", "s-l-s1m3d8", 674], ["l-i6n9rq", "s-l-i6n9rq", 1150], ["l-r7m3wq", "s-l-r7m3wq", 680], ["l-k4pz9e", "s-l-k4pz9e", 1000], ["", "p4-studio-100", 430]]) {
    await q(`update listings set data = data || jsonb_build_object('size', $2::int) where id = $1 and coalesce(data->>'size', '') = ''`, [lid, size]);
    await q(`update offers set data = data || jsonb_build_object('size', $2::int) where (id = $1 or data->>'fromListing' = $3) and coalesce(data->>'size', '') = ''`, [oid, size, lid]);
  }
  // Once (21 Dec 2026): Talal takes his homes without a unit number off the website. They stay in the team offers (teamOnly),
  // marked offSite, so nothing is deleted; clearing teamOnly brings one back. A home whose listing has a unit number is kept.
  const { rows: [noUnit] } = await q("select (data ? 'talalNoUnitOff') as d from settings where id = 'app'");
  if (noUnit && !noUnit.d) {
    await q(`update offers o set data = o.data || '{"teamOnly": true, "offSite": "No unit number (Talal, 21 Dec 2026)"}'::jsonb
             where o.data->>'agent' = 'talal' and coalesce(o.data->>'unit', '') = '' and coalesce((o.data->>'teamOnly')::boolean, false) = false
               and not exists (select 1 from listings l where l.id = o.data->>'fromListing' and coalesce(l.data->>'unit', '') <> '')`);
    await q(`update settings set data = data || '{"talalNoUnitOff": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal confirmed the furnishing of four of his homes.
  const { rows: [furn4] } = await q("select (data ? 'talalFurn4') as d from settings where id = 'app'");
  if (furn4 && !furn4.d) {
    for (const [lid, furn] of [["l-t4r2q7", "Kitchen appliances"], ["l-a3k9x2", "Kitchen appliances"], ["l-s1m3d8", "Kitchen appliances"], ["l-r7m3wq", "Fully furnished"]]) {
      await q(`update listings set data = data || jsonb_build_object('furn', $2::text) where id = $1`, [lid, furn]);
      await q(`update offers set data = data || jsonb_build_object('furn', $2::text) where id = $3 or data->>'fromListing' = $1`, [lid, furn, "s-" + lid]);
    }
    await q(`update settings set data = data || '{"talalFurn4": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal confirmed 4401 comes with kitchen appliances.
  const { rows: [furn4401] } = await q("select (data ? 'talalFurn4401') as d from settings where id = 'app'");
  if (furn4401 && !furn4401.d) {
    await q(`update listings set data = data || '{"furn": "Kitchen appliances"}'::jsonb where id = 'l-k4pz9e'`);
    await q(`update offers set data = data || '{"furn": "Kitchen appliances"}'::jsonb where id = 's-l-k4pz9e' or data->>'fromListing' = 'l-k4pz9e'`);
    await q(`update settings set data = data || '{"talalFurn4401": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal confirmed 609, 3018 and B1808 come with kitchen appliances (were "Unfurnished").
  const { rows: [furn3] } = await q("select (data ? 'talalFurnKitchen3') as d from settings where id = 'app'");
  if (furn3 && !furn3.d) {
    const k = `'{"furn": "Kitchen appliances"}'::jsonb`;
    await q(`update listings set data = data || ${k} where id in ('l-w6hz3n', 'l-b8qm2t')`);
    await q(`update offers set data = data || ${k} where id in ('p3-studio-pv', 'p3-studio-pv-rent', 's-l-w6hz3n', 's-l-b8qm2t')
             or data->>'fromListing' in ('l-w6hz3n', 'l-b8qm2t')`);
    await q(`update settings set data = data || '{"talalFurnKitchen3": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal rented out 609 and 2107. Their rent offers are marked Rented (off the website, counted as deals).
  const { rows: [rented2] } = await q("select (data ? 'talalRented609_2107') as d from settings where id = 'app'");
  if (rented2 && !rented2.d) {
    await q(`update offers set data = data || '{"avail": "Rented"}'::jsonb where id in ('p3-studio-pv-rent', 's-l-k4vtr2') or data->>'fromListing' = 'l-k4vtr2'`);
    await q(`update listings set data = data || '{"avail": "Rented"}'::jsonb where id = 'l-k4vtr2'`);
    await q(`update settings set data = data || '{"talalRented609_2107": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal rented out Peninsula Four B606 (studio, AED 100,000).
  const { rows: [rentedB606] } = await q("select (data ? 'talalRentedB606') as d from settings where id = 'app'");
  if (rentedB606 && !rentedB606.d) {
    await q(`update offers set data = data || '{"avail": "Rented"}'::jsonb where id = 'p4-studio-100' or data->>'fromListing' in (select id from listings where data->>'b' = '4' and data->>'tower' = 'B' and data->>'unit' = '606' and data->>'agent' = 'talal')`);
    await q(`update listings set data = data || '{"avail": "Rented"}'::jsonb where data->>'b' = '4' and data->>'tower' = 'B' and data->>'unit' = '606' and data->>'agent' = 'talal' and data->>'deal' = 'rent'`);
    await q(`update settings set data = data || '{"talalRentedB606": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal's Peninsula Four B1808 goes to AED 2,450,000 (AED 2,945/sq ft).
  const { rows: [b1808p] } = await q("select (data ? 'talalB1808_245') as d from settings where id = 'app'");
  if (b1808p && !b1808p.d) {
    const fix = `data || jsonb_build_object('price', 2450000) || case when data ? 'notes' then jsonb_build_object('notes', replace(replace(data->>'notes', 'AED 2,400,000', 'AED 2,450,000'), 'AED 2,885/sq ft', 'AED 2,945/sq ft')) else '{}'::jsonb end`;
    await q(`update listings set data = ${fix} where id = 'l-b8qm2t'`);
    await q(`update offers set data = ${fix} where id = 's-l-b8qm2t' or data->>'fromListing' = 'l-b8qm2t'`);
    await q(`update settings set data = data || '{"talalB1808_245": true}'::jsonb where id = 'app'`);
  }
  // Once (24 Dec 2026): Peninsula Four Tower B unit 207 for sale, AED 2,550,000 (owner's asking price), in Talal's own units.
  const { rows: [u207] } = await q("select (data ? 'unitP4_B207') as d from settings where id = 'app'");
  if (u207 && !u207.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      await q("insert into listings (id, user_id, data) values ('l-b207sa', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "207", b: "4", tower: "B", deal: "sale", price: 2550000, floor: "2nd", status: "Ready",
        agent: "talal", date: new Date().toISOString().slice(0, 10),
        notes: "Tower B 207 for sale, owner asking AED 2,550,000. To add: bedrooms, size, view, furnishing, photos and owner details (in the app)." }]);
      await q(`update settings set data = data || '{"unitP4_B207": true}'::jsonb where id = 'app'`);
    }
  }
  // Once (24 Dec 2026): Talal: B207 is fully furnished.
  const { rows: [f207] } = await q("select (data ? 'talalB207furn') as d from settings where id = 'app'");
  if (f207 && !f207.d) {
    await q(`update listings set data = data || jsonb_build_object('furn', 'Fully furnished', 'notes', replace(coalesce(data->>'notes', ''), 'view, furnishing, photos', 'view, photos')), updated_at = now() where id = 'l-b207sa'`);
    await q(`update offers set data = data || '{"furn": "Fully furnished"}'::jsonb, updated_at = now() where id = 's-l-b207sa' or data->>'fromListing' = 'l-b207sa'`);
    await q(`update settings set data = data || '{"talalB207furn": true}'::jsonb where id = 'app'`);
  }
  // Once (24 Dec 2026): Talal: B207 is a 1 bed. The brochure's level 2 plan shows a studio at stack 07, so the
  // auto-filled studio plan and Plaza view come off (they belong to the brochure layout, not this unit).
  const { rows: [o207] } = await q("select (data ? 'talalB207oneBed') as d from settings where id = 'app'");
  if (o207 && !o207.d) {
    await q(`update listings set data = (data - 'plan' - 'view' - 'autoFilled') || jsonb_build_object('beds', '1', 'notes', replace(coalesce(data->>'notes', ''), 'To add: bedrooms, size, view,', '1 bed (the brochure shows a studio here; layout as the owner states). To add: size, view, floor plan,')), updated_at = now() where id = 'l-b207sa' and coalesce(data->'plan'->>'from', 'brochure') = 'brochure'`);
    await q(`update settings set data = data || '{"talalB207oneBed": true}'::jsonb where id = 'app'`);
  }
  // Once (24 Dec 2026): sizes checked against the brochures. Peninsula One 709 is 2 Bedroom Type TH:
  // 85.68 m2 = 922 sq ft total in the Peninsula One Tower brochure (was 927).
  const { rows: [s709] } = await q("select (data ? 'size709brochure') as d from settings where id = 'app'");
  if (s709 && !s709.d) {
    await q(`update offers set data = data || '{"size": 922}'::jsonb, updated_at = now() where data->>'b' = '1' and data->>'unit' = '709' and (data->>'size')::numeric = 927`);
    await q(`update listings set data = data || '{"size": 922}'::jsonb, updated_at = now() where data->>'b' = '1' and data->>'unit' = '709' and data->>'size' = '927'`);
    await q(`update settings set data = data || '{"size709brochure": true}'::jsonb where id = 'app'`);
  }
  // Once (25 Dec 2026): Kristina's Peninsula Four homes go into Talal's own listings. Listings only (no offer),
  // so they are not on the website; they show in his app and in his inventory. Not The Edge (not Peninsula).
  const { rows: [kr] } = await q("select (data ? 'kristinaToTalal') as d from settings where id = 'app'");
  if (kr && !kr.d) {
    const { rows: [tal] } = await q("select id from users where agent_key = 'talal' limit 1");
    if (tal) {
      const K = [["B", "707", "1", 2450000, "Corner", "Canal and city view", 832, 135000],
        ["B", "3309", "2", 4200000, "Middle", "Canal and city view", 1453, 235000],
        ["B", "4101", "1", 2500000, "Middle", "Full Burj Khalifa view", 832, 150000],
        ["A", "2302", "1", 2500000, "Corner", "Burj Khalifa and canal view", 861, 140000],
        ["A", "2701", "1", 2500000, "Middle", "Full Burj Khalifa view", 832, 150000],
        ["A", "3202", "1", 2600000, "Corner", "Burj Khalifa and canal view", 861, 150000],
        ["A", "3808", "2", 4050000, "Corner", "Burj Khalifa and canal view", 1436, 245000]];
      for (const [tw, unit, beds, price, pos, view, size, avgRent] of K) {
        const { rows: have } = await q(`select 1 from listings where data->>'b' = '4' and upper(coalesce(data->>'tower', '') || (data->>'unit')) = $1`, [tw + unit]);
        if (have.length) continue;
        await q("insert into listings (id, user_id, data) values ($1, $2, $3) on conflict (id) do nothing", ["l-kr-" + tw.toLowerCase() + unit, tal.id, {
          unit, b: "4", tower: tw, beds, deal: "sale", price, size, view, layoutPos: pos, avgRent, agent: "talal", fromAgent: "kristina", noWebsite: true,
          date: new Date().toISOString().slice(0, 10),
          notes: `From Kristina's list. ${tw}${unit} for sale, AED ${price.toLocaleString("en-US")}, ${size} sq ft, ${pos.toLowerCase()} unit; average rent about AED ${avgRent.toLocaleString("en-US")} a year. Not on the website.` }]);
      }
      // Kristina's sizes and views for the three Tower B homes Talal already has (prices left as they are).
      for (const [unit, size, view, avgRent] of [["2601", 832, "Full Burj Khalifa view", 150000], ["2701", 832, "Full Burj Khalifa view", 150000], ["2702", 861, "Burj Khalifa and canal view", 150000]]) {
        const set = `data || jsonb_build_object('size', coalesce(nullif(data->>'size', '')::numeric, ${size}), 'avgRent', ${avgRent}) || case when coalesce(data->>'view', '') = '' then jsonb_build_object('view', '${view}') else '{}'::jsonb end`;
        await q(`update listings set data = ${set}, updated_at = now() where data->>'b' = '4' and upper(coalesce(data->>'tower', '') || (data->>'unit')) in ('B${unit}', 'BB${unit}') and data->>'agent' = 'talal'`);
        await q(`update offers set data = data || jsonb_build_object('size', coalesce(nullif(data->>'size', '')::numeric, ${size})), updated_at = now() where data->>'b' = '4' and upper(coalesce(data->>'tower', '') || (data->>'unit')) in ('B${unit}', 'BB${unit}') and data->>'agent' = 'talal'`);
      }
    }
    await q(`update settings set data = data || '{"kristinaToTalal": true}'::jsonb where id = 'app'`);
  }
  // Once (25 Dec 2026): Peninsula One studio for sale, AED 1,150,000, 407 sq ft (Studio Type TC in the brochure), Talal's own.
  // Unit number to come. Listing only for now (not on the website until Talal says).
  const { rows: [p1st] } = await q("select (data ? 'talalP1studio') as d from settings where id = 'app'");
  if (p1st && !p1st.d) {
    const { rows: [tal] } = await q("select id from users where agent_key = 'talal' limit 1");
    if (tal) {
      const ph = [["bedroom", "Studio with a king bed"], ["bedroom-balcony", "Studio opening onto the balcony"], ["kitchen", "Fitted kitchen"], ["kitchen-side", "Kitchen with oven and gas hob"],
        ["entrance", "Entrance hall and kitchen"], ["bath", "Bathroom"], ["basin", "Bathroom basin"], ["bath-side", "Bathroom"], ["balcony", "Private balcony"], ["balcony-view", "Balcony view to the towers"], ["view", "View over the canal and Business Bay"]]
        .map(([k, c]) => ({ u: `/img/u1st-${k}.webp`, c, t: "p" }));
      await q("insert into listings (id, user_id, data) values ('l-p1st407', $1, $2) on conflict (id) do nothing", [tal.id, {
        unit: "", b: "1", beds: "0", deal: "sale", price: 1150000, size: 407, view: "Canal and city view", status: "Ready", layoutType: "Studio Type TC",
        agent: "talal", date: new Date().toISOString().slice(0, 10), photos: ph,
        notes: "Studio for sale, AED 1,150,000 (AED 2,826/sq ft). 407 sq ft, Studio Type TC. To add: unit number, furnishing and owner details (in the app)." }]);
    }
    await q(`update settings set data = data || '{"talalP1studio": true}'::jsonb where id = 'app'`);
  }
  // Once (25 Dec 2026): Talal: the Peninsula One studio (1,150,000) is fully furnished.
  const { rows: [f1st] } = await q("select (data ? 'talalP1studioFurn') as d from settings where id = 'app'");
  if (f1st && !f1st.d) {
    await q(`update listings set data = data || jsonb_build_object('furn', 'Fully furnished', 'notes', replace(coalesce(data->>'notes', ''), 'unit number, furnishing and', 'unit number and')), updated_at = now() where id = 'l-p1st407'`);
    await q(`update offers set data = data || '{"furn": "Fully furnished"}'::jsonb, updated_at = now() where data->>'fromListing' = 'l-p1st407'`);
    await q(`update settings set data = data || '{"talalP1studioFurn": true}'::jsonb where id = 'app'`);
  }
  // Once (24 Dec 2026): Talal's "1312" was a typo, the unit is 1213 (12th floor). Only the number and floor change.
  const { rows: [u1213] } = await q("select (data ? 'talal1312to1213') as d from settings where id = 'app'");
  if (u1213 && !u1213.d) {
    const fix = `data || '{"unit": "1213", "floor": "12th"}'::jsonb`;
    const { rows: ls } = await q(`select l.id from listings l join users u on u.id = l.user_id where u.agent_key = 'talal' and l.data->>'unit' = '1312' and l.data->>'b' = '3'`);
    for (const l of ls) {
      await q(`update listings set data = ${fix}, updated_at = now() where id = $1`, [l.id]);
      await q(`update offers set data = ${fix}, updated_at = now() where (id = 's-' || $1 or data->>'fromListing' = $1) and data->>'unit' = '1312'`, [l.id]);
    }
    await q(`update settings set data = data || '{"talal1312to1213": true}'::jsonb where id = 'app'`);
  }
  // Once (24 Dec 2026): Talal confirmed 1213 is a 2 bed (2 Bed Type C, corner, canal view on the floor plan).
  const { rows: [b1213] } = await q("select (data ? 'talal1213twoBed') as d from settings where id = 'app'");
  if (b1213 && !b1213.d) {
    const fix = `data || '{"beds": "2", "view": "Dubai Canal"}'::jsonb`;
    const { rows: ls } = await q(`select l.id from listings l join users u on u.id = l.user_id where u.agent_key = 'talal' and l.data->>'unit' = '1213' and l.data->>'b' = '3'`);
    for (const l of ls) {
      await q(`update listings set data = ${fix} || jsonb_build_object('notes', replace(coalesce(data->>'notes', ''), '1 bed for rent', '2 bed for rent')), updated_at = now() where id = $1`, [l.id]);
      await q(`update offers set data = ${fix}, updated_at = now() where (id = 's-' || $1 or data->>'fromListing' = $1) and data->>'unit' = '1213'`, [l.id]);
    }
    await q(`update settings set data = data || '{"talal1213twoBed": true}'::jsonb where id = 'app'`);
  }
  // Once (24 Dec 2026): Talal takes over Derya's and Magdalena's homes that are still available (not rented or sold).
  // Their name is kept in fromAgent; rented and sold homes stay with them so their past deals still count.
  const { rows: [toTalal] } = await q("select (data ? 'dmToTalal') as d from settings where id = 'app'");
  if (toTalal && !toTalal.d) {
    const { rows: [t] } = await q("select id from users where agent_key = 'talal'");
    if (t) {
      const open = `coalesce(data->>'avail', '') not in ('Rented', 'Sold')`;
      const { rows: ls } = await q(`select l.id, u.agent_key from listings l join users u on u.id = l.user_id
        where u.agent_key in ('derya', 'magdalena') and coalesce(l.data->>'avail', '') not in ('Rented', 'Sold')`);
      for (const l of ls) {
        await q(`update listings set user_id = $1, data = data || jsonb_build_object('agent', 'talal', 'fromAgent', $2::text), updated_at = now() where id = $3`, [t.id, l.agent_key, l.id]);
        await q(`update offers set data = data || jsonb_build_object('agent', 'talal', 'fromAgent', $1::text), updated_at = now() where data->>'fromListing' = $2`, [l.agent_key, l.id]);
      }
      await q(`update offers set data = data || jsonb_build_object('agent', 'talal', 'fromAgent', data->>'agent'), updated_at = now()
        where data->>'agent' in ('derya', 'magdalena') and ${open}`);
      await q(`update settings set data = data || '{"dmToTalal": true}'::jsonb where id = 'app'`);
    }
  }
  // Once (23 Dec 2026): Talal's 3101 is also for sale at AED 3,500,000. Like the app's "Sale & rent", it becomes a second
  // listing (for sale) with the same details, photos and video, shared to the website like the rent one.
  const { rows: [s3101] } = await q("select (data ? 'talal3101sale') as d from settings where id = 'app'");
  if (s3101 && !s3101.d) {
    const { rows: [r] } = await q("select user_id, data from listings where id = 'l-h1qk7d'");
    if (r) {
      const lid = "l-h1qk7s", oid = "s-" + lid, beds = parseInt(r.data.beds, 10) || 0;
      const { sharedOffer, shareTo, cheques, avail, ...base } = r.data;
      const d = { ...base, deal: "sale", price: 3500000, shareTo: "all", sharedOffer: oid,
        notes: "3101 for sale, AED 3,500,000. Also for rent at AED 220,000 a year (its own listing)." };
      await q("insert into listings (id, user_id, data) values ($1, $2, $3) on conflict (id) do nothing", [lid, r.user_id, d]);
      await q(`insert into offers (id, data, updated_at) values ($1, $2, now()) on conflict (id) do nothing`, [oid, {
        b: 3, beds, deal: "sale", title: `${["Studio", "1 bed", "2 bed", "3 bed"][beds]}, ${d.floor} floor`,
        price: 3500000, rent: null, size: Number(d.size) || null,
        floor: d.floor, view: d.view || "On request", furn: d.furn || "—", baths: "—", status: "Ready", avail: "Available", agent: "talal",
        photos: Array.isArray(d.photos) ? d.photos.map(p => ({ u: p.u, c: p.c, t: "p" })) : undefined, video: d.video || undefined,
        teamOnly: false, fromListing: lid, src: "Shared by the listing agent" }]);
    }
    await q(`update settings set data = data || '{"talal3101sale": true}'::jsonb where id = 'app'`);
  }
  // Once (22 Dec 2026): Talal's Peninsula Three 619 for rent goes to AED 170,000 a year.
  const { rows: [r619] } = await q("select (data ? 'talal619_170') as d from settings where id = 'app'");
  if (r619 && !r619.d) {
    const note = `case when data ? 'notes' then jsonb_build_object('notes', replace(data->>'notes', 'AED 172,000', 'AED 170,000')) else '{}'::jsonb end`;
    await q(`update listings set data = data || jsonb_build_object('price', 170000) || ${note} where id = 'l-i6n9rq'`);
    await q(`update offers set data = data || jsonb_build_object('rent', 170000) || ${note} where id = 's-l-i6n9rq' or data->>'fromListing' = 'l-i6n9rq'`);
    await q(`update settings set data = data || '{"talal619_170": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal's 2 photos belong to 619, not 1312. Take them off 1312 (if an earlier version put them there)
  // and put them first on 619's listing and its website offer.
  const { rows: [ph619] } = await q("select (data ? 'talal619Photos2') as d from settings where id = 'app'");
  if (ph619 && !ph619.d) {
    await q(`update listings set data = (data - 'photos' - 'furn') || '{"notes": "1 bed for rent, AED 170,000 a year in 4 cheques. To add: photos, size, furnishing and owner details (in the app)."}'::jsonb
             where id = 'l-p8vw3k' and data->'photos' @> '[{"u": "/img/u3p8vw-living-canal.webp"}]'::jsonb`);
    const add = JSON.stringify([["living-canal", "Living and dining room with balcony and canal view"], ["room-canal", "Second room with floor-to-ceiling windows over the canal"]]
      .map(([k, c]) => ({ u: `/img/u3p8vw-${k}.webp`, c, t: "p" })));
    const put = `data || jsonb_build_object('photos', $1::jsonb || coalesce(data->'photos', '[]'::jsonb))`;
    const fresh = `not coalesce(data->'photos', '[]'::jsonb) @> '[{"u": "/img/u3p8vw-living-canal.webp"}]'::jsonb`;
    await q(`update listings set data = ${put} where id = 'l-i6n9rq' and ${fresh}`, [add]);
    await q(`update offers set data = ${put} where (id = 's-l-i6n9rq' or data->>'fromListing' = 'l-i6n9rq') and ${fresh}`, [add]);
    await q(`update settings set data = data || '{"talal619Photos2": true}'::jsonb where id = 'app'`);
  }
  // Once (21 Dec 2026): Talal corrected 1312: AED 180,000 a year in 2 cheques, fully furnished.
  const { rows: [fix1312] } = await q("select (data ? 'talal1312Fix') as d from settings where id = 'app'");
  if (fix1312 && !fix1312.d) {
    const fix = `data || '{"price": 180000, "cheques": "2", "furn": "Fully furnished", "notes": "1 bed for rent, AED 180,000 a year in 2 cheques, fully furnished. To add: photos, size and owner details (in the app)."}'::jsonb`;
    await q(`update listings set data = ${fix} where id = 'l-p8vw3k'`);
    await q(`update offers set data = (${fix}) - 'notes' where id = 's-l-p8vw3k' or data->>'fromListing' = 'l-p8vw3k'`);
    await q(`update settings set data = data || '{"talal1312Fix": true}'::jsonb where id = 'app'`);
  }
  // 609 stays for sale on the website (only its rent offer was rented). Undo the hide if an earlier version ran it.
  await q(`update offers set data = (data - 'offSite') || '{"teamOnly": false}'::jsonb where id = 'p3-studio-pv' and data->>'offSite' = 'Rented (Talal, 21 Dec 2026)'`);
  // Once: Peninsula Three unit 3018 for sale, AED 2,750,000, in Talal's own units, with his walkthrough video (14 Dec 2026).
  // The owner's name and number stay with Talal (and the CEO). Type and plan come from the brochure (auto-fill).
  const { rows: [u3018] } = await q("select (data ? 'unitP3_3018') as d from settings where id = 'app'");
  if (u3018 && !u3018.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      const ph = [["living", "Living room with balcony"], ["kitchen", "Open kitchen"], ["bedroom", "Bedroom"], ["canal-view", "Floor-to-ceiling view over the Dubai Canal"], ["bedroom-view", "Bedroom with canal view"], ["bath", "Bathroom"]].map(([k, c]) => ({ u: `/img/u3w6-${k}.webp`, c, t: "p" }));
      await q("insert into listings (id, user_id, data) values ('l-w6hz3n', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "3018", b: "3", beds: "2", deal: "sale", price: 2750000, floor: "30th", view: "Dubai Canal", status: "Ready", furn: "Unfurnished",
        owner: "Irina", phone: "050 309 6043", agent: "talal", date: new Date().toISOString().slice(0, 10),
        video: "/video/p3-w6hz3n.mp4", photos: ph,
        notes: "2 bed for sale, AED 2,750,000. Owner: Irina (050 309 6043). Empty in the video, canal view. Photos are stills from Talal's walkthrough video." }]);
      await q(`update settings set data = data || '{"unitP3_3018": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 4401 for sale, AED 3,500,000, a premium unit in Talal's own units (15 Dec 2026).
  // The owner's name and number stay with Talal (and the CEO). Photos are brochure images until real ones come in.
  const { rows: [u4401] } = await q("select (data ? 'unitP3_4401') as d from settings where id = 'app'");
  if (u4401 && !u4401.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      const ph = [["living", "Living room (brochure image)"], ["dining", "Living and dining (brochure image)"], ["bedroom", "Bedroom with Burj Khalifa view (brochure image)"], ["kitchen", "Kitchen (brochure image)"], ["bath", "Bathroom (brochure image)"], ["pooldeck", "Pool deck on the canal (brochure image)"], ["canal-sunset", "Peninsula on the Dubai Canal at sunset (brochure image)"], ["skyline-night", "The canal and skyline at night (brochure image)"], ["aerial", "The Peninsula from above (brochure image)"]].map(([k, c]) => ({ u: `/img/u4k-${k}.webp`, c, t: "p" }));
      await q("insert into listings (id, user_id, data) values ('l-k4pz9e', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "4401", b: "3", beds: "2", deal: "sale", price: 3500000, floor: "44th", view: "Canal & skyline", status: "Ready",
        owner: "Abdullah", phone: "+971 56 622 6226", agent: "talal", date: new Date().toISOString().slice(0, 10), photos: ph,
        shareNote: "Premium 2 bedroom on a high floor of Peninsula Three, with canal and skyline views.",
        notes: "Premium unit. 2 bed for sale, AED 3,500,000. Owner: Abdullah (+971 56 622 6226). Photos are brochure images: swap in real photos when you have them." }]);
      await q(`update settings set data = data || '{"unitP3_4401": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Four Tower B unit 1808 for sale, AED 2,400,000, in Talal's own units, with the photos from his offer PDF (15 Dec 2026).
  // 1 bed Type A, 832 sq ft, direct canal view, brand new and unfurnished, 1 parking. The owner stays with Talal (and the CEO).
  const { rows: [u1808] } = await q("select (data ? 'unitP4_B1808') as d from settings where id = 'app'");
  if (u1808 && !u1808.d && process.env.ADMIN_EMAIL) {
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    if (adm) {
      const ph = [["living", "Living room with canal view"], ["canal-view", "Direct view across the Dubai Canal"], ["balcony", "Private balcony over the canal"], ["living-balcony", "Living room opening onto the balcony"], ["kitchen", "Fitted kitchen"], ["living-kitchen", "Open living, dining and kitchen"], ["bedroom", "Bedroom with full-height canal window"], ["bedroom-wardrobe", "Bedroom with built-in wardrobes"], ["wardrobe", "Built-in wardrobes"], ["shower", "Walk-in shower"], ["bath", "Guest powder room"], ["balcony-view", "Balcony view to the skyline"]].map(([k, c]) => ({ u: `/img/u4b8-${k}.webp`, c, t: "p" }));
      await q("insert into listings (id, user_id, data) values ('l-b8qm2t', $1, $2) on conflict (id) do nothing", [adm.id, {
        unit: "1808", b: "4", tower: "B", beds: "1", deal: "sale", price: 2400000, size: 832, floor: "18th", view: "Direct canal view", status: "Ready", furn: "Unfurnished",
        owner: "Alexander", phone: "056 238 7404", agent: "talal", date: new Date().toISOString().slice(0, 10), photos: ph,
        shareNote: "Brand-new 1 bedroom with a private balcony looking straight across the Dubai Canal. Ready to move in, with 1 parking space.",
        notes: "1 bed Type A for sale, AED 2,400,000 (AED 2,885/sq ft). 832 sq ft, brand new, unfurnished, 1 parking. Owner: Alexander (056 238 7404). From Talal's offer PDF." }]);
      await q(`update settings set data = data || '{"unitP4_B1808": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Peninsula Three unit 3509, Giulia's studio for rent, AED 85,000 in 1 cheque, unfurnished, free from 12 Feb 2027 (15 Dec 2026).
  // Saved in Giulia's own units (the admin's if her account isn't found). Photos from Talal: the unit, the views and the building.
  const { rows: [u3509] } = await q("select (data ? 'unitP3_3509') as d from settings where id = 'app'");
  if (u3509 && !u3509.d && process.env.ADMIN_EMAIL) {
    const { rows: [gi] } = await q("select id from users where agent_key = 'giulia' and role in ('agent', 'admin') order by (role = 'agent') desc, created_at limit 1");
    const { rows: [adm] } = await q("select id from users where lower(email) = lower($1)", [process.env.ADMIN_EMAIL.trim()]);
    const owner = gi || adm;
    if (owner) {
      const ph = [["living", "Studio living space"], ["living-wardrobe", "Living space with built-in wardrobe"], ["kitchen", "Fitted kitchen"], ["entrance", "Entrance and kitchen"], ["shower", "Bathroom with walk-in shower"], ["burj-view", "View to Burj Khalifa"], ["canal-view", "View over the Dubai Canal"], ["aerial-view", "View down to the pools and the canal"], ["lobby", "Building lobby"], ["studio-gym", "Residents' fitness studio"]].map(([k, c]) => ({ u: `/img/u3g9-${k}.webp`, c, t: "p" }));
      await q("insert into listings (id, user_id, data) values ('l-g9st4v', $1, $2) on conflict (id) do nothing", [owner.id, {
        unit: "3509", b: "3", beds: "0", deal: "rent", price: 85000, cheques: "1", floor: "35th", status: "Ready", furn: "Unfurnished",
        availableFrom: "2027-02-12", agent: "giulia", date: new Date().toISOString().slice(0, 10), photos: ph,
        notes: "Studio for rent, AED 85,000 a year in 1 cheque, unfurnished, available from 12 Feb 2027. Added by Talal for Giulia. Owner details to add." }]);
      await q(`update settings set data = data || '{"unitP3_3509": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: Blendjana's new number (Talal, 15 Dec 2026). The contact clients and the website see; her login stays as it is.
  await q(`update settings set data = jsonb_set(data, '{agents,blendjana,phone}', '"+971 50 278 6676"'::jsonb) || '{"blendjanaPhone2": true}'::jsonb
    where id = 'app' and data->'agents' ? 'blendjana' and not (data ? 'blendjanaPhone2')`);
  // Talal set the size of Peninsula Three 3018 at 1,000 sq ft (15 Dec 2026). Only fills it while the size is empty.
  await q(`update listings set data = data || '{"size": 1000}'::jsonb where id = 'l-w6hz3n' and coalesce(data->>'size', '') = ''`);
  await q(`update offers set data = data || '{"size": 1000}'::jsonb where id = 's-l-w6hz3n' and coalesce(data->>'size', '') = ''`);
  // Once: Talal sent the owner and the photos of that duplex (14 Dec 2026). Only fills a home that has no photos yet.
  {
    const ph = JSON.stringify([["living", "Double-height living room"], ["open-plan", "Open-plan living, dining and kitchen"], ["kitchen", "Kitchen with marble island"], ["living-kitchen", "Living area and kitchen"], ["living-tv", "Living room"], ["stairs-living", "Living room and stairs to the upper floor"], ["stairs", "Marble staircase"], ["bedroom", "Bedroom"], ["bedroom-lounge", "Bedroom lounge with floor-to-ceiling windows"], ["bedroom-sofa", "Bedroom sitting area"], ["bedroom-tv", "Bedroom desk and TV wall"], ["wardrobe", "Glass wardrobe"], ["coffee-bar", "Coffee corner"], ["art", "Living room detail"], ["pool", "Infinity pool over the canal"], ["building", "Peninsula Five on the Dubai Canal"]].map(([k, c]) => ({ u: `/img/u5dx-${k}.webp`, c, t: "p" })));
    const where = `id in ('l-d5x8kn', 's-l-d5x8kn') and jsonb_array_length(coalesce(data->'photos', '[]'::jsonb)) = 0 and not exists (select 1 from settings where id = 'app' and data ? 'u5dxph')`;
    const r1 = await q(`update listings set data = data || jsonb_build_object('photos', $1::jsonb, 'owner', 'Charbal', 'phone', '050 505 4084', 'furn', 'Fully furnished',
      'notes', '3 bed duplex with canal view for rent, AED 850,000 a year. Owner: Charbal (050 505 4084). To add: unit number and size.') where ${where}`, [ph]);
    const r2 = await q(`update offers set data = data || jsonb_build_object('photos', $1::jsonb, 'furn', 'Fully furnished') where ${where}`, [ph]);
    if ((r1.rowCount || 0) + (r2.rowCount || 0) > 0) await q(`update settings set data = data || '{"u5dxph": true}'::jsonb where id = 'app'`);
  }
  // Once: Talal sent the real photos of that home (14 Dec 2026). Only fills a home that has no photos yet.
  {
    const ph = JSON.stringify([["balcony-burj", "Balcony with Burj Khalifa and canal view"], ["living-balcony", "Living room opening onto the balcony"], ["open-plan", "Open-plan living, dining and kitchen"], ["living-kitchen", "Living area and kitchen"], ["living-tv", "Living room"], ["sofa", "Lounge corner"], ["tv-unit", "TV wall"], ["kitchen", "Fitted kitchen"], ["laundry", "Washing machine and oven"], ["dishwasher", "Built-in dishwasher"], ["bath", "Bathroom with walk-in shower"], ["bath-wide", "Bathroom"], ["balcony-city", "Balcony with city view"], ["canal-view", "View over the canal, pool and Burj Khalifa"], ["garden-view", "View over the gardens"]].map(([k, c]) => ({ u: `/img/u7rq-${k}.webp`, c, t: "p" })));
    const where = `id in ('l-r7m3wq', 's-l-r7m3wq') and jsonb_array_length(coalesce(data->'photos', '[]'::jsonb)) = 0 and not exists (select 1 from settings where id = 'app' and data ? 'u7rqph')`;
    const r1 = await q(`update listings set data = (data || jsonb_build_object('photos', $1::jsonb)) - 'notes' || jsonb_build_object('notes', '1 bed for rent, AED 120,000 a year, available from 25 Dec 2026. Owner: Kos (055 583 7552).') where ${where}`, [ph]);
    const r2 = await q(`update offers set data = data || jsonb_build_object('photos', $1::jsonb) where ${where}`, [ph]);
    if ((r1.rowCount || 0) + (r2.rowCount || 0) > 0) await q(`update settings set data = data || '{"u7rqph": true}'::jsonb where id = 'app'`);
  }
  // Once: Talal confirmed unit 2107 is a live listing for rent, AED 130,000 a year, fully furnished.
  const { rows: [p3r] } = await q("select (data ? 'unitP3_2107rent') as d from settings where id = 'app'");
  if (p3r && !p3r.d) {
    const { rows: [l] } = await q("select data from listings where id = 'l-k4vtr2'");
    if (l) {
      const d = { ...l.data, deal: "rent", price: 130000, furn: "Fully furnished", future: false, cheques: "Flexible",
        notes: "1 Bedroom Type E2, city side (not canal). For rent, fully furnished, flexible cheques. Furnished Burj-view 1 beds are listed at AED 120,000 to 130,000 a year. Owner abroad (Italy): WhatsApp in English or Italian. Source: Business Bay 2026 list." };
      for (const k of ["remindAt", "remindNote", "availableFrom"]) delete d[k];
      await q("update listings set data = $1, updated_at = now() where id = 'l-k4vtr2'", [d]);
      await q(`update settings set data = data || '{"unitP3_2107rent": true}'::jsonb where id = 'app'`);
    }
  }
  // Once: unit 2107 shared as an offer for everyone (clients and external agents too). Like "Share as an offer" in My units:
  // the offer carries no unit number, owner or notes, and outsiders see a floor band.
  const { rows: [p3s] } = await q("select (data ? 'unitP3_2107shared') as d from settings where id = 'app'");
  // Once: each agent's buildings (their stock shows these first). Talal: Peninsula Three; Giulia: One and Two;
  // Blendjana: Four; Liubov: Five and the duplexes. Kept in the agent list, so the admin can change them.
  await q(`update settings set data = jsonb_set(jsonb_set(jsonb_set(jsonb_set(data,
      '{agents,talal,focus}', '[3]'), '{agents,giulia,focus}', '[1,2]'), '{agents,blendjana,focus}', '[4]'), '{agents,love,focus}', '[5,"duplex"]') || '{"agentFocusSet": true}'::jsonb
    where id = 'app' and not (data ? 'agentFocusSet') and data->'agents' ? 'talal' and data->'agents' ? 'giulia' and data->'agents' ? 'blendjana' and data->'agents' ? 'love'`);
  // Once: the 7 Peninsula Three offers priced from the market flyers aren't in the team report under any agent.
  // They stay under Talal as the contact, marked so the admin picks the agent who really listed each one.
  await q(`update offers set data = data || '{"needsAgent": true}'::jsonb
    where id in ('p3-studio-410','p3-studio-425-sale','p3-studio-69','p3-1bed-685-sale','p3-1bed-685-rent','p3-2bed-945','p3-2bed-925-rent')
      and coalesce(data->>'agent','talal') = 'talal' and not exists (select 1 from settings where id = 'app' and data ? 'marketOffersFlagged')`);
  await q(`update settings set data = data || '{"marketOffersFlagged": true}'::jsonb where id = 'app'`);
  // Once: Talal asked (21 Dec 2026) to take the 7 old flyer homes out of his inventory. They are not deleted:
  // they lose his name (kept in fromAgent), stay hidden from the website, and wait for the admin to pick an agent.
  await q(`update offers set data = (data - 'agent') || '{"fromAgent": "talal", "needsAgent": true, "teamOnly": true}'::jsonb
    where id in ('p3-studio-410','p3-studio-425-sale','p3-studio-69','p3-1bed-685-sale','p3-1bed-685-rent','p3-2bed-945','p3-2bed-925-rent')
      and data->>'agent' = 'talal' and not exists (select 1 from settings where id = 'app' and data ? 'talalFlyerOut')`);
  await q(`update settings set data = data || '{"talalFlyerOut": true}'::jsonb where id = 'app'`);
  // Once: Giulia's Peninsula Three corner 2 bed (1,011 sq ft, AED 3,100,000) waits for the admin's price approval.
  // Until it is approved only the team sees it; approving puts it back on the website.
  await q(`update offers set data = data || jsonb_build_object('teamOnly', true, 'pricePending', true, 'wasTeamOnly', coalesce(data->'teamOnly', 'false'::jsonb),
      'priceReview', jsonb_build_object('status', 'pending', 'cat', 'other', 'reason', 'Moved to approvals by Talal: check the price of AED 3,100,000 before it goes online.', 'by', 'Giulia', 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'price', 3100000))
    where id = 'p3-2bed-1011' and not exists (select 1 from settings where id = 'app' and data ? 'giulia1011Review')`);
  await q(`update settings set data = data || '{"giulia1011Review": true}'::jsonb where id = 'app'`);
  // Once: unit numbers and floors from Talal's private inventory sheet (28 Nov 2026), on each agent's home.
  // Rows marked TBC (or with two or three possible units) stay empty for the agent to fill.
  const { rows: [inv] } = await q("select (data ? 'inventory28Nov') as d from settings where id = 'app'");
  if (inv && !inv.d) {
    const SET = {
      "p1-2bed-927": { unit: "709", floor: "7th" }, "p2-2bed-949": { unit: "2405", floor: "24th" },
      "p3-studio-pv": { unit: "609", floor: "6th" }, "p3-studio-pd": { unit: "3303", floor: "33rd" },
      "p3-2bed-1011": { unit: "4411", floor: "44th" }, "p4-studio-100": { unit: "606", tower: "B", floor: "6th" },
      "p4-2bed-1453": { unit: "3909", tower: "A", floor: "39th" }, "p4-1bed-861": { tower: "A" },
      "p5-studio-120": { unit: "2803", floor: "28th" }, "p5-2bed-1307": { unit: "1410", floor: "14th" }
    };
    for (const [id, v] of Object.entries(SET)) await q("update offers set data = data || $2::jsonb where id = $1", [id, JSON.stringify(v)]);
    // Giulia's studio 803 in Peninsula Three, in the sheet but not on the website yet.
    await q(`insert into offers (id, data, updated_at) values ('p3-studio-gc', $1, now()) on conflict (id) do nothing`, [{
      b: 3, beds: 0, deal: "both", title: "Studio, 8th floor", price: 1200000, rent: 78000, size: 415, floor: "8th", unit: "803", view: "On request",
      furn: "Fully fitted", baths: 1, status: "Ready", avail: "Available", agent: "giulia", cheques: "On request", hl: "", src: "Talal's inventory, 28 Nov 2026" }]);
    await q(`update settings set data = data || '{"inventory28Nov": true}'::jsonb where id = 'app'`);
  }
  // Once: owner file for Peninsula Five unit 1410 (29 Nov 2026). Fills only empty fields; owner details stay with the listing agent and admin.
  await q(`update offers set data = data
      || jsonb_strip_nulls(jsonb_build_object(
        'owner', case when coalesce(data->>'owner', '') = '' then 'Tommaso Andreozzi' end,
        'ownerPhone', case when coalesce(data->>'ownerPhone', '') = '' then '+971 55 309 2161' end,
        'ownerNote', case when coalesce(data->>'ownerNote', '') = '' then 'Owner file 29 Nov: UAE WhatsApp, open in English, offer Italian. Same-layout DLD sales AED 4.05M (Jan 2026) and 4.058M (Dec 2025); market 4.05M-4.2M. Aim to agree AED 4.2M. Confirm vacant/tenanted, parking, service charges, keys. Close: Form A exclusive.' end,
        'view', case when coalesce(data->>'view', '') in ('', 'On request') then 'Full canal & skyline' end,
        'furn', case when coalesce(data->>'furn', '') = '' then 'Fully furnished' end))
    where id = 'p5-2bed-1307' and not exists (select 1 from settings where id = 'app' and data ? 'owner1410')`);
  await q(`update settings set data = data || '{"owner1410": true}'::jsonb where id = 'app'`);
  // Once: Talal (1 Dec 2026): real photos for Peninsula Three unit 1002 (Giulia's), in place of the developer renders.
  // The flag is only set once a home with that number was found, so it still runs when the data is restored later.
  {
    const ph = JSON.stringify([["living", "Living room with balcony and city view"], ["living-kitchen", "Living area and open kitchen"], ["kitchen", "Kitchen"], ["bedroom", "Bedroom with built-in wardrobe"], ["bath", "Bathroom"], ["pool-view", "Balcony view over the pool and the canal"], ["burj-view", "Balcony view to Burj Khalifa"], ["pool-deck", "Pool deck on the canal"]].map(([k, c]) => ({ u: `/img/u9k-${k}.webp`, c, t: "p" })));
    const where = `coalesce(data->>'b', '') = '3' and regexp_replace(lower(coalesce(data->>'unit', '')), '[^0-9]', '', 'g') = '1002' and not exists (select 1 from settings where id = 'app' and data ? 'u1002ph')`;
    const r1 = await q(`update listings set data = data || jsonb_build_object('photos', $1::jsonb) where ${where}`, [ph]);
    const r2 = await q(`update offers set data = data || jsonb_build_object('photos', $1::jsonb) where ${where}`, [ph]);
    if ((r1.rowCount || 0) + (r2.rowCount || 0) > 0) await q(`update settings set data = data || '{"u1002ph": true}'::jsonb where id = 'app'`);
  }
  // The furnished Tower B studio in Peninsula Four is unit B-606 (door sign photo, 29 Nov 2026). Undoes an earlier change to 609.
  await q(`update offers set data = data || '{"unit": "606", "tower": "B", "floor": "6th"}'::jsonb
    where id = 'p4-studio-100' and coalesce(data->>'unit', '') in ('', '609')`);
  // Once: real walkthrough video of Peninsula Five unit 1410 (Talal, 29 Nov 2026), served from /video.
  await q(`update offers set data = data || '{"video": "/video/p5-tm8q.mp4"}'::jsonb
    where id = 'p5-2bed-1307' and coalesce(data->>'video', '') = '' and not exists (select 1 from settings where id = 'app' and data ? 'p5v1410')`);
  await q(`update settings set data = data || '{"p5v1410": true}'::jsonb where id = 'app'`);
  // Real walkthrough video of Peninsula Three unit 2107 (Talal, 11 Dec 2026), on the listing and its shared offer.
  await q(`update listings set data = data || '{"video": "/video/p3-k4vtr2.mp4"}'::jsonb where id = 'l-k4vtr2' and coalesce(data->>'video', '') = ''`);
  await q(`update offers set data = data || '{"video": "/video/p3-k4vtr2.mp4"}'::jsonb where (id = 's-l-k4vtr2' or data->>'fromListing' = 'l-k4vtr2') and coalesce(data->>'video', '') = ''`);
  // Real walkthrough video of the Peninsula Three studio on the 6th floor (Talal, 29 Nov 2026).
  await q(`update offers set data = data || '{"video": "/video/p3-studio-pool.mp4"}'::jsonb where id = 'p3-studio-pv' and coalesce(data->>'video', '') = ''`);
  // Local numbers never start with "+0": "+050…" becomes "050…" on the owners' phones and the contacts list.
  await q(`update offers set data = jsonb_set(data, '{ownerPhone}', to_jsonb(regexp_replace(data->>'ownerPhone', '^\\+\\s*(?=0)', ''))) where data->>'ownerPhone' ~ '^\\+\\s*0'`);
  await q(`update listings set data = jsonb_set(data, '{phone}', to_jsonb(regexp_replace(data->>'phone', '^\\+\\s*(?=0)', ''))) where data->>'phone' ~ '^\\+\\s*0'`);
  await q(`update contacts set phones = (select array_agg(regexp_replace(p, '^\\+\\s*(?=0)', '')) from unnest(phones) p) where exists (select 1 from unnest(phones) p where p ~ '^\\+\\s*0')`);
  // Each agent's own units are listed under that agent (a unit saved before the agent's account was linked could carry
  // another agent's name, the first in the list). Units the admin or the CEO added keep the agent they chose.
  await q(`update listings l set data = l.data || jsonb_build_object('agent', u.agent_key) from users u
    where u.id = l.user_id and u.role = 'agent' and coalesce(u.agent_key, '') <> '' and coalesce(l.data->>'agent', '') <> u.agent_key`);
  await q(`update offers o set data = o.data || jsonb_build_object('agent', l.data->>'agent') from listings l
    where o.data->>'fromListing' = l.id and coalesce(l.data->>'agent', '') <> '' and coalesce(o.data->>'agent', '') <> l.data->>'agent'`);
  if (p3s && !p3s.d) {
    const { rows: [l] } = await q("select data from listings where id = 'l-k4vtr2'");
    if (l) {
      const note = "A full Burj Khalifa view from a fully furnished 1 bedroom, the Type E2 layout, one of the most wanted 1 beds in the tower. Ready to move in, flexible cheques.";
      const d = { ...l.data, shareTo: "all", shareNote: note, sharedOffer: "s-l-k4vtr2" };
      await q("update listings set data = $1, updated_at = now() where id = 'l-k4vtr2'", [d]);
      await q(`insert into offers (id, data, updated_at) values ('s-l-k4vtr2', $1, now()) on conflict (id) do nothing`, [{
        b: 3, beds: 1, deal: "rent", title: "1 bed, 21st floor", price: null, rent: Number(d.price) || 130000, size: 695, floor: "21st",
        view: d.view || "Skyline & full Burj Khalifa", furn: "Fully furnished", baths: "—", status: "Ready", avail: "Available", agent: "talal", cheques: "Flexible",
        hl: note, teamOnly: false, fromListing: "l-k4vtr2", src: "Shared by the listing agent" }]);
      await q(`update settings set data = data || '{"unitP3_2107shared": true}'::jsonb where id = 'app'`);
    }
  }
  // Tower A / B: units whose floor says "· Tower A" get it as its own field (the floor keeps just the floor).
  for (const t of ["offers", "listings"])
    await q(`update ${t} set data = data || jsonb_build_object('tower', upper(substring(lower(data->>'floor') from 'tower\\s*([ab])\\M')),
               'floor', btrim(regexp_replace(data->>'floor', '\\s*[·,-]?\\s*tower\\s*[ab]\\M', '', 'i')))
             where not (data ? 'tower') and data->>'floor' ~* 'tower\\s*[ab]\\M'`);
  // Only Peninsula Four has two towers: a tower set on another building is removed.
  for (const t of ["offers", "listings"]) await q(`update ${t} set data = data - 'tower' where data ? 'tower' and coalesce(data->>'b', '') <> '4'`);
  // Peninsula One's podium homes are simplexes.
  await q(`update offers set data = data || '{"layout": "simplex"}'::jsonb where data->>'b' = '1' and data->>'floor' ilike '%podium%' and not (data ? 'layout')`);
  // Love is Liubov: the agent's name on the offers, the team page and her account (the key stays "love").
  await q(`update settings set data = jsonb_set(data, '{agents,love,name}', '"Liubov"') where id = 'app' and data->'agents'->'love'->>'name' = 'Love'`);
  // Talal (2 Dec 2026): Mr Munir's (CEO) WhatsApp number, for "Send to Mr Munir" on each unit. Kept as typed (050 numbers, no +).
  await q(`update users set phone = '0505059919' where role = 'ceo' and coalesce(phone, '') = ''`);
  // Once: Talal (1 Dec 2026) chose Giulia's new photo. Drop any older photo saved on her profile so the new one shows everywhere.
  await q(`update settings set data = (data #- '{agents,giulia,photo}') || '{"giuliaPhoto3": true}'::jsonb where id = 'app' and not (data ? 'giuliaPhoto3')`);
  // Once: Magdalena joins the team (3 Dec 2026), with her photo and WhatsApp number.
  await q(`update settings set data = jsonb_set(data, '{agents,magdalena}', '{"name":"Magdalena","phone":"+971 55 237 5805"}'::jsonb) || '{"agentMagdalena": true}'::jsonb
    where id = 'app' and not (data ? 'agentMagdalena') and not (data->'agents' ? 'magdalena')`);
  await q(`update settings set data = data || '{"agentMagdalena": true}'::jsonb where id = 'app' and not (data ? 'agentMagdalena')`);
  // Once: Vanessa joins the team (4 Dec 2026), with her photo and WhatsApp number.
  await q(`update settings set data = jsonb_set(data, '{agents,vanessa}', '{"name":"Vanessa","phone":"+49 176 89813614"}'::jsonb) || '{"agentVanessa": true}'::jsonb
    where id = 'app' and not (data ? 'agentVanessa') and not (data->'agents' ? 'vanessa')`);
  await q(`update settings set data = data || '{"agentVanessa": true}'::jsonb where id = 'app' and not (data ? 'agentVanessa')`);
  // Once: Magdalena's team account, ready to sign in (Talal asked for it, 3 Dec 2026). Only the password's scrypt hash is stored;
  // she can change it with "Forgot password" or the admin's reset link. Skipped if she already has an account.
  await q(`insert into users (email, name, pass_hash, role, status, email_verified, phone, agent_key)
    select 'magdalena@peninsulastars.com', 'Magdalena', $1, 'agent', 'active', true, '+971 55 237 5805', 'magdalena'
    where not exists (select 1 from users where agent_key = 'magdalena' or lower(email) = 'magdalena@peninsulastars.com')
      and not exists (select 1 from settings where id = 'app' and data ? 'magdalenaAccount')`, ["scrypt$16384$Td+eYmSzFmXkBpf7WqCReQ==$lato+6IGD8pCXMJ3F5nrhEhVfj1x4auZxEzbFvDKBg9xhHkVl6mjE+6rUy23qIseOCmY6fuGxrCzhvEx2TBuFA=="]);
  await q(`update settings set data = data || '{"magdalenaAccount": true}'::jsonb where id = 'app'`);
  // Once: Viktoria joins the team (8 Dec 2026), with her WhatsApp number (her photo comes later), and her team account,
  // ready to sign in. Only the password's scrypt hash is stored; she can change it with "Forgot password".
  await q(`update settings set data = jsonb_set(data, '{agents,viktoria}', '{"name":"Viktoria","phone":"+971 58 691 7913"}'::jsonb) || '{"agentViktoria": true}'::jsonb
    where id = 'app' and not (data ? 'agentViktoria') and not (data->'agents' ? 'viktoria')`);
  await q(`update settings set data = data || '{"agentViktoria": true}'::jsonb where id = 'app' and not (data ? 'agentViktoria')`);
  await q(`insert into users (email, name, pass_hash, role, status, email_verified, phone, agent_key)
    select 'viktoria@peninsulastars.com', 'Viktoria', $1, 'agent', 'active', true, '+971 58 691 7913', 'viktoria'
    where not exists (select 1 from users where agent_key = 'viktoria' or lower(email) = 'viktoria@peninsulastars.com')
      and not exists (select 1 from settings where id = 'app' and data ? 'viktoriaAccount')`, ["scrypt$16384$wnG2u3aJBIRAVha8s7mWSw==$a6wBwPqO9/pl4Qwjzmv495Pp/n+Owo74C7shwytL3WoCgWggwSRs9m6qYTGKRjlYOjzfqKfwrzNvry4kFa35Jg=="]);
  await q(`update settings set data = data || '{"viktoriaAccount": true}'::jsonb where id = 'app'`);
  // Once (Talal, 8 Dec 2026): Liubov stays on the team, but her units go to Viktoria: her own listings and the built-in
  // offers under her name, with the viewings booked on them. Her account, buildings and tasks stay hers.
  const { rows: [vik] } = await q("select id, created_at from users where agent_key = 'viktoria' limit 1");
  const { rows: [lv] } = await q("select (data ? 'liubovUnitsToViktoria') as d, (data ? 'liubovToViktoria') as old from settings where id = 'app'");
  if (lv && !lv.d && vik) {
    const { rows: old } = await q("select id from users where agent_key = 'love'");
    const ids = old.map(r => r.id);
    await q(`update listings set user_id = case when user_id = any($1::uuid[]) then $2::uuid else user_id end,
               data = data || '{"agent": "viktoria"}'::jsonb, updated_at = now()
             where user_id = any($1::uuid[]) or data->>'agent' = 'love'`, [ids, vik.id]);
    await q(`update offers set data = data || '{"agent": "viktoria"}'::jsonb, updated_at = now() where data->>'agent' = 'love'`);
    await q("update leads set agent_key = 'viktoria' where agent_key = 'love'");
    // An earlier version also took Liubov off the team: put her back as she was.
    if (lv.old) {
      await q(`update settings set data = jsonb_set(data, '{agents,love}', '{"name":"Liubov","phone":"+971 56 800 0815","focus":[5,"duplex"]}'::jsonb)
               where id = 'app' and not (data->'agents' ? 'love')`);
      await q("update settings set data = data #- '{agents,viktoria,focus}' where id = 'app'");
      await q("update users set status = 'active' where agent_key = 'love' and status = 'blocked'");
      await q("update tasks set agent_key = 'love' where agent_key = 'viktoria' and created_at < $1", [vik.created_at]);
    }
    await q(`insert into activity (by_user, by_email, text) values (null, 'system', 'Liubov''s units moved to Viktoria')`);
  }
  if (vik) await q(`update settings set data = data || '{"liubovUnitsToViktoria": true}'::jsonb where id = 'app' and not (data ? 'liubovUnitsToViktoria')`);
  await q("update users set name = 'Liubov' where agent_key = 'love' and name = 'Love'");
  await q("update team_chat set name = 'Liubov' where name = 'Love'");
  // Once (Talal, 3 Dec 2026): every built-in "Sale & rent" home becomes two listings, one for sale and one for rent (<id>-rent),
  // so each offer shows its own costs: 2% agency fee on the sale, deposit and 5% agency fee on the rent.
  const { rows: [sp] } = await q("select (data ? 'splitBoth') as d from settings where id = 'app'");
  if (sp && !sp.d) {
    const { rows: both } = await q("select id, data from offers where data->>'deal' = 'both'");
    for (const r of both) {
      const d = r.data || {}, hl = String(d.hl || "").replace(/^Available to buy or to rent\.\s*/i, "");
      const sale = { ...d, deal: "sale", hl }; delete sale.rent;
      if (d.rent) {
        const rent = { ...d, deal: "rent", price: null, rent: d.rent, hl };
        // The price check is for the sale price only: the rent copy goes back to how it was seen before the check.
        if (d.pricePending) rent.teamOnly = d.wasTeamOnly === true;
        for (const k of ["inv", "priceReview", "pricePending", "wasTeamOnly", "sharedOffer"]) delete rent[k];
        await q("insert into offers (id, data, updated_at) values ($1, $2, now()) on conflict (id) do nothing", [r.id + "-rent", rent]);
      }
      await q("update offers set data = $2, updated_at = now() where id = $1", [r.id, sale]);
    }
    await q(`update settings set data = data || '{"splitBoth": true}'::jsonb where id = 'app'`);
  }
  // Talal, 12 Dec 2026: nothing sent to a client or an outside agent may show a unit number or the floor, and that includes
  // links and file names. Homes whose ID held a unit number or floor get a neutral ID (links, notes, shortlists and history follow),
  // and photos and videos named after a unit get neutral names. Runs every start; does nothing once done.
  {
    const IDS = [["s-l-p3-2107", "s-l-k4vtr2"], ["l-p3-2107", "l-k4vtr2"], ["l-p3-818", "l-p9qz7e"], ["s-l-p3-818", "s-l-p9qz7e"],
      ["p3-studio-803-rent", "p3-studio-gc-rent"], ["p3-studio-803", "p3-studio-gc"], ["p3-studio-33", "p3-studio-pd"],
      ["p3-studio-f6-rent", "p3-studio-pv-rent"], ["p3-studio-f6", "p3-studio-pv"]];
    const FILES = [["/video/p3-2107.mp4", "/video/p3-k4vtr2.mp4"], ["/video/p5-1410.mp4", "/video/p5-tm8q.mp4"], ["/img/u1002-", "/img/u9k-"]];
    const { rows: left } = await q(`select 1 from offers where id = any($1) union all select 1 from listings where id = any($1)
      union all select 1 from offers where data::text ~ $2 union all select 1 from listings where data::text ~ $2 limit 1`,
      [IDS.map(x => x[0]), FILES.map(x => x[0].replace(/[.]/g, "\\.")).join("|")]);
    if (left.length) {
      for (const [a, b] of IDS) {
        await q("update offers set id = $2 where id = $1 and not exists (select 1 from offers where id = $2)", [a, b]);
        await q("update listings set id = $2 where id = $1 and not exists (select 1 from listings where id = $2)", [a, b]);
        for (const t of ["leads", "visits", "offer_history", "home_notes"])
          await q(`update ${t} set offer_id = $2 where offer_id = $1`, [a, b]).catch(() => {});
      }
      const swap = (col) => IDS.map(([a, b]) => [`"${a}"`, `"${b}"`]).concat(FILES).reduce((e, [a, b]) => `replace(${e}, '${a}', '${b}')`, col);
      for (const t of ["offers", "listings", "user_state", "settings"])
        await q(`update ${t} set data = (${swap("data::text")})::jsonb where data::text <> ${swap("data::text")}`);
    }
  }
  // Owner's name and phone from the contacts database for every home with a unit number and no owner (fills empty fields only).
  // Sizes, types, floors, views and floor plans from the brochures for every home with a unit number.
  try { await autoFill(); } catch (e) { console.error("auto-fill", e.message); }
  try { await matchOwners(); } catch (e) { console.error("owner match", e.message); }
  await q(HOUSEKEEPING);
  return { seeded };
}

let ready = null;
export function ensureSchema() {
  if (!ready) ready = migrate().catch(e => { ready = null; throw e; });
  return ready;
}
