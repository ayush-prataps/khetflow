# Decisions

**All approved by Ayush on 26 December.** The stack (D1) is his choice. D7, D12, D19, D20, D21 and D22 were changed after his review. Format: what, why, what else we could have done, likely evaluator question.

## D1. React app, Express API, PostgreSQL
- **What:** Ayush's choice. TypeScript in both, one repository, input checks shared.
- **Why:** three clear layers that are easy to draw and explain. The API stands on its own and can be called without the screens.
- **Instead of:** Next.js, which puts screens and API in one program but blurs where one ends and the other begins.
- **Cost:** two things to start while building. One command starts both, and for the demo Express serves the React app too.
- **Q: Is this really your own backend?** Yes. Every read and change goes through our Express API to our own PostgreSQL.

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
- **Q: What about the sarpanch's cousin?** He gets the turn of his own call. Staff have no button to move anyone up, and the order is on a page anyone can open without a login.
- **Q: Why did you drop "out of turn with a reason"?** The statement asks for a fair order everyone can see. An exception, even with a reason, is what the cousin wants.
- **Q: A rang first and we missed it. B then called and got a time. Who goes first?** B keeps that time, because we already promised it. A goes ahead of everyone who has no time yet and gets the earliest free one.

## D6. Twenty families are twenty places in the queue
- **Why:** each family gets its own field, job and bill. All twenty carry the time of the sarpanch's call.
- **Instead of:** one big booking, which cannot be split across machines or billed per family.
- **Q: Doesn't that block everyone behind them?** They asked first. With 5 seed drills, twenty small fields take about a day.

## D7. One flow for the queue, rain and leave; breakdown joins it in slice 4
- **Built now:** staff see the new plan, then save exactly that plan or nothing. If anything changed in between, saving is refused and the new plan is shown.
- **Q: Two managers save at the same moment?** One is saved. The other is told something changed and sees the new plan.
- **Q: Why does staff phone the farmers?** Ayush's choice: one Hindi message, as the statement asks. After saving, the page lists each farmer with phone number and new time.
- **Q: What happens to rained-off farmers?** They keep their place, so earlier callers go first on the next dry day.

For breakdowns (slice 4):
- **What:** lock the machine or operator, stop the running job at the real time, call off only the jobs inside the repair time, block the calendar, tell the mechanic and those farmers. One transaction. Then the manager picks new times, with the other harvester offered first.
- **Why:** all causes mean "these jobs need a new time". The order matters: a machine with jobs on it cannot be blocked, so the jobs must go first.
- **Instead of:** switching the clash rule off for breakdowns, which would leave farmers promised a broken machine.
- **Q: What if someone books the machine while the breakdown is being saved?** The lock makes one wait for the other. We tried it on 15 machines at once: every breakdown was saved and no job was left on a broken machine.
- **Q: Why not move farmers to the other harvester automatically?** It may be far away or need an operator. The offer is worked out already, so the manager only has to agree.
- **Q: How long is the repair?** The rest of today until the mechanic says otherwise. Changing it re-checks which jobs are affected.

## D8. The bill comes from the job record
- **What:** quantity comes from the meter or the area, the rate was fixed at booking, and the database refuses any other amount.
- **Instead of:** letting staff edit the total, which is how arguments start.
- **Q: What if the operator recorded it wrong?** The farmer sees the figures before signing and can say "not right". Then the manager corrects the acres or the stuck time with a note, and the amount follows.
- **Limit:** a job that was signed and billed cannot be changed on a screen yet.

## D9. The khata is one list of entries that are never edited
- **Why:** charges and payments in one history, and the balance is their sum. Same idea as journal items in accounting software.
- **Instead of:** a balance column, which can drift from the truth and cannot explain itself.
- **Q: Is it slow to add up every time?** No. 1,200 farmers with a few entries each is small, and the column is indexed.

## D10. One bill per farmer per season
- **Why:** the statement asks for "one clear bill with each job, acre and hour on it", and farmers settle after selling the crop.
- **Instead of:** a bill per job, which leaves the farmer with a pile of papers.
- **Q: What does the farmer see on the day?** The hours, acres, stuck time and amount in large figures on the operator's phone, before signing. No message is sent; the statement does not ask for one.

## D11. Stuck time is recorded and not charged
- **Why:** the farmer sees it on the bill as "not charged", and the operator's hours stay on record.
- **Instead of:** charging half, which still leaves something to argue about.
- **Q: Can an operator misuse this?** Stuck time must be shorter than the engine hours, it is on the bill, and it stays on the job with the operator's name.

