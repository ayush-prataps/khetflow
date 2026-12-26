# Decisions

All are **proposed** until Ayush says "approved". Format: what, why, what else we could have done, likely evaluator question.

## D1. One Next.js app for screens and API
- **Why:** one program to run, one language, shared input checks. Suits one person in 24 hours.
- **Instead of:** a separate API server, which adds a second program and duplicate types with no gain at this size.
- **Q: Is this really your own backend?** Yes. Every change goes through our own API routes to our own PostgreSQL, and you can call them without the screens.

## D2. PostgreSQL with hand-written SQL migrations, queried through Kysely
- **Why:** the no-double-booking rule is a PostgreSQL feature that most ORMs cannot describe. Kysely is SQL that TypeScript checks for mistakes.
- **Instead of:** Prisma. It would hide the most important rules in side files and need raw SQL for the reports.
- **Q: Why no ORM?** Our key rules live in the database, so we wanted the schema readable as SQL.

## D3. One calendar for every reason to be busy
- **What:** jobs, leave, servicing and breakdowns are all rows in `calendar_blocks`.
- **Why:** one rule then covers everything. A person on leave cannot be booked for the same reason a busy one cannot.
- **Instead of:** separate tables for leave and servicing, where the database could not compare one with another.
- **Q: What if two staff press save together?** The database accepts one and refuses the other. We tried 30 at once and 1 got through.

## D4. Drive time checked by the database
- **What:** a trigger compares the gap between neighbouring jobs with the drive time between villages.
- **Why:** the drive depends on the job before and after, so it cannot be a fixed padding.
- **Instead of:** adding a fixed 30 minutes to every job, which wastes time in the same village and is too short across the district. Or a maps service, which needs internet and payment.
- **Q: How accurate is the drive time?** It is an estimate: straight-line distance plus 30% at tractor speed. It works offline.

## D5. Fair order: whoever asked first picks first
- **Why:** a farmer understands it in one sentence, and it cannot be bent quietly. A missed call counts from the time it rang.
- **Instead of:** a points system (small farmers, distance, crop), which may be cleverer but nobody can check it. Or grouping by village to save diesel, which makes early callers wait.
- **Q: What about the sarpanch's cousin?** Staff can serve someone out of turn only with a reason, and it shows on the public queue with that reason.

## D6. Twenty families are twenty places in the queue
- **Why:** each family gets its own field, job and bill. All twenty carry the time of the sarpanch's call.
- **Instead of:** one big booking, which cannot be split across machines or billed per family.
- **Q: Doesn't that block everyone behind them?** They asked first. With 5 seed drills, twenty small fields take about a day.

## D7. One flow for rain, leave and breakdown
- **Why:** all three mean "these jobs need a new time". One flow to learn, one set of tests.
- **Instead of:** three separate screens.
- **Q: What happens to rained-off farmers?** They keep their place, so they go first on the next dry day.

## D8. The bill comes from the job record
- **What:** quantity comes from the meter or the area, the rate was fixed at booking, and the database refuses any other amount.
- **Instead of:** letting staff edit the total, which is how arguments start.
- **Q: What if the operator recorded it wrong?** The manager corrects the job record with a reason. The old charge is reversed and a new one added; both stay visible.

## D9. The khata is one list of entries that are never edited
- **Why:** charges and payments in one history, and the balance is their sum. Same idea as journal items in accounting software.
- **Instead of:** a balance column, which can drift from the truth and cannot explain itself.
- **Q: Is it slow to add up every time?** No. 1,200 farmers with a few entries each is small, and the column is indexed.

## D10. One bill per farmer per season
- **Why:** the statement asks for "one clear bill with each job, acre and hour on it", and farmers settle after selling the crop.
- **Instead of:** a bill per job, which leaves the farmer with a pile of papers.
- **Q: What does the farmer get on the day?** A Hindi message with that job's hours or acres, the charge and the total due.

## D11. Stuck time is recorded and not charged
- **Why:** the farmer sees it on the bill as "not charged", the operator is still paid, and the owner sees what mud costs.
- **Instead of:** charging half, which still leaves something to argue about.
- **Q: Can an operator misuse this?** The owner sees lost hours per operator and per machine.

## D12. Farmer confirms with one tap, and also gets a message
- **Why:** the tap is quick. The message has the same figures, so an operator who taps for the farmer gets caught.
- **Instead of:** a one-time code, which fails on a weak network, or a finger signature, which adds time and proves little.
- **Q: What if the farmer disagrees?** "Not right" holds the charge. The manager sees both figures and the photo.

## D13. Income shared between the tractor and what it pulls
- **What:** 50/50 for seed drill and straw reaper jobs. Changeable.
- **Why:** otherwise the tractors look idle through the sowing rush.
- **Instead of:** giving all of it to the drill.
- **Q: Why 50/50?** It is the owner's choice, stored as data. Totals do not change, only the split.

## D14. Money in whole paise
- **Why:** computers cannot store 0.1 exactly as a decimal fraction, so rupees with decimals drift.
- **Instead of:** floating-point rupees.
- **Q: How do you round?** Once per line, to the nearest paisa, by the database.

## D15. Our own login
- **Why:** few staff, no internet. Node has strong password hashing built in.
- **Instead of:** a login library or an outside login service.
- **Q: How are passwords stored?** Hashed with a separate random salt each. Sessions can be ended from the database.

## D16. Messages go to an outbox, saved with the booking
- **Why:** both are saved in one step, so a booking without its confirmation cannot exist.
- **Instead of:** pretending to send real SMS.
- **Q: Is it real?** The text and the outbox are real, the sending is simulated. A provider would replace one file.

## D17. Leave room for offline now, decide on full offline later
- **Why:** repeat-safe entries and "time it happened" cost little today and are painful to add later.
- **Limit:** opening the app without any network needs HTTPS on the phone.
- **Q: What if the network drops mid-job?** The entry stays on the phone and is sent when the network returns, once only.

## D18. No GST
- **Why:** the statement says machine hire for farming carries none, so there is no tax field at all.
- **Background:** the exemption is commonly cited as entry 54 of Notification 12/2017 (renting of agro machinery). We found this in secondary sources and have not read the notification itself.
- **Q: What if the law changes?** Add a rate to the rental type. Past bills stay as they were.
