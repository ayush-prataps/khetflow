ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check
  CHECK (kind IN ('VOICE_NOTE', 'FIELD_PHOTO', 'SIGNATURE', 'TOOL_PHOTO'));

-- Every sprayer and pump has its own tag.
CREATE TABLE tools (
  id             int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tag            text NOT NULL UNIQUE,
  rental_type_id int NOT NULL REFERENCES rental_types,
  condition      text NOT NULL DEFAULT 'GOOD' CHECK (condition IN ('GOOD', 'WORN', 'DAMAGED'))
);

-- One tool going out and coming back. The price per day is on its booking.
CREATE TABLE tool_rentals (
  id              int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id      int NOT NULL UNIQUE REFERENCES bookings,
  tool_id         int NOT NULL REFERENCES tools,
  farmer_id       int NOT NULL REFERENCES farmers,
  deposit_paise   bigint NOT NULL CHECK (deposit_paise >= 0),
  out_at          timestamptz NOT NULL DEFAULT app_now(),
  out_condition   text NOT NULL CHECK (out_condition IN ('GOOD', 'WORN')),
  given_by        int REFERENCES users,
  due_on          date NOT NULL,
  reminded_at     timestamptz,
  returned_at     timestamptz,
  in_condition    text CHECK (in_condition IN ('GOOD', 'WORN', 'DAMAGED')),
  taken_by        int REFERENCES users,
  damage_paise    bigint NOT NULL DEFAULT 0 CHECK (damage_paise >= 0),
  damage_note     text,
  damage_photo_id int REFERENCES files,
  -- Worked out by the database, so nobody types what goes back to the farmer.
  deposit_used_paise bigint GENERATED ALWAYS AS (least(damage_paise, deposit_paise)) STORED,
  refund_paise       bigint GENERATED ALWAYS AS
    (CASE WHEN returned_at IS NOT NULL THEN deposit_paise - least(damage_paise, deposit_paise) END) STORED,
  CONSTRAINT return_notes_condition CHECK ((returned_at IS NULL) = (in_condition IS NULL)),
  CONSTRAINT returned_after_out CHECK (returned_at >= out_at),
  CONSTRAINT damage_is_explained
    CHECK (damage_paise = 0 OR (in_condition = 'DAMAGED' AND damage_note IS NOT NULL))
);
CREATE UNIQUE INDEX tool_with_one_farmer ON tool_rentals (tool_id) WHERE returned_at IS NULL;
CREATE INDEX tool_rentals_farmer ON tool_rentals (farmer_id);

-- Tool days, late days and damage above the deposit join the jobs on the same bill.
ALTER TABLE khata_entries
  ADD COLUMN kind text NOT NULL DEFAULT 'JOB'
    CHECK (kind IN ('JOB', 'TOOL_RENT', 'TOOL_LATE', 'TOOL_DAMAGE')),
  ADD COLUMN tool_rental_id int REFERENCES tool_rentals,
  ALTER COLUMN job_id DROP NOT NULL,
  DROP CONSTRAINT khata_entries_unit_check,
  ADD CONSTRAINT khata_entries_unit_check CHECK (unit IN ('HOUR', 'ACRE', 'DAY', 'ONCE')),
  ADD CONSTRAINT charge_has_its_source CHECK (
    (kind = 'JOB') = (job_id IS NOT NULL) AND (kind <> 'JOB') = (tool_rental_id IS NOT NULL)),
  ADD CONSTRAINT tool_charged_once UNIQUE (tool_rental_id, kind);
ALTER TABLE khata_entries ALTER COLUMN kind DROP DEFAULT;

-- Only machines with an engine have an hour meter to be serviced by.
ALTER TABLE machines ADD COLUMN service_every_hours int CHECK (service_every_hours > 0);
CREATE TABLE service_records (
  id            int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  machine_id    int NOT NULL REFERENCES machines,
  meter_reading numeric(7, 1) NOT NULL CHECK (meter_reading >= 0),
  labour_paise  bigint NOT NULL DEFAULT 0 CHECK (labour_paise >= 0),
  note          text,
  done_by       int REFERENCES users,
  done_at       timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX service_records_machine ON service_records (machine_id, meter_reading);

CREATE TABLE breakdowns (
  id                int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  machine_id        int NOT NULL REFERENCES machines,
  job_id            int REFERENCES jobs,
  problem           text NOT NULL CHECK (problem <> ''),
  reported_by       int NOT NULL REFERENCES users,
  reported_at       timestamptz NOT NULL DEFAULT app_now(),
  ready_on          date NOT NULL,
  fixed_at          timestamptz,
  fixed_by          int REFERENCES users,
  repair_shop_paise bigint NOT NULL DEFAULT 0 CHECK (repair_shop_paise >= 0),
  CONSTRAINT fixed_by_someone CHECK ((fixed_at IS NULL) = (fixed_by IS NULL))
);
-- Reported twice, by the operator and by the office, it is still one breakdown.
CREATE UNIQUE INDEX one_open_breakdown ON breakdowns (machine_id) WHERE fixed_at IS NULL;

CREATE TABLE spare_parts (
  id           int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL UNIQUE CHECK (name <> ''),
  machine_type text NOT NULL CHECK (machine_type IN ('TRACTOR', 'SEED_DRILL', 'HARVESTER', 'STRAW_REAPER')),
  min_stock    int NOT NULL CHECK (min_stock >= 0),
  price_paise  bigint NOT NULL CHECK (price_paise > 0)
);
-- Parts in and out. What is in the store is always the sum of these rows.
CREATE TABLE stock_moves (
  id                int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  part_id           int NOT NULL REFERENCES spare_parts,
  reason            text NOT NULL CHECK (reason IN ('BOUGHT', 'USED')),
  quantity          int NOT NULL CHECK (quantity <> 0),
  price_paise       bigint NOT NULL CHECK (price_paise > 0),
  service_record_id int REFERENCES service_records,
  breakdown_id      int REFERENCES breakdowns,
  moved_by          int REFERENCES users,
  at                timestamptz NOT NULL DEFAULT app_now(),
  CONSTRAINT bought_comes_in CHECK ((reason = 'BOUGHT') = (quantity > 0)),
  -- A used part always names the service or the repair, and so the machine.
  CONSTRAINT used_part_names_its_work
    CHECK (num_nonnulls(service_record_id, breakdown_id) = CASE reason WHEN 'USED' THEN 1 ELSE 0 END)
);
CREATE INDEX stock_moves_part ON stock_moves (part_id);
CREATE TRIGGER never_changed BEFORE UPDATE OR DELETE ON stock_moves
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- Two mechanics could take the last belt in the same instant, so the part is locked first.
CREATE FUNCTION check_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM spare_parts WHERE id = NEW.part_id FOR NO KEY UPDATE;
  IF (SELECT coalesce(sum(quantity), 0) FROM stock_moves WHERE part_id = NEW.part_id) + NEW.quantity < 0 THEN
    RAISE EXCEPTION 'Not enough in the store'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'enough_stock';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enough_stock BEFORE INSERT ON stock_moves
  FOR EACH ROW WHEN (NEW.quantity < 0) EXECUTE FUNCTION check_stock();
