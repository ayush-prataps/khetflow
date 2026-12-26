# Database schema

Status: **approved by Ayush on 26 December.** 34 small tables in total: 29 are built, 5 come with slice 5 (one less than first planned, because deposits need no table of their own). Each slice adds only the ones it needs.

## Draw this first: the main story (12 boxes)

```mermaid
erDiagram
  VILLAGES ||--o{ FARMERS : "home of"
  VILLAGES ||--o{ FIELDS : contains
  FARMERS ||--o{ FIELDS : owns
  REQUESTS ||--o{ BOOKINGS : becomes
  FARMERS ||--o{ BOOKINGS : makes
  FIELDS ||--o{ BOOKINGS : "is for"
  BOOKINGS ||--o{ JOBS : "done in visits"
  JOBS ||--o{ CALENDAR_BLOCKS : reserves
  MACHINES ||--o{ CALENDAR_BLOCKS : "busy in"
  USERS ||--o{ CALENDAR_BLOCKS : "busy in"
  FARMERS ||--o{ BILLS : "one per season"
  BILLS ||--o{ KHATA_ENTRIES : lists
  JOBS |o--o{ KHATA_ENTRIES : charges
  PAYMENTS |o--o{ KHATA_ENTRIES : pays
```

Read it aloud: a **request** becomes **bookings**. A booking is done in one or more **jobs**. A job reserves machines and an operator through **calendar blocks**. A finished job adds a charge to the farmer's **bill**, and a **payment** reduces it.

Why a booking can have several jobs: **a job is one promise.** If rain or a breakdown breaks the promise, that job is called off with the reason, its old time stays as history, and the booking gets a new job. If work stops halfway, the finished acres are billed and the rest gets its own booking by itself.

## Tables

**Bold** = part of the main story. All tables have an `id`; most have `created_at`.

### People and land (slice 1)

| Table | What it holds | Main columns |
|---|---|---|
| **users** | Staff logins, operators included | name, phone, password_hash, role, pay_per_hour_paise |
| sessions | Who is logged in | token_hash, user_id or farmer_id, expires_at |
| login_attempts | For limiting guesses | phone, address, at, succeeded |
| districts | Bigha size | name, acres_per_bigha |
| **villages** | 15 villages in the demo data | district_id, name, lat, lng |
| farmer_groups | Groups with an agreed rate | name, village_id, head_farmer_id |
| **farmers** | 500 farmers in the demo data | name, phone, village_id, group_id, pin_hash |
| **fields** | Saved once, in acres | farmer_id, village_id, name, area_acres, said_value, said_unit |

### Work (slices 1-3)

| Table | What it holds | Main columns |
|---|---|---|
| rental_types | What we hire out | name, unit (hour, acre, day), rate_paise, minutes_per_acre |
| rental_type_machines | Machines each rental needs | rental_type_id, machine_type, income_share_pct (slice 5) |
| group_rates | Agreed rates | group_id, rental_type_id, rate_paise |
| **requests** | Every call, missed call, voice note | source, phone, note, audio_file_id, received_at, times_called, status, closed_reason, handled_by, handled_at |
| **bookings** | One rental for one farmer | token_no, request_id, farmer_id, field_id, rental_type_id, crop, acres, wanted_from, wanted_to (days a tool is wanted), **asked_at**, unit, rate_paise, status, cancelled_reason, follow_up_of |
| **jobs** | One visit to a field | booking_id, **planned_start, planned_end** (the promise), **started_at, finished_at** (what happened), status, called_off_reason, meter_start, meter_end, area_acres, stuck_hours, photo_file_id |
| **calendar_blocks** | What each machine or person is held for | machine_id or operator_id, reason (job, leave, rain, repair), job_id, starts_at, ends_at |
| job_confirmations | What the farmer saw and answered, never edited | job_id, answer (agreed, not right, not here), signer_name, signature_file_id, note, shown_hours, shown_stuck_hours, shown_acres, shown_amount_paise, answered_at |
| diesel_fills | Every fill | machine_id, job_id, litres, filled_at, filled_by, entry_id |
| files | Photos of fields and damaged tools, signatures, voice notes | kind, type, size, path, uploaded_by |

### Money (slices 3 and 5)

