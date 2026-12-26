# Database schema

Status: **proposed, waiting for approval.** 36 small tables in total. Each slice adds only the ones it needs.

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

Why a booking can have several jobs: rain or a breakdown can stop work halfway. The finished acres are billed, and the rest is a second visit.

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
| **requests** | Every call, missed call, voice note | source, phone, farmer_id, note, audio_file_id, received_at, status, closed_reason |
| **bookings** | One rental for one farmer | token_no, request_id, farmer_id, field_id, rental_type_id, crop, acres, wanted_from, wanted_to, **asked_at**, unit, rate_paise, status, follow_up_of, out_of_turn_reason |
| **jobs** | One visit to a field | booking_id, starts_at, ends_at, status, meter_start, meter_end, area_acres, lost_hours, lost_reason, photo_file_id, confirmed_at, dispute_note |
| **calendar_blocks** | Every reason a machine or person is busy | machine_id or operator_id, reason (job, leave, service, breakdown), job_id, starts_at, ends_at |
| schedule_changes | Why a time moved | job_id, reason, old_start, new_start, note, changed_by |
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
| tool_rentals | Out and back in | tool_id, farmer_id, out_at, out_condition, due_on, returned_at, in_condition, deposit_paise, damage_paise |
| **machines** | The fleet (created in slice 1) | code, type, name, service_every_hours |
| service_records | Servicing done | machine_id, done_at, meter_reading, labour_paise |
| breakdowns | Reported to fixed | machine_id, job_id, problem, reported_by, reported_at, ready_at, fixed_at, cost_paise |
| spare_parts | What we should stock | name, machine_type, min_stock |
| stock_moves | Parts in and out, never edited | part_id, quantity, reason, service_record_id, breakdown_id |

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
| Machine, operator and job always show the same time | Foreign key on job + start + end; moving the job moves its blocks | Yes |
| A charge equals quantity x rate | Check constraint | Yes |
| Khata entries are never changed | Trigger refuses update and delete | Yes |
| A tool is with one farmer at most | Unique index on tools not yet returned | Yes |
| A job is charged once | Unique index on job charges | |
| One bill per farmer per season | Unique constraint | |
| One straw reaper follow-up per harvest | Unique constraint on `follow_up_of` | |
| End meter is not below start meter | Check constraint | |

**Why the drive-time rule needs a lock:** two people can save neighbouring jobs in the same instant, and neither sees the other. We tested without the lock and all 15 pairs were wrongly accepted.

## Conventions

- Money: whole paise in `bigint`, never decimals in JavaScript.
- Area: acres with 2 decimals. Meter: hours with 1 decimal.
- Balances, stock and turn in the queue are calculated from history, never stored.
- Time: stored with time zone, shown in Indian time.

## Status words

- Request: new, booked, closed
- Booking: waiting, scheduled, done, cancelled
- Job: planned, started, waiting for farmer, disputed, confirmed, called off
