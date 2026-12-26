# Database schema

Status: **approved by Ayush on 26 December.** 35 small tables in total. Each slice adds only the ones it needs.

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

Why a booking can have several jobs: **a job is one promise.** If rain or a breakdown breaks the promise, that job is called off with the reason, its old time stays as history, and the booking gets a new job. If work stops halfway, the finished acres are billed and staff make a new booking for the rest.

## Tables

**Bold** = part of the main story. All tables have an `id`; most have `created_at`.

### People and land (slice 1)

| Table | What it holds | Main columns |
|---|---|---|
| **users** | Staff logins, operators included | name, phone, password_hash, role, pay_per_hour_paise |
| sessions | Who is logged in | token_hash, user_id, expires_at |
| login_attempts | For limiting guesses | phone, address, at, succeeded |
| districts | Bigha size | name, acres_per_bigha |
| **villages** | 40 villages | district_id, name, lat, lng |
| farmer_groups | Groups with an agreed rate | name, village_id, head_farmer_id |
| **farmers** | 1,200 farmers | name, phone, village_id, group_id |
| **fields** | Saved once, in acres | farmer_id, village_id, name, area_acres, said_value, said_unit |

### Work (slices 1-3)

| Table | What it holds | Main columns |
|---|---|---|
| rental_types | What we hire out | name, unit (hour, acre, day), rate_paise, minutes_per_acre |
| rental_type_machines | Machines each rental needs | rental_type_id, machine_type, income_share_pct (slice 5) |
| group_rates | Agreed rates | group_id, rental_type_id, rate_paise |
| **requests** | Every call, missed call, voice note | source, phone, note, audio_file_id, received_at, times_called, status, closed_reason, handled_by, handled_at |
| **bookings** | One rental for one farmer | token_no, request_id, farmer_id, field_id, rental_type_id, crop, acres, wanted_from, wanted_to, **asked_at**, unit, rate_paise, status, cancelled_reason, follow_up_of |
| **jobs** | One visit to a field | booking_id, **planned_start, planned_end** (the promise), **started_at, finished_at** (what happened), status, called_off_reason, meter_start, meter_end, area_acres, stuck_hours, photo_file_id |
| **calendar_blocks** | What each machine or person is held for | machine_id or operator_id, reason (job, leave, rain; later service, breakdown), job_id, starts_at, ends_at |
| job_confirmations | What the farmer saw and answered, never edited | job_id, answer (agreed, not right, not here), signer_name, signature_file_id, note, shown_hours, shown_stuck_hours, shown_acres, shown_amount_paise, answered_at |
| diesel_fills | Every fill | machine_id, job_id, litres, filled_at, filled_by, entry_id |
| files | Photos, signatures and voice notes | kind, type, size, path, uploaded_by |

### Money (slices 3 and 5)

| Table | What it holds | Main columns |
|---|---|---|
| **bills** | One per farmer per season | farmer_id, season. Slice 5: promised_on, share_code |
| **khata_entries** | Every charge, later also every payment, never edited | bill_id, job_id, quantity, unit, rate_paise, amount_paise. Slices 4 and 5: kind, tool_rental_id, payment_id |
| **payments** (slice 5) | Money received | farmer_id, amount_paise, method, upi_ref, received_by, phone_entry_id |

### Tools and upkeep (slice 4)

| Table | What it holds | Main columns |
|---|---|---|
| tools | Each sprayer and pump | tag, type, condition |
| tool_rentals | Out and back in | tool_id, farmer_id, out_at, out_condition, due_on, returned_at, in_condition, deposit_paise, damage_paise; calculated: deposit_used_paise, refund_paise |
| deposit_entries | Farmers' money we are holding, never edited | tool_rental_id, kind (taken, used for damage, returned), amount_paise, method, handled_by, at |
| **machines** | The fleet (created in slice 1) | code, type, name, service_every_hours |
| service_records | Servicing done | machine_id, done_at, meter_reading, labour_paise |
| breakdowns | Reported to fixed | machine_id, job_id, problem, reported_by, reported_at, expected_ready_at, fixed_at, repair_shop_paise (outside labour only, no parts) |
| spare_parts | What we should stock | name, machine_type, min_stock |
| stock_moves | Parts in and out, never edited | part_id, quantity, **total_paise**, **unit_cost_paise** (calculated from the two), reason (bought, used, counted), service_record_id, breakdown_id |

#### Where the ₹1,000 deposit goes

Sprayer taken for 1 day, returned 3 days late, damage ₹1,400:

| Step | Deposit we hold | Farmer owes (khata) | Our income |
|---|---|---|---|
| Hand-over: deposit taken | +1,000 | | |
| Hand-over: 1 day's rent | | +300 | +300 |
| Return: 3 late days | | +900 | +900 |
| Return: damage | | +1,400 | |
| Return: deposit used for damage | -1,000 | -1,000 | |
| Refund | 0 | | |
| **End** | **0** | **1,600** | **1,200** |

With ₹600 damage: ₹600 of the deposit is used, ₹400 is handed back and the farmer owes ₹1,200. The deposit held always ends at zero. Damage money is shown as "damage recovered", next to repair costs and not as rental income.

