-- Way In job board (work order 15): people and businesses post, apply and message. Additive. No money moves here.
create table if not exists board_members (
 member_id text primary key references earn_members(id) on delete cascade,
 terms_version text not null, agreed_at timestamptz not null default now(), emails boolean not null default true
);
create table if not exists board_profiles (
 member_id text primary key references earn_members(id) on delete cascade,
 headline text not null, about text not null default '', skills text[] not null default '{}', experience text not null default '',
 links text[] not null default '{}', availability text not null default '', place text not null default '',
 remote boolean not null default true, visible boolean not null default false, updated_at timestamptz not null default now()
);
create table if not exists board_jobs (
 id text primary key, member_id text not null references earn_members(id) on delete cascade,
 business text not null, title text not null, need text not null, kind text not null check(kind in ('contract','one-time','part-time')),
 pay_min integer not null check(pay_min > 0), pay_max integer not null, pay_unit text not null check(pay_unit in ('project','hour','week')),
 remote boolean not null, place text not null default '', skills text[] not null default '{}', deadline date,
 status text not null default 'review' check(status in ('review','open','closed','removed')),
 created_at timestamptz not null default now(), opened_at timestamptz, updated_at timestamptz not null default now(), check(pay_max >= pay_min)
);
create index if not exists board_jobs_open on board_jobs(opened_at desc) where status='open';
create index if not exists board_jobs_member on board_jobs(member_id);
create table if not exists board_applications (
 id text primary key, job_id text not null references board_jobs(id) on delete cascade, member_id text not null references earn_members(id) on delete cascade,
 note text not null default '', resume jsonb, status text not null default 'sent' check(status in ('invited','sent','talking','hired','declined','withdrawn')),
 person_shares boolean not null default false, business_shares boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(job_id,member_id)
);
create index if not exists board_applications_member on board_applications(member_id,updated_at desc);
create table if not exists board_messages (
 id text primary key, application_id text not null references board_applications(id) on delete cascade, sender_id text not null references earn_members(id) on delete cascade,
 body text not null check(length(body) between 1 and 2000), created_at timestamptz not null default now(), read_at timestamptz
);
create index if not exists board_messages_application on board_messages(application_id,created_at);
create table if not exists board_blocks (
 member_id text not null references earn_members(id) on delete cascade, blocked_id text not null references earn_members(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(member_id,blocked_id)
);
create table if not exists board_reports (
 id text primary key, reporter_id text references earn_members(id) on delete set null, about_id text references earn_members(id) on delete cascade,
 job_id text references board_jobs(id) on delete cascade, application_id text references board_applications(id) on delete set null,
 reason text not null, note text not null default '', status text not null default 'open' check(status in ('open','done')), created_at timestamptz not null default now()
);
create unique index if not exists board_reports_once on board_reports(reporter_id,about_id,coalesce(job_id,''),coalesce(application_id,'')) where status='open';
