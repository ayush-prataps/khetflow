# Architecture

Status: **approved by Ayush on 26 December**, made simpler the same evening after his mentor's feedback. Reasons and rejected options are in [DECISIONS.md](DECISIONS.md).

## The whole system in one picture

```mermaid
flowchart TD
  A[Office laptop: manager, owner] --> N
  B[Phone on Wi-Fi: operator, mechanic] --> N
  C[Farmer's phone: own page with a PIN, or what is free without a login] --> N
  N[React screens in the browser] --> P
  subgraph E[Express server]
    P[API: check login, role and input] --> R[Business rules: one file per rule]
  end
  R --> D[(PostgreSQL: data + clash and money guards)]
  R --> F[Photos and voice notes on local disk]
  R --> O[Message outbox: simulated SMS, WhatsApp]
```

Three parts: React in the browser, Express in the middle, PostgreSQL underneath. The browser never talks to the database. Nothing needs the internet.

## How a request flows

Example: a booking, from the manager's screen or the farmer's own phone.

1. **React screen** checks the form and calls `POST /api/bookings`.
2. **Express route** checks login, role and input. It has no business rules.
3. **Business rule file** opens one database transaction: saves the booking, the promised machine, operator and time, and the Hindi message together.
4. **Database** has the last word. If a rule is broken it refuses, and nothing is saved.
5. **Express** turns the result or the error into a plain-language answer.

Pages that only show data go the same way with `GET`. There is no second path to the database.

## Folders

```
db/migrations/     numbered SQL files: the schema
db/seed/           repeatable demo data
client/            React app: pages, and shared buttons, tables, forms
server/routes/     Express routes: login, role and input checks
server/rules/      business rules, one file per area (bookings, calendar, tools, farmers, login ...)
server/messaging/  the Hindi messages, and the simulated sender behind one small interface
shared/            input checks and formatting used by both client and server
tests/             run the real app against a real test database
```

## Stack

| Part | Choice |
|---|---|
| Screens | React with TypeScript, built by Vite. React Router for pages, TanStack Query for loading, errors and refresh |
| API | Express 5 with TypeScript |
| Database | PostgreSQL 17, plain SQL migrations |
| Queries | Kysely (typed SQL) with `pg` |
| Input checks | Zod, same rules in client and server |
| Styling | Tailwind CSS, our own small set of components, one bundled font covering Hindi and English |
| Login | Our own: Node's built-in password hashing, sessions in the database, secure cookie |
| Tests | Vitest against a real test database |

While building, one command starts both the React app and Express. For the demo, Express also serves the finished React app, so laptop and phone open one address.

## Screens per user

Five users, fixed from the start. All use the same login page, and the server decides which app opens.

| User | Logs in with | Screens |
|---|---|---|
| Manager | Password | Today, Calls, New booking, Calendar, Tools, Machines (with service, spare parts and prices), Bills, Farmers, Diesel, Messages |
| Owner | Password | Every manager screen, plus Staff, changing prices, bigha sizes and agreed rates, adding and removing machines, deleting a group, the diesel price, and Business: numbers, operator pay, loans and subsidy |
| Operator (phone) | Password | My jobs, Job sheet, Machine broke down, Take payment |
| Mechanic (phone) | Password | One page: broken now, service, spare parts |
| Farmer (phone) | 4-digit PIN | Hindi or English, one thing on each screen: my work, book, my bill, my messages |
| Anyone | Nothing | What is free and who comes when. Names and villages, no phone numbers |

## Booking and the calendar

```mermaid
flowchart LR
  A[Call, missed call or voice note] --> B[Book: seven days, each with its first free time]
  F[Farmer's own phone] --> D[Book: machine, day, start and end]
  B --> C[Calendar and Hindi message, saved together]
  D -->|free| C
  E[That day's busy and free hours, one tap to take one] --> D
  D -->|not free| E
```

**Booking is planning.** There is no second step. After "Book" the office lands on the calendar at the day of the job. A note on top says who, when, which machine and which operator, and the new job is marked "Just booked". A sprayer or pump lands on the Tools page in the same way (`client/src/components/JustBooked.tsx`).