## D12. The farmer signs, and we keep exactly what was signed
- **What:** the operator's screen shows hours, stuck time, acres and amount. The farmer signs with a finger. We save the signature with those figures, the signer's name and the time. The size the farmer gave when booking is shown next to the measured one. The record cannot be edited.
- **Why:** a time stamp alone only proves that someone pressed a button. The signature is tied to the figures.
- **Instead of:** a tap only (our first idea, too weak in a dispute), or a one-time code, which fails on a weak network.
- **Limit:** a finger signature can be forged. The field photo, the meter readings and the operator's name are what back it up.
- **Q: What if the farmer disagrees or is not there?** The charge is held. The manager sees both sizes and the photo, or calls the farmer, and settles it with a note.
- **Q: What if the office settles on other figures?** What the farmer was shown first stays on record, next to the new figures, the note and who settled it.

## D13. Income shared between the tractor and what it pulls
- **What:** 50/50 for seed drill and straw reaper jobs. Changeable.
- **Why:** otherwise the tractors look idle through the sowing rush. Operator pay on those jobs is split the same way.
- **Instead of:** giving all of it to the drill.
- **Q: Why 50/50?** It is the owner's choice, stored as data. Totals do not change, only the split.

## D14. Money in whole paise
- **Why:** computers cannot store 0.1 exactly as a decimal fraction, so rupees with decimals drift.
- **Instead of:** floating-point rupees.
- **Q: How do you round?** Once per line, to the nearest paisa, by the database.

## D15. Our own login
- **Why:** few staff, no internet. Node has strong password hashing built in.
- **Instead of:** a login library or an outside login service.
- **Q: How are passwords stored?** Hashed with scrypt and a separate random salt each. Sessions can be ended from the database.
- **Q: Why not bcrypt or Argon2?** scrypt does the same job: it is slow and needs a lot of memory, so guessing is expensive. It is built into Node, so there is no extra package. OWASP names Argon2id first, scrypt when that is not available, and bcrypt for older systems.
- **Before real use:** raise the scrypt cost. Ours is N=2^15, and OWASP's minimum is N=2^17. Changing it means setting every password again.

## D16. Messages go to an outbox, saved with the booking
- **Why:** both are saved in one step, so a booking without its confirmation cannot exist.
- **Instead of:** pretending to send real SMS.
- **Q: Is it real?** The text and the outbox are real, the sending is simulated. A provider would replace one file.

## D17. Leave room for offline now, decide on full offline later
- **Why:** repeat-safe entries and "time it happened" cost little today and are painful to add later.
- **Limit:** opening the app without any network needs an address the phone trusts. See D22.
- **Q: What if the network drops mid-job?** The entry stays on the phone and is sent when the network returns, once only.

## D18. No GST
- **Why:** the statement says machine hire for farming carries none, so there is no tax field at all.
- **Background:** the exemption is commonly cited as entry 54 of Notification 12/2017 (renting of agro machinery). We found this in secondary sources and have not read the notification itself.
- **Q: What if the law changes?** Add a rate to the rental type. Past bills stay as they were.

## D19. Planned time and real time are kept apart
- **What:** the plan is a promise, so the clash rule applies. The real time is a fact, so it is always accepted.
- **Why:** a tractor stuck in mud finishes when it finishes. Refusing the true time would push operators to type a false one.
- **Instead of:** one pair of times, which either loses the promise or refuses the truth.
- **Q: Can someone book a machine that is running late?** Not for that day. The planner gives a machine that is still at work no new job until the next day.
- **Q: What about the next farmer?** Their job keeps its time, and the operator can start it only after finishing the first. The manager sees "Working now" on the plan and phones the farmer. A "Running late" button that moves the next jobs was designed and left out, because the statement does not ask for it.

## D20. A deposit is the farmer's money, not income
- **What:** deposits have their own list: taken, used for damage, returned. Rent and late days go to the khata. Damage uses the deposit first; anything above it goes to the khata.
- **Why:** counting ₹1,000 as income would make every sprayer look profitable on the day it goes out.
- **Instead of:** putting the deposit in the khata as a payment, which would make the farmer look ₹1,000 in credit.
- **Q: How do you know nothing went missing?** Each returned tool's deposit list must add up to zero, and the owner sees the total held.

## D21. A spare part costs the machine that used it
- **What:** buying records what was paid. Using it stores the average cost at that moment on the machine's repair, rounded to the nearest paisa. The last part takes what is left.
- **Why:** running cost per machine is wrong without parts, and parts on the shelf are not yet anyone's cost.
- **Instead of:** the last price paid, which does not add up to what was spent when prices change.
- **Q: Two belts at ₹800 and two at ₹900?** Each used belt costs ₹850. After two are used, ₹1,700 is on the machine and ₹1,700 is on the shelf.