| Table | What it holds | Main columns |
|---|---|---|
| **bills** | One per farmer per season | farmer_id, season. Slice 5: promised_on, share_code |
| **khata_entries** | Every charge, later also every payment, never edited | bill_id, kind (job, tool rent, tool late, tool damage), job_id or tool_rental_id, quantity, unit, rate_paise, amount_paise. Slice 5: payment_id |
| **payments** (slice 5) | Money received | farmer_id, amount_paise, method, upi_ref, received_by, phone_entry_id |

### Tools and upkeep (slice 4)

| Table | What it holds | Main columns |
|---|---|---|
| tools | Each sprayer and pump | tag, rental_type_id, condition |
| tool_rentals | Out and back in | booking_id, tool_id, rate_paise, deposit_paise, out_at, out_condition, due_on, returned_at, in_condition, damage_note, damage_paise, damage_photo_id, reminded_at; calculated: deposit_used_paise, refund_paise |
| **machines** | The fleet (created in slice 1) | code, type, name, active, service_every_hours |
| service_records | Servicing done | machine_id, done_at, meter_reading, labour_paise, done_by |
| breakdowns | Reported to fixed | machine_id, job_id, problem, reported_by, reported_at, ready_on, fixed_at, fixed_by, repair_shop_paise (outside labour only, no parts) |
| spare_parts | What we should stock | name, machine_type, min_stock, price_paise (the last price paid) |
| stock_moves | Parts in and out, never edited | part_id, reason (bought, used), quantity, price_paise, service_record_id or breakdown_id |

#### Where the ₹1,000 deposit goes

Pump taken for 2 days, returned 7 days late, damage ₹1,300:

| Step | Deposit we hold | On the bill |
|---|---|---|
| Hand-over: deposit taken | +1,000 | |
| Return: 2 days' rent | | 600 |
| Return: 7 late days | | 2,100 |
| Return: damage, first out of the deposit | -1,000 | 300 |
| Refund | 0 | |
| **End** | **0** | **3,000** |

With ₹600 damage, ₹400 goes back to the farmer and nothing for damage is on the bill. There is no list of deposit entries: the rental holds the deposit, what was used and what went back, and the last two are calculated by the database.

#### What a machine costs to run

Diesel + operator pay + servicing labour + repair shop + parts used on it. The Machines page shows the last three as "spent on upkeep". Diesel and pay join in slice 5.

- Buying a part sets its price. It costs no machine anything yet.
- Using a part stores that price on the row. The row cannot be edited, so later prices never change old figures.
- **Limit of this simple rule:** when prices change, the parts on all machines can add up to a little more or less than what was paid.
- A used part must name the service or breakdown, and so the machine.

### Owner (slice 5)

| Table | What it holds | Main columns |
|---|---|---|
| operator_payouts | Pay given | operator_id, amount_paise, paid_on |
| loans, loan_instalments | EMIs | machine_id, lender, emi_paise; due_on, paid_on |
| subsidy_claims | The 40% claim | machine_id, machine_cost_paise, percent, stage, applied_on, received_on |

### Shared

| Table | What it holds |
|---|---|
| messages | Hindi outbox: phone, text, about what, status |
| activity_log | Who did what, when and why |

## Rules the database itself enforces

These hold even if our code has a bug. The ones marked "tested" were tried in a throwaway database on 26 December before being proposed.

