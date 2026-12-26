-- What the operator records in the field, what the farmer answered, and the bill that follows from it.
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check
  CHECK (kind IN ('VOICE_NOTE', 'FIELD_PHOTO', 'SIGNATURE'));

ALTER TABLE bookings DROP CONSTRAINT bookings_status_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('WAITING', 'SCHEDULED', 'DONE', 'CANCELLED'));

-- The planned times stay as they were promised. These columns hold what really happened.
-- HELD: the work is finished, but the farmer has not confirmed it, so nothing is charged yet.
ALTER TABLE jobs
  ADD COLUMN started_at    timestamptz,
  ADD COLUMN finished_at   timestamptz,
  ADD COLUMN meter_start   numeric(7, 1) CHECK (meter_start >= 0),
  ADD COLUMN meter_end     numeric(7, 1),
  ADD COLUMN area_acres    numeric(8, 2) CHECK (area_acres > 0),
  ADD COLUMN stuck_hours   numeric(4, 2) CHECK (stuck_hours >= 0),
  ADD COLUMN photo_file_id int REFERENCES files,
  DROP CONSTRAINT jobs_status_check,
  ADD CONSTRAINT jobs_status_check
    CHECK (status IN ('PLANNED', 'STARTED', 'HELD', 'DONE', 'CALLED_OFF')),
  ADD CONSTRAINT started_job_has_reading
    CHECK (status NOT IN ('STARTED', 'HELD', 'DONE') OR num_nonnulls(started_at, meter_start) = 2),
  ADD CONSTRAINT finished_job_is_recorded
    CHECK (status NOT IN ('HELD', 'DONE')
      OR num_nonnulls(finished_at, meter_end, area_acres, stuck_hours, photo_file_id) = 5),
  ADD CONSTRAINT job_times_in_order CHECK (finished_at >= started_at),
  ADD CONSTRAINT meter_goes_forward CHECK (meter_end > meter_start),
  ADD CONSTRAINT stuck_within_work CHECK (stuck_hours < meter_end - meter_start);
DROP INDEX one_promise_per_booking;
CREATE UNIQUE INDEX one_promise_per_booking ON jobs (booking_id) WHERE status <> 'CALLED_OFF';

-- What the farmer saw on the operator's phone and answered. Kept exactly as it was, even if the office
-- settles on other figures later.
CREATE TABLE job_confirmations (
  job_id             int PRIMARY KEY REFERENCES jobs,
  answer             text NOT NULL CHECK (answer IN ('AGREED', 'NOT_RIGHT', 'NOT_HERE')),
  signer_name        text,
  signature_file_id  int REFERENCES files,
  note               text,
  shown_hours        numeric(7, 2) NOT NULL,
  shown_stuck_hours  numeric(4, 2) NOT NULL,
  shown_acres        numeric(8, 2) NOT NULL,
  shown_amount_paise bigint NOT NULL,
  answered_at        timestamptz NOT NULL,
  CONSTRAINT agreed_means_signed
    CHECK ((answer = 'AGREED') = (num_nonnulls(signer_name, signature_file_id) = 2)),
  CONSTRAINT not_right_says_why CHECK (answer <> 'NOT_RIGHT' OR note IS NOT NULL)
);

-- Every fill names the machine and the job. entry_id comes from the phone: sent twice, saved once.
CREATE TABLE diesel_fills (
  id         int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id     int NOT NULL REFERENCES jobs,
  machine_id int NOT NULL REFERENCES machines,
  litres     numeric(5, 1) NOT NULL CHECK (litres > 0),
  filled_at  timestamptz NOT NULL,
  filled_by  int NOT NULL REFERENCES users,
  entry_id   uuid NOT NULL UNIQUE
);
CREATE INDEX diesel_fills_machine ON diesel_fills (machine_id, filled_at);
CREATE INDEX diesel_fills_job ON diesel_fills (job_id);

-- One bill per farmer per season. It has no total column: a total is always the sum of its lines.
CREATE TABLE bills (
  id         int GENERATED ALWAYS AS IDENTITY (START WITH 2001) PRIMARY KEY,
  farmer_id  int NOT NULL REFERENCES farmers,
  season     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT app_now(),
  CONSTRAINT one_bill_per_season UNIQUE (farmer_id, season)
);
CREATE TABLE khata_entries (
  id           int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bill_id      int NOT NULL REFERENCES bills,
  job_id       int NOT NULL,
  quantity     numeric(8, 2) NOT NULL CHECK (quantity > 0),
  unit         text NOT NULL CHECK (unit IN ('HOUR', 'ACRE')),
  rate_paise   bigint NOT NULL CHECK (rate_paise > 0),
  amount_paise bigint NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT app_now(),
  CONSTRAINT khata_entries_job_fkey FOREIGN KEY (job_id) REFERENCES jobs,
  CONSTRAINT job_charged_once UNIQUE (job_id),
  -- Nobody can put in an amount of their own.
  CONSTRAINT amount_follows_record CHECK (amount_paise = round(quantity * rate_paise))
);
CREATE INDEX khata_entries_bill ON khata_entries (bill_id);

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Rows in % are history and cannot be changed', TG_TABLE_NAME;
END $$;
CREATE TRIGGER never_changed BEFORE UPDATE OR DELETE ON job_confirmations
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER never_changed BEFORE UPDATE OR DELETE ON khata_entries
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
