-- Rules that need "now" ask this function, so tests and the demo can set the clock.
CREATE FUNCTION app_now() RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('app.now', true), '')::timestamptz, now())
$$;

-- Staff logins. Farmers never log in.
CREATE TABLE users (
  id            int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL CHECK (name <> ''),
  phone         text NOT NULL UNIQUE CHECK (phone ~ '^[6-9][0-9]{9}$'),
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('OWNER', 'MANAGER', 'OPERATOR', 'MECHANIC')),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE login_attempts (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  phone     text NOT NULL,
  address   text NOT NULL,
  succeeded boolean NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_at ON login_attempts (at);

-- A bigha is a different size in each district.
CREATE TABLE districts (
  id              int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name            text NOT NULL UNIQUE,
  name_hi         text NOT NULL,
  acres_per_bigha numeric(6, 4) NOT NULL CHECK (acres_per_bigha > 0)
);

CREATE TABLE villages (
  id          int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  district_id int NOT NULL REFERENCES districts,
  name        text NOT NULL,
  name_hi     text NOT NULL,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  UNIQUE (district_id, name)
);

CREATE TABLE farmer_groups (
  id         int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL UNIQUE,
  village_id int NOT NULL REFERENCES villages
);

-- Families may share one phone, so a number can belong to several farmers.
CREATE TABLE farmers (
  id         int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL CHECK (name <> ''),
  name_hi    text,
  phone      text NOT NULL CHECK (phone ~ '^[6-9][0-9]{9}$'),
  village_id int NOT NULL REFERENCES villages,
  group_id   int REFERENCES farmer_groups,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (phone, name)
);
CREATE INDEX farmers_village ON farmers (village_id);
CREATE INDEX farmers_group ON farmers (group_id);

ALTER TABLE farmer_groups ADD COLUMN head_farmer_id int REFERENCES farmers;

-- Size is entered once in bigha or acres, stored in acres, and reused.
CREATE TABLE fields (
  id         int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  farmer_id  int NOT NULL REFERENCES farmers,
  village_id int NOT NULL REFERENCES villages,
  name       text NOT NULL CHECK (name <> ''),
  area_acres numeric(8, 2) NOT NULL CHECK (area_acres > 0),
  said_value numeric(8, 2) NOT NULL CHECK (said_value > 0),
  said_unit  text NOT NULL CHECK (said_unit IN ('BIGHA', 'ACRE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (farmer_id, name),
  UNIQUE (id, farmer_id)
);

CREATE TABLE machines (
  id     int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code   text NOT NULL UNIQUE,
  type   text NOT NULL CHECK (type IN ('TRACTOR', 'SEED_DRILL', 'HARVESTER', 'STRAW_REAPER')),
  name   text NOT NULL,
  active boolean NOT NULL DEFAULT true
);

-- Who did what, when and why.
CREATE TABLE activity_log (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id   int REFERENCES users,
  action    text NOT NULL,
  entity    text NOT NULL,
  entity_id int NOT NULL,
  note      text,
  at        timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX activity_log_entity ON activity_log (entity, entity_id);