**The rule for farmers:** whoever books first chooses first. Nobody already booked is moved for someone else.

- `server/rules/finder.ts` finds the first time on a day when every needed machine and an operator are free, drive time included. Among machines free at that time, a tractor and the operator already on it that day stay together, then the shortest drive wins. It has no database in it: calendar in, times out.
- **The farmer's own hours:** `placeBetween` takes the first free time inside them. If there is none, the answer is "not free" and nothing is saved. The day's busy and free hours come from `dayPlan` in `server/rules/calendar.ts`, both before booking and with a "not free".
- **The Calendar page** gets three days in one request and shows each job once, sorted by time.
- Saving takes a lock on the calendar and looks again. If someone else took that time a second earlier, the screen says so and shows the new times.
- The database has the last word. If our code ever made a mistake, it would refuse the save.
- Sprayers and pumps have no hours. A farmer books the days, and if none is here the farmer stands in a line, first asked first.

**One flow for rain, an operator away and a breakdown** (`closeAndMove` in `server/rules/calendar.ts`):

```mermaid
flowchart LR
  A[Close the days] --> B[Call off only the jobs in them] --> C{Free within 7 days?}
  C -- same time, other machine or operator --> S[Swap, no message]
  C -- another time --> D[New time, Hindi message]
  C -- no --> E[Booking cancelled, Hindi message]
```

- All in one transaction. Whoever asked first gets the first free time.
- Jobs on other days keep their time to the minute.
- The old job stays as history with its reason.
- A breakdown closes the machine until the day it should be ready. The mechanic can say "Needs more time", which runs the same flow again.
- **What books itself:** the acres left over from a half-finished field, with the farmer's first turn, and the straw reaper after every harvest. If there is no free time in a month, the office gets a call to make instead.

## From the field to the bill

```mermaid
flowchart LR
  A[Start: meter] --> B[Finish: meter, acres, stuck time, photo] --> C{Farmer checks the figures}
  C -- signs --> D[Line on the bill]
  C -- not right, or not there --> E[Held: nothing charged] --> F[Office settles the figures with a note] --> D
```

- **One sum, two places.** `shared/job.ts` works out the amount on the phone, which the farmer signs, and again on the server, which writes the bill. If the two differ, the server refuses. The database checks quantity x rate once more.
- **Stuck time** is taken off the engine hours. The bill names it as not charged.
- **Settling** changes the acres or the stuck time, never the amount. What the farmer was first shown stays as it was.
- **Real times are facts.** The plan keeps its promised times; the real start and end sit next to them and are always accepted, also when the next job was already due.
- **Rain, operator away and cancelling** leave a started job alone. A machine still at work past its time gets no new job that day.
- **Diesel** goes on the tractor or harvester of the job, never on the drill. The Diesel page divides 7 days of litres by the engine hours of the same jobs. Normal is the middle figure of the machines of that kind; a machine using more than 1.5 times that is marked "Check" and shown first, with its jobs and fills.

## Money

```mermaid
flowchart LR
  A[Charges: jobs and tools] --> C[Owed = charges - payments]
  B[Payments: office or operator] --> C
  C --> D[Bill, farmer's page, reminders, owed by village]
  E[Diesel, operator pay, upkeep] --> F[Running cost of each machine]
  A --> G[Earned by each machine]
  F --> H[Left over]
  G --> H
```

- **One place for what is owed:** the view `bill_dues`. The oldest bill is paid first.
- **Taking money** locks the farmer, checks what is left, saves the payment and the Hindi receipt together. The operator's phone keeps it like any other entry when the network is weak, and it is saved once.
- **Undo:** a payment typed wrong is taken back by a second row, never edited. The farmer gets a message, the reason goes to the activity log, and the payment counts as received on no day.
- **Reminders** run inside the server every ten minutes (`remindUnpaid`). `shared/bill.ts` says which day is next, and the bill shows that day to the office.
- **The owner's numbers** are worked out on request in `server/rules/numbers.ts`, from the same rows as the bills. Nothing is stored, so nothing can be out of date. `shared/numbers.ts` turns them into the WhatsApp text and the spreadsheet.

