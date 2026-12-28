-- Way In "Work": one record per sale someone is working on, read by the app, Blake's desk and Jayvon's desk.
-- Additive. Client money stays in crm_payments, so refunds are always live.
create table if not exists earn_intros (
 id text primary key, code text not null unique check(length(code) >= 20),
 member_id text not null references earn_members(id),
 job text not null, rate_bps integer not null default 2000 check(rate_bps between 0 and 5000),
 status text not null default 'waiting' check(status in ('waiting','yes','talking','quoted','closed')),
 known boolean not null default false,
 -- Blake or Jayvon did the selling, so the person who sent the link isn't paid for it.
 team_closed boolean not null default false,
 person_name text not null default '', person_email text not null default '', person_phone text not null default '',
 website text not null default '', need text not null default '', timing text not null default '',
 said_yes_at timestamptz, crm_lead_id uuid unique references crm_leads(id), team_lead_id text unique references team_leads(id),
 partner_id text references team_partners(id), linked_payments uuid[] not null default '{}',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists earn_intros_member on earn_intros(member_id,created_at desc);
create index if not exists earn_intros_partner on earn_intros(partner_id) where partner_id is not null;
create index if not exists earn_intros_email on earn_intros(person_email) where person_email <> '';
-- Every payment on that customer: the pay button on their link, invoices on their own record, sales Jayvon closed on
-- the handed-over lead, and payments Blake matched by hand. Only the person who closed it is paid. Monthly care plans aren't part of the job introduced.
create or replace view earn_intro_pay as
select i.id intro_id, i.member_id, p.id payment_id, p.amount, p.status, p.paid_at, case when i.team_closed then 0 else round(p.amount * i.rate_bps / 10000.0)::int end cents
from earn_intros i join crm_payments p on p.status in ('paid','refunded') and p.currency='usd' and (
  p.lead_id = i.crm_lead_id or p.id = any(i.linked_payments) or exists (
    select 1 from team_payment_attributions a join team_deals d on d.id=a.deal_id
    where a.payment_id=p.id and d.lead_id=i.team_lead_id and not d.services @> '["care"]'::jsonb))
where not i.known;
