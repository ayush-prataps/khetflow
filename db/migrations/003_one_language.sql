-- The app is in English. The one Hindi message has its own words in server/messaging/hindi.ts.
ALTER TABLE districts    DROP COLUMN name_hi;
ALTER TABLE villages     DROP COLUMN name_hi;
ALTER TABLE farmers      DROP COLUMN name_hi;
ALTER TABLE rental_types DROP COLUMN name_hi;