## Tools

```mermaid
flowchart LR
  A[Booked or walks in] --> B[Give: deposit, condition, day to return] --> C[Take back: condition] --> D[Rent and late days on the bill]
  C --> E[Damage out of the deposit first, the rest on the bill]
  C --> F[What is left of the deposit goes back]
```

- `toolCharge` in `shared/tool.ts` works out every amount, on the screen and again on the server. Staff type only what the repair costs.
- A deposit is never income. It stands on the rental, not on the bill.
- A farmer with a late tool gets no second one until it is back.

## Upkeep

- **Service** goes by the hour meter from the job sheets: last service + 250 hours. The hours of the booked jobs tell the day it will be due. Over its hours, the finder leaves the machine out for every new booking. The rule is one query in `server/rules/service.ts`, so the calendar and the Machines page cannot disagree.
- **Spare parts:** the store is always bought minus used, never typed. Using a part puts its last price on the machine it went into.

## The operator's phone

The phone opens the laptop's address over plain HTTP, for example `http://192.168.1.5:4000`. Browsers call that "not secure" and switch some features off. We tested this on 26 December, in Chrome on the laptop and in Safari on Ayush's iPhone:

| Works on the LAN address, so we use it | Switched off there, so we never depend on it |
|---|---|
| Taking a photo through a normal file button | Live camera view inside the page |
| Shrinking the photo, drawing a signature | Location (GPS) |
| Saving entries and photos on the phone (IndexedDB) | Opening the app with no network (service worker) |
| Random IDs from `crypto.getRandomValues` | `crypto.randomUUID`, `crypto.subtle` |
| Login cookie without the "Secure" flag | Login cookie with it: silently dropped, so login fails |
| | Clipboard, share button, keeping the screen awake |

Two traps work on the laptop and fail only on the phone: the "Secure" cookie flag, and the `upgrade-insecure-requests` header that common security packages add, which leaves a blank page. The first follows a setting that is on only with HTTPS. The second is not sent.

How we keep it that way:

- A lint rule fails the build if client code uses a switched-off feature.
- The operator screens are tested through the LAN address, not only `localhost`.
- Ayush opens the app and logs in on the real phone in slice 1, when it is cheap to fix.

**Honest limit:** on plain HTTP, anyone on the same Wi-Fi could read passwords. Use our own hotspot for the demo. Real use needs HTTPS.

### Weak network

All of it is in `client/src/lib/outbox.ts`.

- Start, diesel and finish are written on the phone first (IndexedDB), photo and signature included. They are sent in order and deleted only when the server has confirmed them. The page tries again every 10 seconds and when the network returns.
- Each step can arrive twice and is saved once: a diesel fill has an ID from the phone, and a job starts and finishes only once.
- The phone sends how long ago a step happened, not a clock time. So the real time is right even if the phone's clock is wrong.
- If the phone cannot keep an entry within 5 seconds (a Private tab, no space), it is accepted only once the server has it. It is never shown as saved when it is not.
- If the server says no (for example the office moved the job meanwhile), the entry stays on the phone with the reason until the operator deals with it. Logging out is blocked while anything is waiting.
- Photos are shrunk on the phone to 1,280 pixels and always sent as JPEG.

This survives the network dropping while the page is open, and closing the page after that. Opening the app with no network at all is not built, and would need the step below first.

### iPhone (the phone we test and demo on)

**Checked on the iPhone over plain HTTP:** taking a photo (3,021 KB shrunk to a 433 KB JPEG), drawing, the login cookie, and reaching the laptop by its name all work.

**Saving on the phone:** the first test gave no answer within 4 seconds. A second, more careful test saved text, raw bytes and a file in under 10 milliseconds each, and all three survived a reload. The first test was in a Private tab, where Safari limits storage. Operators must use a normal tab. In slice 3 we:

- save photos as raw bytes, and wait for each save to finish before going on;
- show "not saved on this phone" if a save fails or takes over 5 seconds, and never report it as saved;
- repeat the test with the real job sheet on the iPhone, in a normal tab and a Private one.

