-- WO-0367: monthly Foursquare spending cap for It's a Date (lib/its-a-date-supply/spend.ts).
-- One row per UTC month ("2026-11"), in millicents (Pro call 1500, Premium call 1875).
-- The site creates this table lazily when POSTGRES_URL or DATABASE_URL is set; this file is the record.
create table if not exists its_a_date_fsq_spend (
  month text primary key,
  millicents bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Each call adds its cost atomically:
--   insert into its_a_date_fsq_spend (month, millicents) values ($1, $2)
--   on conflict (month) do update set millicents = its_a_date_fsq_spend.millicents + excluded.millicents, updated_at = now()
--   returning millicents;
