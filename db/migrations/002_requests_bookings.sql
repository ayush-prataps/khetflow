-- What we hire out. HOUR, ACRE and DAY decide how a job is billed.
CREATE TABLE rental_types (
  id               int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code             text NOT NULL UNIQUE,
  name             text NOT NULL,
  name_hi          text NOT NULL,
  unit             text NOT NULL CHECK (unit IN ('HOUR', 'ACRE', 'DAY')),
  rate_paise       bigint NOT NULL CHECK (rate_paise > 0),
  sort_order       int NOT NULL
);

-- Voice notes now, field photos later. The files themselves sit on disk.
CREATE TABLE files (
  id          int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('VOICE_NOTE')),
  mime        text NOT NULL,
  size_bytes  int NOT NULL CHECK (size_bytes > 0),
  path        text NOT NULL UNIQUE,
  uploaded_by int REFERENCES users,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Every call, missed call and voice note. A phone number is enough to save one.
CREATE TABLE requests (
  id            int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source        text NOT NULL CHECK (source IN ('CALL', 'MISSED_CALL', 'VOICE_NOTE', 'WALK_IN')),
  phone         text NOT NULL CHECK (phone ~ '^[6-9][0-9]{9}$'),
  note          text,
  audio_file_id int REFERENCES files,
  received_at   timestamptz NOT NULL DEFAULT app_now(),
  times_called  int NOT NULL DEFAULT 1,
  status        text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'BOOKED', 'CLOSED')),
  closed_reason text,
  taken_by      int REFERENCES users,
  handled_by    int REFERENCES users,
  handled_at    timestamptz,
  CONSTRAINT closed_needs_reason CHECK ((status = 'CLOSED') = (closed_reason IS NOT NULL)),
  CONSTRAINT handled_is_recorded CHECK ((status = 'NEW') = (handled_at IS NULL))
);
CREATE INDEX requests_open ON requests (received_at) WHERE status = 'NEW';
CREATE INDEX requests_phone ON requests (phone);
-- Someone who rings five times stays one line on the list, at the time of the first ring.
CREATE UNIQUE INDEX one_open_missed_call_per_phone ON requests (phone)
  WHERE status = 'NEW' AND source = 'MISSED_CALL';

CREATE SEQUENCE booking_token START 1001;

-- One rental for one farmer. asked_at decides the turn: whoever asked first picks first.
CREATE TABLE bookings (
  id               int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_no         int NOT NULL UNIQUE DEFAULT nextval('booking_token'),
  request_id       int NOT NULL REFERENCES requests,
  farmer_id        int NOT NULL REFERENCES farmers,
  rental_type_id   int NOT NULL REFERENCES rental_types,
  field_id         int,
  crop             text CHECK (crop IN ('SOYBEAN', 'WHEAT', 'OTHER')),
  acres            numeric(8, 2) CHECK (acres > 0),
  wanted_from      date NOT NULL,
  wanted_to        date NOT NULL,
  asked_at         timestamptz NOT NULL,
  unit             text NOT NULL CHECK (unit IN ('HOUR', 'ACRE', 'DAY')),
  rate_paise       bigint NOT NULL CHECK (rate_paise > 0),
  status           text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'CANCELLED')),
  cancelled_reason text,
  created_by       int REFERENCES users,
  created_at       timestamptz NOT NULL DEFAULT app_now(),
  CONSTRAINT field_belongs_to_farmer FOREIGN KEY (field_id, farmer_id) REFERENCES fields (id, farmer_id),
  CONSTRAINT dates_in_order CHECK (wanted_to >= wanted_from),
  CONSTRAINT machine_booking_needs_field
    CHECK (unit = 'DAY' OR (field_id IS NOT NULL AND crop IS NOT NULL AND acres IS NOT NULL)),
  CONSTRAINT cancelled_needs_reason CHECK ((status = 'CANCELLED') = (cancelled_reason IS NOT NULL))
);
CREATE INDEX bookings_queue ON bookings (rental_type_id, asked_at, id) WHERE status = 'WAITING';
CREATE INDEX bookings_farmer ON bookings (farmer_id);
CREATE INDEX bookings_request ON bookings (request_id);
CREATE UNIQUE INDEX one_open_booking_per_field ON bookings (field_id, rental_type_id)
  WHERE status = 'WAITING';

-- Hindi messages to farmers. Saved together with the thing they are about, sent afterwards.
CREATE TABLE messages (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  to_phone   text NOT NULL CHECK (to_phone ~ '^[6-9][0-9]{9}$'),
  farmer_id  int REFERENCES farmers,
  request_id int REFERENCES requests,
  booking_id int REFERENCES bookings,
  kind       text NOT NULL,
  body       text NOT NULL CHECK (body <> ''),
  status     text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'SENT', 'FAILED')),
  created_at timestamptz NOT NULL DEFAULT app_now(),
  sent_at    timestamptz
);
CREATE INDEX messages_recent ON messages (created_at DESC, id DESC);
CREATE INDEX messages_farmer ON messages (farmer_id);
CREATE INDEX messages_unsent ON messages (id) WHERE status = 'WAITING';