Every iPhone browser uses Safari's engine, so Safari is what counts.

- Text boxes use letters of at least 16 px. Smaller ones make Safari zoom in when tapped.
- iPhone photos can arrive in Apple's HEIC format. The phone turns them into JPEG while shrinking them.
- Safari cannot send waiting entries in the background. They go out when the page is open or opened again, and the screen says how many are waiting.
- Many venue networks stop devices from seeing each other. If the phone cannot reach the laptop, connect the laptop to the iPhone's own hotspot.

### If offline is chosen: trusted address first, code second

Limit: 30 minutes. No offline code is written until this passes on the iPhone.

1. Make a certificate on the laptop with `mkcert`, for the laptop's name (`<laptop-name>.local`) and its current address. The name stays the same when the Wi-Fi changes, so the certificate keeps working.
2. Express also listens on HTTPS. Plain HTTP stays on for everything else.
3. Ayush sends the root certificate (never its key) to the iPhone by AirDrop, installs it under Settings > General > VPN & Device Management, then switches on full trust under Settings > General > About > Certificate Trust Settings.
4. **Test to pass:** Safari opens the HTTPS address without a warning, and a one-page trial still opens in airplane mode. If not, we build the rain watch instead.

We also need to keep key files out of Git, turn the "Secure" cookie on, and send waiting entries before switching (saved data belongs to one address). Remove the certificate from the iPhone after the event, because anyone holding its key could imitate websites to that phone.

Rejected: the Android trick of using `localhost` over a USB cable (iPhones have no equivalent), tapping past a certificate warning (offline features stay off), and tunnels or public certificates (need internet).

## Simulated parts

| Real world | In KhetFlow |
|---|---|
| SMS and WhatsApp | Messages are written to an outbox screen and marked "simulated" |
| Incoming missed call | A button (and an API endpoint) that creates the request |
| WhatsApp voice note | Staff attach the audio file |
| UPI | Staff record the UPI reference number. No money moves |

Each sits behind one small interface, so a real provider replaces one file.

## Security

Role check inside every API route, not only hidden buttons. Operators see only their own jobs, and farmers only their own fields, bookings and bills: the server takes the farmer from the login, never from what the page sends. A PIN is stored hashed like a password, five wrong tries lock the number for a while, and a new PIN or phone number logs the old phone out. Uploads limited by size and real file type, stored outside the public folder. Login attempts limited per phone number and per device address. The "Secure" cookie flag is on whenever HTTPS is.

## Slice plan

Clock times assume a 9 AM start on 26 December.

| Slice | Time | You can show |
|---|---|---|
| 0 Design | 9:00 - 10:30 | These documents |
| 1 Requests and bookings | 10:30 - 13:30 | Missed call to booking to Hindi message; sarpanch's twenty families; first "Today" page |
| 2 Calendar | 13:30 - 17:00 | Day view, clash refused, what is free for everyone, group rate, one flow for rain and leave |
| 3 Job sheet and bill | 17:00 - 20:30 | Operator phone job sheet, signature, bill, disputes, diesel |
| 4 Tools and upkeep | 20:30 - 23:00 | Tool return with damage, service by engine hours, spares, breakdown and mechanic alert, straw reaper follow-up |
| 5 Owner | 23:00 - 1:00 (done at 3:10) | Part payment, reminders, machine earnings, idle time, dues by village, pay, EMIs, subsidy, sharing |
| Audit | 1:00 - 3:00 | Every requirement checked |
| Innovation | 3:00 - 6:00 | Only if the audit passes and you choose it |
| Freeze and video | 6:00 - 9:00 | Fixes, video |

Changes from the brief:

- Moving jobs when an operator is away is in slice 2, because it is the same code as rain.
- The "Today" page starts in slice 1 and grows, so the owner's view is never missing when evaluators visit.

**After the mentor's feedback on 26 December** the whole app was made simpler before slice 4: the time is given while booking, the preview and queue pages are gone, and farmers got their own page. The "Running late" button is left out.
