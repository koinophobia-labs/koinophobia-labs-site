-- Way In public sellers. Additive only: Jayvon's and Messiah's tables are not altered.
-- Client money stays in crm_payments; refunds are always read from there.
create table if not exists earn_members (
 id text primary key, code text not null unique check(code ~ '^wi-[a-z2-9]{8}$'),
 name text not null, email text not null unique, city text not null default '', why text not null default '',
 referred_by text check(referred_by in ('messiah')),
 status text not null default 'applied' check(status in ('applied','active','paused','removed')),
 terms_version text not null, terms_at timestamptz not null default now(),
 trained_at timestamptz, approved_at timestamptz, approved_by text references team_partners(id),
 created_at timestamptz not null default now()
);
create table if not exists earn_login_tokens (
 token_hash text primary key, member_id text not null references earn_members(id), expires_at timestamptz not null
);
create table if not exists earn_sessions (
 token_hash text primary key, member_id text not null references earn_members(id), expires_at timestamptz not null
);
create table if not exists earn_businesses (
 id text primary key, member_id text not null references earn_members(id),
 name text not null, website text not null, phone text not null default '', email text not null default '',
 time_zone text not null, problem text not null, contact_keys text[] not null,
 may_text boolean not null default false, may_email boolean not null default false,
 status text not null default 'new' check(status in ('new','no_answer','interested','not_interested','do_not_contact','sold')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists earn_businesses_member on earn_businesses(member_id,created_at desc);
create index if not exists earn_businesses_keys on earn_businesses using gin(contact_keys);
create table if not exists earn_sales (
 payment_id uuid primary key references crm_payments(id), member_id text not null references earn_members(id),
 business_id text references earn_businesses(id), offer text not null check(offer in ('fix','tune-up')),
 member_cents integer not null check(member_cents > 0), coach_cents integer not null check(coach_cents >= 0),
 referrer_cents integer not null check(referrer_cents >= 0), created_at timestamptz not null default now()
);
create index if not exists earn_sales_member on earn_sales(member_id);
create table if not exists earn_payouts (
 id text primary key, member_id text not null references earn_members(id), cents integer not null check(cents > 0),
 recorded_by text not null references team_partners(id), paid_at timestamptz not null default now()
);
create index if not exists earn_payouts_member on earn_payouts(member_id);
