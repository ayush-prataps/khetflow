-- Money that came in, money that went out, and what is still to come.

-- A payment belongs to the farmer, not to one bill: the oldest bill is paid first.
-- entry_id comes from the phone: sent twice, saved once.
-- A payment typed wrong is never edited. A second row with the same amount below zero takes it back.
CREATE TABLE payments (
  id           int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  farmer_id    int NOT NULL REFERENCES farmers,
  amount_paise bigint NOT NULL,
  method       text NOT NULL CHECK (method IN ('CASH', 'UPI')),
  upi_ref      text CHECK (upi_ref ~ '^[0-9]{12}$'),
  received_by  int NOT NULL REFERENCES users,
  received_at  timestamptz NOT NULL DEFAULT app_now(),
  entry_id     uuid NOT NULL UNIQUE,
  undoes       int REFERENCES payments,
  CONSTRAINT upi_has_its_number CHECK ((method = 'UPI') = (upi_ref IS NOT NULL)),
  CONSTRAINT only_undo_is_below_zero
    CHECK (amount_paise <> 0 AND (amount_paise < 0) = (undoes IS NOT NULL)),
  CONSTRAINT undone_once UNIQUE (undoes)
);
CREATE INDEX payments_farmer ON payments (farmer_id);
CREATE INDEX payments_upi_ref ON payments (upi_ref);

CREATE FUNCTION check_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.undoes IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT FROM payments p WHERE p.id = NEW.undoes AND p.undoes IS NULL
        AND p.farmer_id = NEW.farmer_id AND p.amount_paise = -NEW.amount_paise
        AND p.method = NEW.method AND p.upi_ref IS NOT DISTINCT FROM NEW.upi_ref
    ) THEN
      RAISE EXCEPTION 'An undo must match its payment'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'undo_matches_payment';
    END IF;
  ELSIF NEW.upi_ref IS NOT NULL THEN
    -- One UPI payment counts once. After an undo the same number may be typed again.
    PERFORM pg_advisory_xact_lock(hashtext(NEW.upi_ref));
    IF (SELECT sum(sign(amount_paise)) FROM payments WHERE upi_ref = NEW.upi_ref) > 0 THEN
      RAISE EXCEPTION 'This UPI payment is already saved'
        USING ERRCODE = 'unique_violation', CONSTRAINT = 'upi_saved_once';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_payment BEFORE INSERT ON payments
  FOR EACH ROW EXECUTE FUNCTION check_payment();
CREATE TRIGGER never_changed BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

ALTER TABLE bills
  ADD COLUMN promised_on date,
  ADD COLUMN reminded_at timestamptz;

-- The one place that says what is owed. No balance is stored anywhere, so none can be wrong.
CREATE VIEW bill_dues AS
SELECT bill_id, farmer_id, charged_paise, first_charge_at,
  greatest(0, least(charged_paise, charged_so_far - paid_paise))::bigint AS owed_paise
FROM (
  SELECT b.id AS bill_id, b.farmer_id, k.charged_paise, k.first_charge_at,
    sum(k.charged_paise) OVER (PARTITION BY b.farmer_id ORDER BY b.id) AS charged_so_far,
    coalesce((SELECT sum(p.amount_paise) FROM payments p WHERE p.farmer_id = b.farmer_id), 0) AS paid_paise
  FROM bills b
  JOIN (SELECT bill_id, sum(amount_paise)::bigint AS charged_paise, min(created_at) AS first_charge_at
        FROM khata_entries GROUP BY bill_id) k ON k.bill_id = b.id
) running;

-- Prices are copied when something happens, so a new price never changes the past.
CREATE TABLE diesel_price (
  only_one        boolean PRIMARY KEY DEFAULT true CHECK (only_one),
  paise_per_litre bigint NOT NULL CHECK (paise_per_litre > 0)
);
INSERT INTO diesel_price (paise_per_litre) VALUES (9300);
ALTER TABLE diesel_fills ADD COLUMN paise_per_litre bigint CHECK (paise_per_litre > 0);
UPDATE diesel_fills SET paise_per_litre = (SELECT paise_per_litre FROM diesel_price);
ALTER TABLE diesel_fills ALTER COLUMN paise_per_litre SET NOT NULL;

ALTER TABLE users ADD COLUMN pay_per_hour_paise bigint NOT NULL DEFAULT 10000 CHECK (pay_per_hour_paise > 0);
ALTER TABLE jobs ADD COLUMN pay_per_hour_paise bigint CHECK (pay_per_hour_paise > 0);
UPDATE jobs j SET pay_per_hour_paise = u.pay_per_hour_paise
  FROM calendar_blocks c JOIN users u ON u.id = c.operator_id
  WHERE c.job_id = j.id AND j.status IN ('HELD', 'DONE');
ALTER TABLE jobs ADD CONSTRAINT finished_job_has_pay
  CHECK (status NOT IN ('HELD', 'DONE') OR pay_per_hour_paise IS NOT NULL);

CREATE TABLE operator_payouts (
  id           int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id  int NOT NULL REFERENCES users,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  paid_on      date NOT NULL
);
CREATE INDEX operator_payouts_operator ON operator_payouts (operator_id);
CREATE TRIGGER never_changed BEFORE UPDATE OR DELETE ON operator_payouts
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

CREATE TABLE loans (
  id         int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  machine_id int NOT NULL REFERENCES machines,
  lender     text NOT NULL CHECK (lender <> ''),
  emi_paise  bigint NOT NULL CHECK (emi_paise > 0),
  CONSTRAINT one_loan_per_machine UNIQUE (machine_id)
);
CREATE TABLE loan_instalments (
  loan_id int NOT NULL REFERENCES loans,
  due_on  date NOT NULL,
  paid_on date,
  PRIMARY KEY (loan_id, due_on)
);

-- What the government still has to pay us for a machine. The amount follows from cost and percent.
CREATE TABLE subsidy_claims (
  id                 int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  machine_id         int NOT NULL REFERENCES machines,
  machine_cost_paise bigint NOT NULL CHECK (machine_cost_paise > 0),
  percent            numeric(4, 1) NOT NULL CHECK (percent > 0 AND percent <= 100),
  stage              text NOT NULL DEFAULT 'APPLIED'
    CHECK (stage IN ('APPLIED', 'INSPECTED', 'APPROVED', 'RECEIVED')),
  applied_on         date NOT NULL,
  received_on        date,
  CONSTRAINT one_claim_per_machine UNIQUE (machine_id),
  CONSTRAINT received_has_its_day CHECK ((stage = 'RECEIVED') = (received_on IS NOT NULL)),
  CONSTRAINT received_after_applied CHECK (received_on >= applied_on)
);
