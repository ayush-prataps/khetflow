-- Farmers open their own page with their phone number and a 4-digit PIN. Only the hash is kept.
-- Families sharing one phone each have their own PIN, so the PIN decides whose page opens.
ALTER TABLE farmers ADD COLUMN pin_hash text;
ALTER TABLE sessions
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN farmer_id int REFERENCES farmers ON DELETE CASCADE,
  ADD CONSTRAINT session_has_one_person CHECK (num_nonnulls(user_id, farmer_id) = 1);

ALTER TABLE requests DROP CONSTRAINT requests_source_check;
ALTER TABLE requests ADD CONSTRAINT requests_source_check
  CHECK (source IN ('CALL', 'MISSED_CALL', 'VOICE_NOTE', 'WALK_IN', 'FARMER_PAGE'));

-- A machine booking gets its time when it is made. Only tools wait, for someone to collect them.
CREATE UNIQUE INDEX one_open_tool_booking ON bookings (farmer_id, rental_type_id)
  WHERE status = 'WAITING' AND unit = 'DAY';

-- The straw reaper after a harvest, or the rest of a field left half done. Made once each.
ALTER TABLE bookings
  ADD COLUMN follow_up_of int REFERENCES bookings,
  ADD CONSTRAINT one_follow_up_each UNIQUE (follow_up_of, rental_type_id);

ALTER TABLE calendar_blocks DROP CONSTRAINT calendar_blocks_reason_check;
ALTER TABLE calendar_blocks ADD CONSTRAINT calendar_blocks_reason_check
  CHECK (reason IN ('JOB', 'LEAVE', 'RAIN', 'REPAIR'));
