CREATE EXTENSION IF NOT EXISTS btree_gist;

-- What each rental needs, and how long an acre takes. Tools have neither: farmers carry them home.
ALTER TABLE rental_types ADD COLUMN minutes_per_acre int CHECK (minutes_per_acre > 0);
CREATE TABLE rental_type_machines (
  rental_type_id int  NOT NULL REFERENCES rental_types,
  machine_type   text NOT NULL CHECK (machine_type IN ('TRACTOR', 'SEED_DRILL', 'HARVESTER', 'STRAW_REAPER')),
  PRIMARY KEY (rental_type_id, machine_type)
);

-- The rate a farmer group has agreed. A booking copies it, so a later change touches new bookings only.
CREATE TABLE group_rates (
  group_id       int    NOT NULL REFERENCES farmer_groups,
  rental_type_id int    NOT NULL REFERENCES rental_types,
  rate_paise     bigint NOT NULL CHECK (rate_paise > 0),
  PRIMARY KEY (group_id, rental_type_id)
);

ALTER TABLE bookings DROP CONSTRAINT bookings_status_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('WAITING', 'SCHEDULED', 'CANCELLED'));
DROP INDEX one_open_booking_per_field;
CREATE UNIQUE INDEX one_open_booking_per_field ON bookings (field_id, rental_type_id)
  WHERE status IN ('WAITING', 'SCHEDULED');

-- A job is one promise: this field, at this time. A broken promise is called off and kept as history.
CREATE TABLE jobs (
  id                int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id        int NOT NULL REFERENCES bookings,
  planned_start     timestamptz NOT NULL,
  planned_end       timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'CALLED_OFF')),
  called_off_reason text,
  created_by        int REFERENCES users,
  created_at        timestamptz NOT NULL DEFAULT app_now(),
  CONSTRAINT job_ends_after_start CHECK (planned_end > planned_start),
  CONSTRAINT called_off_needs_reason CHECK ((status = 'CALLED_OFF') = (called_off_reason IS NOT NULL))
);
CREATE INDEX jobs_booking ON jobs (booking_id);
CREATE UNIQUE INDEX one_promise_per_booking ON jobs (booking_id) WHERE status = 'PLANNED';

-- Everything that keeps a machine or an operator busy, in one place, so one rule covers it all.
CREATE TABLE calendar_blocks (
  id          int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  machine_id  int REFERENCES machines,
  operator_id int REFERENCES users,
  reason      text NOT NULL CHECK (reason IN ('JOB', 'LEAVE', 'RAIN')),
  job_id      int REFERENCES jobs,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  CONSTRAINT block_ends_after_start CHECK (ends_at > starts_at),
  CONSTRAINT machine_or_operator CHECK (num_nonnulls(machine_id, operator_id) = 1),
  CONSTRAINT job_block_has_job CHECK ((reason = 'JOB') = (job_id IS NOT NULL)),
  -- The promise itself: no two blocks of one machine, or of one operator, may overlap.
  CONSTRAINT machine_promised_once
    EXCLUDE USING gist (machine_id WITH =, tstzrange(starts_at, ends_at) WITH &&),
  CONSTRAINT operator_promised_once
    EXCLUDE USING gist (operator_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
);
CREATE INDEX calendar_blocks_job ON calendar_blocks (job_id);
CREATE INDEX calendar_blocks_time ON calendar_blocks (ends_at);

-- Straight-line distance plus 30% for real roads, at 20 km/h, in steps of 5 minutes, never under 10.
CREATE FUNCTION drive_minutes(from_village int, to_village int) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT greatest(10, 5 * ceil(
    2 * 6371 * asin(sqrt(
      sin(radians(b.lat - a.lat) / 2) ^ 2
      + cos(radians(a.lat)) * cos(radians(b.lat)) * sin(radians(b.lng - a.lng) / 2) ^ 2
    )) * 1.3 / 20 * 60 / 5))::int
  FROM villages a, villages b WHERE a.id = from_village AND b.id = to_village
$$;

CREATE FUNCTION job_village(job int) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT f.village_id FROM jobs j JOIN bookings b ON b.id = j.booking_id JOIN fields f ON f.id = b.field_id
  WHERE j.id = job
$$;

-- There must be time to drive from the job before and to the job after. Two people could save
-- neighbouring jobs in the same instant and not see each other, so the machine or operator is locked first.
CREATE FUNCTION check_drive_time() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  here int := job_village(NEW.job_id);
  near record;
BEGIN
  IF NEW.machine_id IS NOT NULL THEN
    PERFORM 1 FROM machines WHERE id = NEW.machine_id FOR NO KEY UPDATE;
  ELSE
    PERFORM 1 FROM users WHERE id = NEW.operator_id FOR NO KEY UPDATE;
  END IF;
  FOR near IN
    (SELECT job_id, NEW.starts_at - ends_at AS gap FROM calendar_blocks
      WHERE reason = 'JOB' AND ends_at <= NEW.starts_at AND id <> NEW.id
        AND (machine_id = NEW.machine_id OR operator_id = NEW.operator_id)
      ORDER BY ends_at DESC LIMIT 1)
    UNION ALL
    (SELECT job_id, starts_at - NEW.ends_at FROM calendar_blocks
      WHERE reason = 'JOB' AND starts_at >= NEW.ends_at AND id <> NEW.id
        AND (machine_id = NEW.machine_id OR operator_id = NEW.operator_id)
      ORDER BY starts_at LIMIT 1)
  LOOP
    IF near.gap < make_interval(mins => drive_minutes(job_village(near.job_id), here)) THEN
      RAISE EXCEPTION 'Not enough time to drive between two jobs'
        USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'enough_drive_time';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER enough_drive_time BEFORE INSERT OR UPDATE ON calendar_blocks
  FOR EACH ROW WHEN (NEW.reason = 'JOB') EXECUTE FUNCTION check_drive_time();
