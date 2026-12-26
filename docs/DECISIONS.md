# Decisions

**D1 to D27 were approved by Ayush on 26 December.** The stack (D1) is his choice. After his mentor's feedback that evening, D5, D6, D7, D16, D20, D21 and D23 were rewritten and D28 to D32 added, from Ayush's answers. Points marked "our addition" still need his OK. Format: what, why, what else we could have done, likely evaluator question.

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
- **What:** jobs, leave, rain and repairs are all rows in `calendar_blocks`.
- **Why:** one rule then covers everything. A person on leave cannot be booked for the same reason a busy one cannot.
- **Instead of:** separate tables for leave and repairs, where the database could not compare one with another.
- **Q: What if two staff press save together?** The database accepts one and refuses the other. We tried 30 at once and 1 got through.

## D4. Drive time checked by the database
- **What:** a trigger compares the gap between neighbouring jobs with the drive time between villages.
- **Why:** the drive depends on the job before and after, so it cannot be a fixed padding.
- **Instead of:** adding a fixed 30 minutes to every job, which wastes time in the same village and is too short across the district. Or a maps service, which needs internet and payment.
- **Q: How accurate is the drive time?** It is an estimate: straight-line distance plus 30% at tractor speed. It works offline.

## D5. Fair order: whoever books first chooses first
- **What:** a booking gets the first free time at once, or a later day the farmer prefers. Nobody already booked is ever moved for someone else.
- **Why:** a farmer understands it in one sentence, and it cannot be bent quietly.
- **Instead of:** collecting bookings and giving all times together (our first version). It was a little fairer when many calls wait, but it needed a preview, a second step and a phone call to every farmer. Or a points system, which nobody can check.
- **Q: What about the sarpanch's cousin?** He gets the first free time after everyone already booked. There is no button to move anyone, and `/free` shows everyone who comes when.
- **Q: A rang first and we missed it. B then called and got a time. Is that fair?** B keeps the time, because we promised it. Missed calls stand in the order they rang, longest wait first, so A is the next one called back.
- **Q: What if two people press Book on the same time?** One gets it. The other sees "just taken" and the next free times. We tried ten at once.

## D6. Twenty families are twenty bookings
- **Why:** each family gets its own field, time, job and bill.
- **Instead of:** one big booking, which cannot be split across machines or billed per family.
- **Q: Doesn't that block everyone behind them?** They asked first. With 5 seed drills, twenty small fields take about a day. If they do not all fit within 7 days, nothing is saved and the screen says so.

## D7. Rain, an operator away and a breakdown are one flow
- **What:** close the days, move only the jobs in them. Each goes to a free machine or operator at the same time, else to the first free time within 7 days. If there is none, the booking is cancelled and the farmer is told.
- **Why:** Ayush's rule: one bad day must not upset everyone else. One press, one message, nobody else notices.
- **Instead of:** pushing every later job back by a day (our first version), which kept the old order but changed everyone's promise. Or a preview page, which is one more step and still ends in the same button.
- **Q: Isn't it unfair that a rained-off farmer comes after someone who called later?** That person already has a promise. Among the rained-off farmers, whoever asked first gets the first free time.
- **Q: Why cancel after 7 days?** A field cannot wait forever. An honest "no" today lets the farmer look elsewhere. The message says that nothing is charged and asks for a call to choose another day.
- **Q: What if someone books the machine while the breakdown is being saved?** Both use the same lock, so one waits for the other.
- **Q: How long is a repair?** Until the next morning, unless the mechanic says "Needs more time". Then the same flow runs again for the added days.

## D8. The bill comes from the job record
- **What:** quantity comes from the meter or the area, the rate was fixed at booking, and the database refuses any other amount.
- **Instead of:** letting staff edit the total, which is how arguments start.
- **Q: What if the operator recorded it wrong?** The farmer sees the figures before signing and can say "not right". Then the manager corrects the acres or the stuck time with a note, and the amount follows.
- **Limit:** a job that was signed and billed cannot be changed on a screen yet.

## D9. The khata is one list of entries that are never edited
- **Why:** charges and payments in one history, and the balance is their sum. Same idea as journal items in accounting software.
- **Instead of:** a balance column, which can drift from the truth and cannot explain itself.
- **Q: Is it slow to add up every time?** No. Even 1,200 farmers with a few entries each is small, and the column is indexed.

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
- **What:** a farmer gets a message when something about their work is decided: booked, new time, cancelled, rest of the field booked, straw reaper booked, tool late.
- **Why:** both are saved in one step, so a booking without its confirmation cannot exist. A message with the new time replaces a phone call to every farmer after rain.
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
- **What:** the deposit, the damage and the refund stand on the rental. Rent and late days go on the bill. Damage uses the deposit first; anything above it goes on the bill.
- **Why:** counting ₹1,000 as income would make every sprayer look profitable on the day it goes out.
- **Instead of:** a separate list of deposit entries (our first design). The rental already says everything: taken when it went out, given back when it returned.
- **Q: How do you know nothing went missing?** The Tools page shows the total held, which is the deposits of all tools now with farmers. The refund is worked out by the database, never typed.
- **Q: What if the tool comes back early?** Only the days it was kept are charged, at least one.
- **Q: What stops a farmer who does not return tools?** Each late day is charged, a reminder can go out once a day, and a farmer with a late tool gets no second one (our addition).