#### What a machine costs to run

Diesel + operator pay + servicing labour + repair shop + parts used on it.

- Buying a part records the price paid. It costs no machine anything yet; it shows as spares in store.
- Using a part stores its cost on that row at that moment. The row cannot be edited, so later prices never change old figures.
- **Rounding rule:** cost of parts used = value of the stock x quantity used / quantity in stock, rounded to the nearest paisa, half a paisa upwards. The last part takes whatever value is left, so machines and shelf always add up to exactly what was paid.
- That is why the row stores the total and not only the price of one: three belts for ₹1,000 cost ₹333.33 + ₹333.34 + ₹333.33. A unit price alone would lose a paisa.
- A part cannot be used if the store shows none. A belt bought during a breakdown is entered as bought and used in one step.
- A used part must name the service or breakdown, and so the machine.
- Operator pay on a drill or reaper job is split like the income, 50/50.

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
| A breakdown never leaves a job promised on the broken machine (slice 4) | Lock the machine, call off its jobs, then block it, all in one transaction | Yes: 15 breakdowns against 15 new bookings at the same instant, 0 left promised |
| A breakdown calls off only jobs inside the repair time (slice 4) | The same transaction compares each job with the expected ready time | Yes: next day's job stayed until the repair was extended |
| Part costs add up to what was paid | Total stored on every row, part locked while used | Yes: 3,000 random buys and uses, difference 0 paise |
| A real end time is always accepted | Real times sit on the job, outside the clash rule | Yes |
| Deposit used and refund are never typed | Generated columns | Yes: damage of ₹0, ₹600 and ₹1,400 |
| A used part always belongs to a machine | Check constraint | Yes |
| A charge equals quantity x rate | Check constraint | Yes |
| Khata, deposit, stock and confirmation records are never changed | Trigger refuses update and delete | Yes, on the khata and confirmations |
| A tool is with one farmer at most | Unique index on tools not yet returned | Yes |
| A job is charged once | Unique constraint on the job | Yes: the same finish sent 3 times at once, 1 charge |
| One bill per farmer per season | Unique constraint | Yes |
| A finished job has a reading, acres and a photo | Check constraint | Yes |
| A signed answer has a name and a signature | Check constraint | |
| Ringing again keeps one line on the list, at the first time | Unique index on open missed calls per phone | Yes: 10 calls at once, 1 line |
| A field is not booked twice for the same machine | Unique index on waiting and planned bookings | Yes: 8 saves at once, 1 booking |
| A booking's field belongs to its farmer | Foreign key on field + farmer | Yes |
| One straw reaper follow-up per harvest | Unique constraint on `follow_up_of` | |
| A booking has one planned time at most | Unique index on planned jobs per booking | Yes: two managers save one plan, 1 accepted |
| End meter is above start meter, and stuck time fits in between | Check constraint | |

Two things the database does not check. A machine still at work past its time gets no new job that day: the planner sees to that, and an operator cannot start a job while another on the same machine is unfinished. And it does not check that a job's machine and operator are held for the same hours. One function writes both (`store` in `server/rules/plan.ts`).

**Why the drive-time rule needs a lock:** two people can save neighbouring jobs in the same instant, and neither sees the other. We tested without the lock and all 15 pairs were wrongly accepted.

## Built so far

24 of the tables, in `db/migrations/001` to `005`. The clash, drive-time and "one planned time per booking" rules above are now in the app, with tests that fail when a guard is removed.

Small differences from the first plan:
- **requests** has no farmer_id. Two families can share a phone, so the farmer is looked up by number and staff pick the right one.
- **requests** counts repeat calls (times_called) and says who dealt with it and when.
- **bookings** keeps the reason when cancelled.
- **bookings** has no out_of_turn_reason, because nobody can be moved up at all.
- **group_rates** has no dates. A booking copies its rate, so changing or removing a rate never touches earlier bookings.
- **calendar_blocks** also holds rain, on every machine, so the same rule keeps jobs off wet days.
- No settings table. Working hours are in one file, `shared/plan.ts`.
- **jobs** has no reason for stuck time. The statement names one reason, wet soil.
- **job_confirmations** has no farmer_said_acres. The booking and the field already keep what the farmer said.
- **bills** has the season as text, worked out from the day the job was finished (`seasonOf` in `shared/job.ts`). So there is no seasons table.
- **khata_entries** holds only job charges so far. Payments join in slice 5.
- **diesel_fills** has no cost yet. It comes with the running cost of a machine in slice 5.

## Conventions

- Money: whole paise in `bigint`, never decimals in JavaScript.
- Area: acres with 2 decimals. Meter: hours with 1 decimal.
- Balances, stock and turn in the queue are calculated from history, never stored.
- The app is in English. The Hindi words of the one confirmation message are in `server/messaging/hindi.ts`, not in tables.
- Time: stored with time zone, shown in Indian time. Rules that need "now" ask one database function, so tests can set the clock.

## Status words

- Request: new, booked, closed
- Booking: waiting, scheduled, done, cancelled
- Job: planned, started, held (the farmer has not confirmed), done, called off
