# Architecture

Status: **proposed, waiting for approval.** Reasons and rejected options are in [DECISIONS.md](DECISIONS.md).

## The whole system in one picture

```mermaid
flowchart TD
  A[Office laptop: manager, owner] --> N
  B[Phone on Wi-Fi: operator, mechanic] --> N
  C[Farmer: no login. Queue page and bill link] --> N
  subgraph N[One Next.js app]
    S[Screens] --> P[API: check login, role and input]
    P --> R[Business rules: one file per rule]
  end
  R --> D[(PostgreSQL: data + clash and money guards)]
  R --> F[Photos and voice notes on local disk]
  R --> O[Message outbox: simulated SMS, WhatsApp]
```

One program and one database. Nothing needs the internet.

## How a request flows

Example: the manager saves a booking.

1. **Screen** checks the form and calls `POST /api/bookings`.
2. **API route** checks login, role and input. It has no business rules.
3. **Business rule file** opens one database transaction: saves the booking, its place in the queue and the Hindi message together.
4. **Database** has the last word. If a rule is broken it refuses, and nothing is saved.
5. **API route** turns the result or the error into a plain-language answer.

Pages that only show data call the same rule files directly on the server.

## Folders

```
db/migrations/     numbered SQL files: the schema
db/seed/           repeatable demo data
src/app/           screens, and api/ for the routes
src/components/    shared buttons, tables, forms
src/server/        business rules, one folder per area (bookings, planning, khata, tools ...)
src/shared/        input checks and formatting used by both browser and server
tests/             money, planning and permission tests on a real test database
```

## Stack

| Part | Choice |
|---|---|
| App and API | Next.js, React, TypeScript |
| Database | PostgreSQL 17, plain SQL migrations |
| Queries | Kysely (typed SQL) with `pg` |
| Input checks | Zod, same rules in browser and server |
| Styling | Tailwind CSS, our own small set of components, one bundled font covering Hindi and English |
| Login | Our own: Node's built-in password hashing, sessions in the database, secure cookie |
| Tests | Vitest against a real test database |

## Screens per role

| Role | Screens |
|---|---|
| Manager | Today, Requests, Farmers, Plan (day view), Queue, Tools, Bills and dues, Messages |
| Operator (phone) | My jobs, Job sheet, Report breakdown, My hours |
| Mechanic (phone) | Breakdowns, Servicing, Spare parts |
| Owner | Overview, Machines, Money owed, Operator pay, Loans and subsidy, Rates. Can also open every manager screen |
| Anyone, no login | Queue page (name, village, turn; no phone numbers), own bill by private link |

## Planning

**The rule for farmers:** whoever asked first picks first.

The planner takes waiting bookings in the order they were asked. Each gets the earliest time, on or after the day the farmer wants, when every needed machine and an operator are free, drive time included. The manager sees the plan before saving it.

**When plans break**, there is one flow for all three causes:

```mermaid
flowchart LR
  X[Rain / operator away / breakdown] --> Y[Block the calendar] --> Z[Affected jobs return to their place in the queue] --> W[Planner proposes new times] --> V[Manager checks and saves] --> U[Farmers get Hindi messages]
```

- Rain: every job from that day on is planned again in the same order, so rained-off farmers go first on the next dry day.
- Operator away or breakdown: only that person's or machine's jobs move, to another free operator or machine at the same time if possible.
- Farmers get a message only if their time changed.

## Weak network and offline

Room for offline is left from the start, because it is hard to add later. Built in slice 3:

- Each operator step gets an ID on the phone. If the phone sends it twice, the server saves it once.
- Each step carries the time it happened, not only the time it arrived.
- Entries are kept on the phone until the server confirms them, then sent again automatically. Photos are shrunk first.

This survives the network dropping while the page is open. **Opening** the app with no network at all needs a browser feature that only works over HTTPS or on `localhost`. A phone on `http://192.168.x.x` does not qualify. That extra step belongs to the innovation decision.

## Simulated parts

| Real world | In KhetFlow |
|---|---|
| SMS and WhatsApp | Messages are written to an outbox screen and marked "simulated" |
| Incoming missed call | A button (and an API endpoint) that creates the request |
| WhatsApp voice note | Staff attach the audio file |
| UPI | Staff record the UPI reference number. No money moves |

Each sits behind one small interface, so a real provider replaces one file.

## Security

Role check inside every API route, not only hidden buttons. Operators see only their own jobs. Uploads limited by size and real file type, stored outside the public folder. Login attempts limited per phone number and per device address. Private bill links use long random codes.

## Slice plan

Clock times assume a 9 AM start on 26 December.

| Slice | Time | You can show |
|---|---|---|
| 0 Design | 9:00 - 10:30 | These documents |
| 1 Requests and bookings | 10:30 - 13:30 | Missed call to booking to Hindi message; sarpanch's twenty families; first "Today" page |
| 2 Planning | 13:30 - 17:00 | Day view, clash refused, public queue, group rate, one flow for rain, leave and breakdown |
| 3 Job to payment | 17:00 - 20:30 | Operator phone job sheet, bill, part payment, khata, reminders |
| 4 Tools and upkeep | 20:30 - 23:00 | Tool return with damage, service by engine hours, spares, mechanic alert, straw reaper follow-up |
| 5 Owner | 23:00 - 1:00 | Machine earnings, idle time, dues by village, pay, EMIs, subsidy, sharing |
| Audit | 1:00 - 3:00 | Every requirement checked |
| Innovation | 3:00 - 6:00 | Only if the audit passes and you choose it |
| Freeze and video | 6:00 - 9:00 | Fixes, video |

Two changes from the brief:

- Moving jobs after a breakdown or an operator's absence shifts from slice 4 to slice 2, because it is the same code as rain.
- The "Today" page starts in slice 1 and grows, so the owner's view is never missing when evaluators visit.

In slice 1 the Hindi message confirms the request and queue number. From slice 2 a second message gives the date and time.
