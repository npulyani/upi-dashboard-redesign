-- RBI payments and card data (see docs/rbi-data-plan.md).
-- Safe to re-run. Paste into the Supabase SQL editor, then run
-- scripts/fetch_rbi_all.mjs to load it.

-- National monthly series from RBI's Payment System Indicators.
CREATE TABLE IF NOT EXISTS rbi_psi_monthly (
  id          bigserial   PRIMARY KEY,
  year        int         NOT NULL,
  month       text        NOT NULL,
  month_num   int         NOT NULL CHECK (month_num BETWEEN 1 AND 12),
  series_key  text        NOT NULL,  -- e.g. payment_systems.2_6_upi
  part        text        NOT NULL,  -- payment_systems | channels | infrastructure | international
  label       text        NOT NULL,
  volume_mn   numeric,               -- null for infrastructure
  value_cr    numeric,               -- null for infrastructure
  count_lakh  numeric,               -- infrastructure only
  source_id   int         NOT NULL,  -- RBI page Id the figure came from; higher = newer publication
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (year, month_num, series_key)
);

CREATE INDEX IF NOT EXISTS idx_rbi_psi_series ON rbi_psi_monthly (series_key, year, month_num);

-- One row per bank; rbi_names holds every name RBI has used for it.
CREATE TABLE IF NOT EXISTS rbi_banks (
  bank_key      text        PRIMARY KEY,
  display_name  text        NOT NULL,
  bank_group    text        NOT NULL,
  rbi_names     text[]      NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Bank-wise ATM, acceptance infrastructure and card statistics.
-- cc_ = credit card, dc_ = debit card. _vol = number of transactions (actual),
-- _val_cr = value in ₹ crore. Card and device columns are month-end totals.
-- Counts are numeric, not bigint: RBI has published a fraction (HDFC upi_qr, Nov 2025).
CREATE TABLE IF NOT EXISTS rbi_bank_card_stats (
  id                  bigserial   PRIMARY KEY,
  bank_key            text        NOT NULL REFERENCES rbi_banks (bank_key),
  year                int         NOT NULL,
  month               text        NOT NULL,
  month_num           int         NOT NULL CHECK (month_num BETWEEN 1 AND 12),
  atm_onsite          numeric     NOT NULL,
  atm_offsite         numeric     NOT NULL,
  pos_terminals       numeric     NOT NULL,
  micro_atms          numeric     NOT NULL,
  bharat_qr           numeric     NOT NULL,
  upi_qr              numeric     NOT NULL,
  credit_cards        numeric     NOT NULL,
  debit_cards         numeric     NOT NULL,
  cc_pos_vol          numeric     NOT NULL,
  cc_pos_val_cr       numeric     NOT NULL,
  cc_online_vol       numeric     NOT NULL,
  cc_online_val_cr    numeric     NOT NULL,
  cc_other_vol        numeric     NOT NULL,
  cc_other_val_cr     numeric     NOT NULL,
  cc_atm_vol          numeric     NOT NULL,
  cc_atm_val_cr       numeric     NOT NULL,
  dc_pos_vol          numeric     NOT NULL,
  dc_pos_val_cr       numeric     NOT NULL,
  dc_online_vol       numeric     NOT NULL,
  dc_online_val_cr    numeric     NOT NULL,
  dc_other_vol        numeric     NOT NULL,
  dc_other_val_cr     numeric     NOT NULL,
  dc_atm_vol          numeric     NOT NULL,
  dc_atm_val_cr       numeric     NOT NULL,
  dc_cash_pos_vol     numeric     NOT NULL,
  dc_cash_pos_val_cr  numeric     NOT NULL,
  source_id           int         NOT NULL,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_key, year, month_num)
);

CREATE INDEX IF NOT EXISTS idx_rbi_bank_stats_month ON rbi_bank_card_stats (year, month_num);

ALTER TABLE rbi_psi_monthly     ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbi_banks           ENABLE ROW LEVEL SECURITY;
ALTER TABLE rbi_bank_card_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public read" ON rbi_psi_monthly;
CREATE POLICY "public read" ON rbi_psi_monthly FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON rbi_banks;
CREATE POLICY "public read" ON rbi_banks FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON rbi_bank_card_stats;
CREATE POLICY "public read" ON rbi_bank_card_stats FOR SELECT USING (true);
