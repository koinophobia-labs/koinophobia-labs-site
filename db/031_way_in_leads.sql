-- Way In "Leads": businesses the lead generator found, handed to one seller at a time. Additive.
-- Kept apart from team_leads, so nobody in Way In ever works one of Jayvon's.
create table if not exists earn_leads (
 id text primary key, business text not null, city text not null, state text not null, phone text not null, website text not null,
 time_zone text not null, problem text not null, check_it text not null, see_url text not null,
 job text not null check(job in ('website-fix','new-website')), offer text not null, price integer not null check(price > 0),
 fit integer not null default 0, contact_keys text[] not null, found_at timestamptz not null,
 status text not null default 'open' check(status in ('open','new','no_answer','interested','not_interested','do_not_contact','fixed','gave_up')),
 member_id text references earn_members(id), past_members text[] not null default '{}', calls integer not null default 0,
 worked_at timestamptz, intro_id text unique references earn_intros(id) on delete set null, created_at timestamptz not null default now()
);
create index if not exists earn_leads_open on earn_leads(fit desc) where status in ('open','new','no_answer');
create index if not exists earn_leads_member on earn_leads(member_id) where member_id is not null;
create index if not exists earn_leads_keys on earn_leads using gin(contact_keys);
-- Counts what each person took today, even after a lead moves on.
create table if not exists earn_lead_takes (
 member_id text not null references earn_members(id), lead_id text not null references earn_leads(id), at timestamptz not null default now()
);
create index if not exists earn_lead_takes_member on earn_lead_takes(member_id,at desc);