| Rule | How | Tested |
|---|---|---|
| A machine cannot be in two places at once | Exclusion constraint on `machine_id` + time range | Yes: 30 saves at once, 1 succeeded |
| An operator cannot either; leave counts as busy | Same constraint on `operator_id` | Yes |
| There must be time to drive from the previous job and to the next one | Trigger that locks the machine or operator, then compares the gap with the drive time | Yes: 15 pairs saved at once, 0 double promises |
| A breakdown never leaves a job promised on the broken machine | Lock the machine, call off its jobs, then block it, all in one transaction | Yes: 15 breakdowns against 15 new bookings at the same instant, 0 left promised |
| A breakdown calls off only jobs inside the repair time | The same transaction compares each job with the expected ready time | Yes: next day's job stayed until the repair was extended |
| More parts are never used than there are | Trigger locks the part, then adds up its history | Yes |
| A machine has one open breakdown at most | Unique index on breakdowns not yet fixed | Yes: reported twice at once, 1 saved |
| A login belongs to one person, staff or farmer | Check constraint | |
| A real end time is always accepted | Real times sit on the job, outside the clash rule | Yes |
| Deposit used and refund are never typed | Generated columns | Yes: damage of ₹0, ₹600 and ₹1,300 |
| A used part always belongs to a machine | Check constraint | Yes |
| A charge equals quantity x rate | Check constraint | Yes |
| Khata, stock and confirmation records are never changed | Trigger refuses update and delete | Yes |
| A tool is with one farmer at most | Unique index on tools not yet returned | Yes |
| A job is charged once | Unique constraint on the job | Yes: the same finish sent 3 times at once, 1 charge |
| One bill per farmer per season | Unique constraint | Yes |
| A finished job has a reading, acres and a photo | Check constraint | Yes |
| A signed answer has a name and a signature | Check constraint | |
| Ringing again keeps one line on the list, at the first time | Unique index on open missed calls per phone | Yes: 10 calls at once, 1 line |
| A field is not booked twice for the same machine | Unique index on waiting and planned bookings | Yes: 8 saves at once, 1 booking |
| A booking's field belongs to its farmer | Foreign key on field + farmer | Yes |
| One straw reaper per harvest, one booking for the rest of a field | Unique constraint on `follow_up_of` + rental type | Yes: the same finish sent twice, 1 booking |
| A farmer waits once for each kind of tool | Unique index on open tool bookings | |
| A booking has one planned time at most | Unique index on planned jobs per booking | Yes: rain pressed twice at once, 1 time each |
| End meter is above start meter, and stuck time fits in between | Check constraint | |

Two things the database does not check. A machine still at work past its time gets no new job that day: the search for free times sees to that, and an operator cannot start a job while another on the same machine is unfinished. And it does not check that a job's machine and operator are held for the same hours. One function writes both, in `server/rules/calendar.ts`.

**Why the drive-time rule needs a lock:** two people can save neighbouring jobs in the same instant, and neither sees the other. We tested without the lock and all 15 pairs were wrongly accepted.

## Built so far

29 of the tables, in `db/migrations/001` to `007`. The clash, drive-time and "one planned time per booking" rules above are now in the app, with tests that fail when a guard is removed.

Small differences from the first plan:
- **requests** has no farmer_id. Two families can share a phone, so the farmer is looked up by number and staff pick the right one.
- **requests** counts repeat calls (times_called) and says who dealt with it and when.
- **bookings** keeps the reason when cancelled.
- **bookings** has no out_of_turn_reason, because nobody can be moved up at all.
- **group_rates** has no dates. A booking copies its rate, so changing or removing a rate never touches earlier bookings.
- **calendar_blocks** also holds rain, on every machine, so the same rule keeps jobs off wet days.
- No settings table. Working hours are in one file, `shared/days.ts`.
- **jobs** has no reason for stuck time. The statement names one reason, wet soil.
- **job_confirmations** has no farmer_said_acres. The booking and the field already keep what the farmer said.
- **bills** has the season as text, worked out from the day the job was finished (`seasonOf` in `shared/job.ts`). So there is no seasons table.
- **khata_entries** holds charges for jobs and tools. Payments join in slice 5.
- **diesel_fills** has no cost yet. It comes with the running cost of a machine in slice 5.

**Added on 26 December, following from Ayush's answers:**
- For the farmer login: `farmers.pin_hash`, `sessions.farmer_id`, and "farmer page" as a source of a request.
- For what books itself: `bookings.follow_up_of`, unique together with the rental type.
- For breakdowns on the one calendar: the reason "repair", and `breakdowns.ready_on` as a day, not an hour.
- For tools on the bill: `khata_entries.kind` and `tool_rental_id`, and "tool photo" as a kind of file.
- **deposit_entries** was dropped before it was built.

## Conventions

- Money: whole paise in `bigint`, never decimals in JavaScript.
- Area: acres with 2 decimals. Meter: hours with 1 decimal.
- Balances, stock and the place in line for a tool are calculated from history, never stored.
- Staff screens are in English. Hindi words are in `server/messaging/hindi.ts` and `client/src/lib/words.ts`, not in tables.
- Time: stored with time zone, shown in Indian time. Rules that need "now" ask one database function, so tests can set the clock.

## Status words

- Request: new, booked, closed
- Booking: scheduled (has a time), waiting (a tool not collected yet), done, cancelled
- Job: planned, started, held (the farmer has not confirmed), done, called off