## D21. A spare part costs the machine that used it
- **What:** each use stores the last price paid. "The belt cost ₹850, so the repair cost ₹850."
- **Why:** running cost per machine is wrong without parts, and this fits in one sentence.
- **Instead of:** the average price of what is on the shelf. It is exact to the paisa, but nobody can check it in their head.
- **Limit:** when prices change, the total on the machines can differ a little from what was spent.
- **Q: Can someone type a wrong stock?** There is no box for it. Stock is bought minus used, and the database refuses to go below zero.

## D22. The phone uses plain HTTP, and offline starts with a trusted address
- **What:** operator screens use only features that work on `http://` over Wi-Fi. If offline is chosen, we first get a trusted address on Ayush's iPhone, using our own certificate.
- **Why:** everything works on the laptop and then fails on the phone if this is ignored. We tested both addresses side by side.
- **Instead of:** HTTPS from the start, which costs setup on every phone before anything can be shown. Or a tunnel, which needs internet.
- **Q: Is plain HTTP safe?** Not for real use, because others on the Wi-Fi could read it. For the demo we use our own hotspot. Real use needs HTTPS, and the app has a setting ready for it.

## D23. Three steps instead of five: call, book, calendar
- **What:** Today lists what needs doing, one button each. Booking is one page, gives the time and puts the job in the calendar with its machine and operator. After "Book" the calendar opens at that day with the new job marked. "Plan" is now "Calendar", one row per tractor or harvester with its operator and drill.
- **Why:** the rules worked, but staff had to book, give times, check, save and phone. Now the farmer hears the time while still on the phone.
- **Instead of:** a page of figures and charts, which says how things are but not what to do.
- **Q: Who chooses the machine and the operator?** The app: the first ones free on that day with enough time to drive there. The manager sees them before pressing Book, and only chooses the day.
- **Q: Why does an operator stay with one tractor?** Changing tractors at midday means someone has to bring them together. Each farmer still gets the first free time.
- **Q: Can I book the harvester for March now?** Yes. Choose the date and the seven days from there appear.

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

## D28. Farmers have their own page, with a phone number and a PIN
- **What:** one page in Hindi or English: my work, what is free, book, my bill, my messages. The office can do all of it for farmers who prefer to call.
- **Why:** fewer calls for the office, and the farmer can look up the time instead of asking. Our mentor suggested it.
- **Instead of:** a private link, which a whole family could pass around. Or a one-time code by SMS, which costs money and needs a network.
- **Q: Is 4 digits safe?** Five wrong tries lock that number for 15 minutes, and after ten in a day only a new PIN from the office helps. The PIN is stored hashed, like a password. A farmer page can only see and book that farmer's own things.
- **Q: What if a family shares one phone?** Each farmer has a different PIN, and the PIN decides whose page opens.
- **Q: What if the PIN is forgotten?** The office presses "New PIN" and reads it out. The old one stops at once.
- **Q: Can a farmer who cannot read use it?** Messages have a "Listen" button that reads the Hindi aloud, if the phone has a Hindi voice.

## D29. What is free is open to everyone
- **What:** `/free` shows the first free time of each machine, how many tools are left, and who comes when. No login.
- **Why:** a farmer can check before calling, and the order is visible to all.
- **Q: Isn't that private?** It shows name, village and time, as a list on the office wall would. No phone numbers.

## D30. What follows a job books itself
- **What:** after a harvest, the straw reaper. After a half-finished field, the acres left, with the turn of the first call.
- **Why:** both are easy to forget on a busy day. The straw reaper message says what burning stubble costs: Kisan Samman Nidhi and MSP sales for a year.
- **Q: What if the farmer does not want the straw reaper?** Cancel it, by phone or on the farmer's page. The time is free again at once.

## D31. Service by engine hours
- **What:** each tractor and harvester is due 250 hours after its last service. The page says "80 hours over" or "Service by Mon 28 Dec", worked out from the jobs already booked.
- **Why:** hours wear a machine, not months. The meter is already written down on every job, so nobody keeps a second list.
- **Left out:** servicing does not block the calendar. The mechanic does it between jobs and records it. Blocking days can be added, because a repair already does the same.

## D32. The owner manages machines
- **What:** add, rename, remove, bring back. A machine with jobs left cannot be removed.
- **Why:** a business buys and sells machines. Without this, only a programmer could.
- **Instead of:** deleting, which would break past jobs and bills that name the machine.