## D22. The phone uses plain HTTP, and offline starts with a trusted address
- **What:** operator screens use only features that work on `http://` over Wi-Fi. If offline is chosen, we first get a trusted address on Ayush's iPhone, using our own certificate.
- **Why:** everything works on the laptop and then fails on the phone if this is ignored. We tested both addresses side by side.
- **Instead of:** HTTPS from the start, which costs setup on every phone before anything can be shown. Or a tunnel, which needs internet.
- **Q: Is plain HTTP safe?** Not for real use, because others on the Wi-Fi could read it. For the demo we use our own hotspot. Real use needs HTTPS, and the app has a setting ready for it.

## D23. The screens follow the manager's morning
- **What:** Today is three steps in order: call people back, give bookings a time, see today's jobs. Saving a booking leads to "Give a time". The plan has one row per tractor or harvester, with the operator and drill on it.
- **Why:** the rules worked, but nothing on screen said what to do next, and one seed drill job showed in three places.
- **Instead of:** a page of figures and charts, which says how things are but not what to do. Or one row for every machine and operator, which is complete but has to be pieced together.
- **Q: Where do I see whether a drill or an operator is free?** One line above the plan says what is free. "When each drill, reaper and operator is free" opens the exact hours.
- **Q: Why does an operator stay with one tractor?** Changing tractors at midday means someone has to bring them together. Each farmer still gets the earliest time free when their turn comes; the pair only decides between machines free at that same time.
- **Q: Why does a farmer needing a harvester in March have no time yet?** Times are given 7 days ahead, because rain moves plans. Those bookings are under "For later" and keep their turn.

## D24. Farmer groups are managed on the Farmers page
- **What:** a group has a name, a village, its families and a head. The office adds and changes groups. Only the owner deletes one or changes its rates.
- **Why:** the statement asks for agreed rates for farmer groups, and a new village can make a deal any day. Groups that exist only in demo data would not survive that question.
- **Instead of:** keeping deleted groups hidden. Nothing needs them: each booking stores its own rate, and the activity log keeps who deleted which group.
- **Q: What happens to the families of a deleted group?** They stay saved and pay the normal rate from then on. Bookings already made keep the agreed rate.
- **Q: Can a farmer be in two groups?** No. Two agreed rates for one farmer would mean arguing over which applies. Choosing them for a new group moves them, and the list shows which group they are in now.
- **Q: What if the head leaves?** The app asks for another head first, because the head's phone number is used when booking for the whole group.

## D25. The owner manages staff accounts
- **What:** an owner-only Staff page. A removed person cannot log in or be given jobs, but stays saved and can be brought back.
- **Why:** people join and leave, and accounts that exist only in demo data cannot follow that. Past jobs name the operator, so deleting the row would break history.
- **Instead of:** letting people sign up themselves, which would let strangers in.
- **Q: What if a removed operator has jobs?** The app refuses, says how many and until when, and points to "Operator away", which gives the work to someone else first.
- **Q: What if someone forgets their password?** The owner sets a new one. It logs them out everywhere and clears the lock from wrong tries.
- **Q: Who manages the owner's account?** Nobody, on screen. The page never shows or changes it, so the business cannot lock itself out by mistake.

## D26. The owner sets normal prices and bigha sizes
- **What:** two lists on the Machines page: the normal price of each rental, and the size of 1 bigha in each district. The office sees them, and only the owner changes them.
- **Why:** prices change every season, and a bigha differs by district. Most of our bigha sizes are example values, so the owner must be able to correct them without a programmer.
- **Instead of:** fixed numbers in the code or the demo data, which only a programmer could change.
- **Q: Does a new price change old bookings?** No. Each booking copies its price when it is made.
- **Q: Does a new bigha size change saved fields?** No. A field stores its acres. If someone later edits that field in bigha, the form shows the new acres before saving.
- **Q: Who changed a price?** The activity log keeps the person, the time, and the old and new price.

## D27. Diesel is noted against the machine and the job
- **What:** the operator adds diesel from the job sheet, so the machine and the job come by themselves. The office sees litres per engine hour for each machine over 7 days, what is normal, and under each machine its jobs with every fill.
- **Why:** "the tank was filled twice this week, and nobody knows where the diesel went". A list of fills alone does not answer that. Litres next to engine hours does.
- **Instead of:** a separate diesel book, where someone has to remember which machine and which job it was for.
- **Q: How do you spot a leak or theft?** A machine that uses about 5 litres an hour like the others is fine. One at 11 is worth a look, and every fill names the operator, the job and the time.
- **Limit:** one tank lasts more than one job, so we compare a week, not a single job.
