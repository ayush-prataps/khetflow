# Database schema

Status: **approved by Ayush on 26 December.** 37 small tables in total. Each slice adds only the ones it needs.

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

Why a booking can have several jobs: **a job is one promise.** If rain or a breakdown breaks the promise, that job is called off with the reason, its old time stays as history, and the booking gets a new job. If work stops halfway, the finished acres are billed and the rest is a second job.

## Tables

**Bold** = part of the main story. All tables have an `id`; most have `created_at`.

### People and land (slice 1)

| Table | What it holds | Main columns |
|---|---|---|
| **users** | Staff logins, operators included | name, phone, password_hash, role, pay_per_hour_paise |
| sessions | Who is logged in | token_hash, user_id, expires_at |
| login_attempts | For limiting guesses | phone, address, at, succeeded |
| districts | Bigha size | name, acres_per_bigha |
| **villages** | 40 villages | district_id, name, name_hi, lat, lng |
| farmer_groups | Groups with an agreed rate | name, village_id, head_farmer_id |
| **farmers** | 1,200 farmers | name, name_hi, phone, village_id, group_id |
| **fields** | Saved once, in acres | farmer_id, village_id, name, area_acres, said_value, said_unit |

### Work (slices 1-3)

| Table | What it holds | Main columns |
|---|---|---|
| rental_types | What we hire out | name, name_hi, unit (hour, acre, day), rate_paise, minutes_per_acre |
| rental_type_machines | Machines each rental needs | rental_type_id, machine_type, income_share_pct |
| group_rates | Agreed rates | group_id, rental_type_id, rate_paise, valid_from, valid_to |
| seasons | Kharif, Rabi | name, starts_on, ends_on |
| **requests** | Every call, missed call, voice note | source, phone, note, audio_file_id, received_at, times_called, status, closed_reason, handled_by, handled_at |
| **bookings** | One rental for one farmer | token_no, request_id, farmer_id, field_id, rental_type_id, crop, acres, wanted_from, wanted_to, **asked_at**, unit, rate_paise, status, cancelled_reason, follow_up_of, out_of_turn_reason |
| **jobs** | One visit to a field | booking_id, **planned_start, planned_end** (the promise), **started_at, finished_at** (what happened), status, called_off_reason, meter_start, meter_end, area_acres, lost_hours, lost_reason, photo_file_id |
| **calendar_blocks** | What each machine or person is held for | machine_id or operator_id, reason (job, leave, service, breakdown), job_id, starts_at, ends_at |
| job_confirmations | What the farmer agreed to, never edited | job_id, answer (agreed, not right, not present), signer_name, signer_relation, signature_file_id, farmer_said_acres, shown_hours, shown_lost_hours, shown_acres, shown_amount_paise, answered_at |
| diesel_fills | Every fill | machine_id, job_id, litres, cost_paise, meter_reading |
| files | Photos and voice notes | kind, type, size, path, uploaded_by |

### Money (slice 3)

| Table | What it holds | Main columns |
|---|---|---|
| **bills** | One per farmer per season | bill_no, farmer_id, season_id, promised_on, share_code |
| **khata_entries** | Every charge and payment, never edited | bill_id, kind, job_id, tool_rental_id, payment_id, description, quantity, unit, rate_paise, amount_paise, reverses_id |
| **payments** | Money received | farmer_id, amount_paise, method, upi_ref, received_by, phone_entry_id |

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
| settings | Working hours and similar choices |

## Rules the database itself enforces

These hold even if our code has a bug. The ones marked "tested" were tried in a throwaway database on 26 December before being proposed.

| Rule | How | Tested |
|---|---|---|
| A machine cannot be in two places at once | Exclusion constraint on `machine_id` + time range | Yes: 30 saves at once, 1 succeeded |
| An operator cannot either; leave counts as busy | Same constraint on `operator_id` | Yes |
| There must be time to drive from the previous job and to the next one | Trigger that locks the machine or operator, then compares the gap with the drive time | Yes: 15 pairs saved at once, 0 double promises |
| A breakdown never leaves a job promised on the broken machine | Lock the machine, call off its jobs, then block it, all in one transaction | Yes: 15 breakdowns against 15 new bookings at the same instant, 0 left promised |
| A breakdown calls off only jobs inside the repair time | The same transaction compares each job with the expected ready time | Yes: next day's job stayed until the repair was extended |
| A machine or operator on an overdue, unfinished job takes no new jobs that day | Trigger | Yes: same day refused, next day accepted |
| "Running late" holds the machine even if someone books at the same instant | Lock, move the next jobs, stretch the hold | Yes: 15 pairs at once, all 15 held |
| Part costs add up to what was paid | Total stored on every row, part locked while used | Yes: 3,000 random buys and uses, difference 0 paise |
| A real end time is always accepted | Real times sit on the job, outside the clash rule | Yes |
| Deposit used and refund are never typed | Generated columns | Yes: damage of ₹0, ₹600 and ₹1,400 |
| A used part always belongs to a machine | Check constraint | Yes |
| A charge equals quantity x rate | Check constraint | Yes |
| Khata, deposit, stock and confirmation records are never changed | Trigger refuses update and delete | Yes, on the khata |
| A tool is with one farmer at most | Unique index on tools not yet returned | Yes |
| A job is charged once | Unique index on job charges | |
| One bill per farmer per season | Unique constraint | |
| Ringing again keeps one line on the list, at the first time | Unique index on open missed calls per phone | Yes: 10 calls at once, 1 line |
| A field is not booked twice for the same machine | Unique index on waiting bookings | Yes: 8 saves at once, 1 booking |
| A booking's field belongs to its farmer | Foreign key on field + farmer | Yes |
| One straw reaper follow-up per harvest | Unique constraint on `follow_up_of` | |
| End meter is not below start meter | Check constraint | |

One thing the database does not check: that a job's machine and operator are held for the same hours. One function writes both, and a test covers it.

**Why the drive-time rule needs a lock:** two people can save neighbouring jobs in the same instant, and neither sees the other. We tested without the lock and all 15 pairs were wrongly accepted.

## Built so far

Slice 1 added 16 of the tables, in `db/migrations/001` and `002`. Small differences from the first plan:
- **requests** has no farmer_id. Two families can share a phone, so the farmer is looked up by number and staff pick the right one.
- **requests** counts repeat calls (times_called) and says who dealt with it and when.
- **bookings** keeps the reason when cancelled.
- Columns that later slices need, such as minutes_per_acre, arrive with those slices.

## Conventions

- Money: whole paise in `bigint`, never decimals in JavaScript.
- Area: acres with 2 decimals. Meter: hours with 1 decimal.
- Balances, stock and turn in the queue are calculated from history, never stored.
- Hindi names (`name_hi`) are used only inside messages to farmers. No screen, form or search shows them. A farmer without one is greeted by the name as typed.
- Time: stored with time zone, shown in Indian time. Rules that need "now" ask one database function, so tests can set the clock.

## Status words

- Request: new, booked, closed
- Booking: waiting, scheduled, done, cancelled
- Job: planned, started, waiting for farmer, disputed, confirmed, called off
