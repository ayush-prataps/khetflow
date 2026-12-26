# Requirements

Every sentence of [PROBLEM_STATEMENT.md](PROBLEM_STATEMENT.md) is either a numbered requirement here or listed under "Background only".
Status: `-` not started, `P` partly done, `D` done and tested. Slice numbers match [ARCHITECTURE.md](ARCHITECTURE.md#slice-plan).

## 1. The business

| ID | Requirement | How we check it | Slice | Status |
|---|---|---|---|---|
| R1 | One system covers request, booking, job, bill and payment | One farmer's page shows the whole chain | 1-3 | P |
| R2 | Holds about 1,200 farmers in 40 villages growing soybean and wheat | Seeded data; farmer search answers in under 1 second | 1 | D |
| R3 | Knows the fleet: 8 tractors, 5 seed drills, 2 harvesters, 2 straw reapers, small tools, 10 operators | Fleet list comes from the database | 1 | P |
| R4 | Tractor + rotavator costs ₹1,000 per hour, operator and diesel included | Bill has one hourly line and no diesel line | 3 | - |
| R5 | Seed drill costs ₹900 per acre and needs a drill, a tractor and an operator | Booking one reserves all three together | 2, 3 | P |
| R6 | Combine harvester costs ₹2,000 per acre with an operator | Booking one reserves both | 2, 3 | P |
| R7 | Small tools cost ₹300 per day against a ₹1,000 deposit | Rental shows both amounts | 4 | - |

## 2. Calls before the monsoon

| ID | Requirement | How we check it | Slice | Status |
|---|---|---|---|---|
| R10 | Save a request from a call, missed call, WhatsApp voice note or walk-in | Only a phone number is required; done in under 10 seconds | 1 | D |
| R11 | No request is lost, even a missed call | It stays on the list until booked or closed with a reason | 1 | D |
| R12 | A voice note can be attached and played back | Upload, reopen, play | 1 | D |
| R13 | A machine booking records farmer, village, field, size, crop and when it is needed | Saving with any of them missing is refused by the server | 1 | D |
| R14 | A sarpanch can book for twenty families at once | One form makes 20 bookings, or none if any is invalid | 1 | D |
| R15 | Every booking is confirmed in a simple Hindi message | Booking and message are saved together; outbox shows it | 1 | D |
| R16 | Field size is entered in bigha or acres and stored in acres | The same bigha gives different acres in two districts | 1 | D |
| R17 | A returning farmer repeats nothing | Typing the phone number brings up village, fields and sizes | 1 | D |

## 3. After the 100 mm rain

| ID | Requirement | How we check it | Slice | Status |
|---|---|---|---|---|
| R20 | Staff see at a glance which machine and operator is free, and when | One day view shows each tractor and harvester with its operator, and says what is free. The hours of every drill, reaper and operator open on the same page | 2 | D |
| R21 | Drive time between villages is counted | A slot that leaves too little drive time is refused | 2 | D |
| R22 | A machine is never promised to two farmers at the same time | 30 simultaneous saves of one slot: exactly 1 succeeds | 2 | D |
| R23 | Bookings are served in a fair order that everyone can see | A page without login shows the order and the rule | 2 | D |
| R24 | Nobody jumps the queue | Times are given only in the order people asked. There is no button to move someone up | 2 | D |
| R25 | Operators can be away | Leave blocks new jobs. Another operator takes over at the same time where possible; the rest move, shown before saving | 2 | D |
| R26 | Farmer groups get their agreed rate | Member's booking picks the group rate without typing. Groups and their families are managed on the Farmers page | 2 | D |
| R27 | Rain moves plans every day | One action moves every job from the first wet day, in the same order. The new plan is shown first, then saved together | 2 | D |
| R28 | Twenty bookings waiting for machines can be planned together | One action plans the list in queue order | 2 | D |

## 4. Stuck in the black soil

| ID | Requirement | How we check it | Slice | Status |
|---|---|---|---|---|
| R29 | The real start and end of a job are always saved | A job ending 40 minutes late is saved even if the next one was due | 3 | D |
| R30 | Operator works from a phone | Whole job sheet usable at 375 px width with large buttons | 3 | D |
| R31 | Start and end hour meter readings are recorded | End below start, or start below the machine's last reading, is refused | 3 | D |
| R32 | Area covered is recorded | Job cannot finish without it | 3 | D |
| R33 | A photo of the finished field is recorded | Job cannot finish without it; non-images refused | 3 | D |
| R34 | The farmer confirms on the screen, or says it is wrong | Signature is saved with the exact figures shown; "not right" or "not present" holds the charge until the manager settles it | 3 | D |
| R35 | What the farmer said and what was measured are both kept | Job shows both figures side by side | 3 | D |
| R36 | Stuck time is recorded and settled by a rule, not an argument | Shown on the bill as not charged | 3 | D |
| R37 | The bill follows from what was recorded | No screen has a box for a total; the database refuses a wrong amount | 3 | D |
| R38 | Every diesel fill is noted against the machine and the job | A fill needs both; the Diesel page shows litres per engine hour for each machine | 3 | D |
| R39 | A late job keeps its machine | A machine still at work past its time gets no new job that day. The "Running late" button is left out: the statement does not ask for it | 3 | D |

## 5. Whitefly in August

| ID | Requirement | How we check it | Slice | Status |
|---|---|---|---|---|
| R40 | Every tool is checked out and back in with its condition | Neither step saves without a condition | 4 | - |
| R41 | Late days are charged automatically, on their own line | 3 days late adds a line of 3 x ₹300 | 4 | - |
| R42 | Damage comes out of the deposit, the rest is returned | ₹600 damage returns ₹400; ₹1,400 returns ₹0 and adds ₹400 to the khata | 4 | - |
| R43 | Staff know which tool is with whom, and who is late | One list, latest first | 4 | - |
| R44 | Forty farmers can be served in one morning | Hand-over takes under 20 seconds; the rest join a waiting list | 4 | - |
| R45 | A tool is never with two farmers | The database refuses a second open rental | 4 | - |
| R46 | A farmer who stops answering is not forgotten | Late farmer gets reminders and stays listed until settled | 4 | - |
| R47 | A deposit is never counted as income | Deposits held are shown apart; each returned tool's deposit adds up to zero | 4 | - |

## 6. The wheat harvest in March

| ID | Requirement | How we check it | Slice | Status |
|---|---|---|---|---|
| R50 | Machines are serviced by engine hours | Machine shows "80 hours over" | 4 | - |
| R51 | Spare parts are stocked before the season | "Buy before season" list of parts below minimum | 4 | - |
| R52 | A breakdown reaches the mechanic at once | Operator reports it; mechanic's screen and phone message show it | 4 | - |
| R53 | Waiting farmers are told | Affected farmers get a Hindi message the moment it is reported, and a second one with the new time | 4 | - |
| R54 | Every harvest is followed by a straw reaper booking | Finishing a harvest creates one; farmer may decline with a reason | 4 | - |
| R55 | The farmer knows what stubble burning costs | The follow-up message says so | 4 | - |
| R56 | A half-finished field is billed for what was done | The rest of the acres go back in the queue in the same place | 3, 4 | - |
| R57 | A used spare part counts in the machine's cost | Fit an ₹850 belt; that machine's running cost rises by ₹850. Machines plus shelf equal what was paid, to the paisa | 4 | - |
| R58 | A breakdown disturbs as few farmers as possible | Only jobs inside the repair time are called off; the other harvester is offered first | 4 | - |

## 7. The owner, after the wheat is sold

| ID | Requirement | How we check it | Slice | Status |
|---|---|---|---|---|
| R60 | One clear bill per farmer with each job, acre and hour | Two jobs in a season appear on one bill | 5 | - |
| R61 | Cash, UPI and part payments | Pay ₹2,000 of ₹5,400; ₹3,400 is left | 5 | - |
| R62 | Farmers may pay after the mandi sale | A promised date is saved and shown | 5 | - |
| R63 | A reminder goes out until the bill is paid | Reminders repeat, then stop at zero balance | 5 | - |
| R64 | No GST on machine hire | Bill states it; there is no tax field | 5 | - |
| R65 | The khata is a history; the balance is calculated | Editing or deleting an entry is refused by the database | 5 | - |
| R70 | Income and running cost per machine | Matches a hand-calculated example in the tests | 5 | - |
| R71 | How busy each machine is, and which sat idle | Hours worked against hours available | 5 | - |
| R72 | Money owed by village and by farmer | Village totals add up to the total owed | 5 | - |
| R73 | Figures for today, this week and this season | One switch changes all figures | 5 | - |
| R74 | Operators are paid for their hours | Hours x pay rate, less what was already paid | 5 | - |
| R75 | Tractor loan EMIs are in the same place | Next EMI and overdue EMIs shown | 5 | - |
| R76 | The 40% subsidy claim is tracked | Claim shows amount, stage, dates and what is pending | 5 | - |
| R77 | The owner can share the numbers | Print or PDF, spreadsheet file, and text to paste in WhatsApp | 5 | - |

## 8. Quality and judging rules

| ID | Requirement | How we check it |
|---|---|---|
| N1 | All data comes from local PostgreSQL | No static data files used by any page |
| N2 | Our own backend API | Endpoints can be called directly |
| N3 | Works with the internet switched off | Wi-Fi off, full demo path still runs |
| N4 | Input checked in the browser and again on the server | Bad API calls return a clear error |
| N5 | Roles enforced on the server | Tests call each protected action with the wrong role |
| N6 | Passwords hashed, login attempts limited, uploads checked, queries safe | Tests and review |
| N7 | Works on phone, tablet and desktop | Checked at 375, 768 and 1280 px |
| N8 | Loading, empty and error states on every screen | Slice checklist |
| N9 | Fast with full seeded data | Main pages under 1 second on the laptop |
| N10 | Money is exact | Whole paise only; tests cover rounding |
| N11 | A weak network does not lose or double an entry | Sending the same job step twice saves it once |
| N12 | Plain words on screen; Hindi for farmers | Reviewed each slice |
| N13 | Simulated calls, SMS, WhatsApp and UPI are labelled as simulated | Outbox and README say so |
| N14 | Branch per slice, small commits, main always runs | Git history |
| N15 | Operator screens work on a phone over plain HTTP | Full job done at the laptop's Wi-Fi address; login checked on a real phone |

## Background only (no requirement)

- "Most farm a few acres and cannot afford a tractor": explains the customers.
- "The agriculture department tells farmers to sow soybean only after 100 mm of rain": explains the rush. Possible innovation (rain watch).
- "Harvester crews from Punjab have reached the district with lower rates": competition. Group rates are our only answer to it.
- "The owner is losing money, farmers are kept waiting, and operators are overwhelmed": the reason for all of the above.

## Gaps in the statement and what we assume

"Agreed" marks business choices Ayush confirmed on 26 December.

| ID | What is unclear | Our assumption | Status |
|---|---|---|---|
| A1 | What is a fair order? | Whoever asked first picks first. A missed call counts from the time it rang | Agreed |
| A2 | Does a group of twenty count as one place or twenty? | Twenty places, all at the time the sarpanch called | Agreed |
| A3 | Can an earlier request take a time already promised to someone else? | No. Promised times move only for rain or an operator away (later also a breakdown) | |
| A4 | Who pays for the stuck hour? | The farmer does not. The operator is still paid. The owner sees it as lost time | Agreed |
| A5 | Straw reaper price is not given | ₹1,200 per acre. The owner can change it, like every normal price, on the Machines page | Agreed |
| A6 | A drill job uses two machines. Which one earned the money? | Split 50/50 between tractor and drill (same for straw reaper) | Agreed |
| A7 | How big is a bigha? | Set per district by the owner on the Machines page. Indore starts at 12,000 sq ft (0.2755 acre), so 12 bigha is 3.31 acres. Values for other districts are demo values | |
| A8 | Farmer's size and measured size differ | Bill uses the measured size once the farmer confirms. The saved field size changes only if the farmer agrees | |
| A9 | Rotavators are not in the fleet list | Each tractor has its own, so the tractor is what we schedule | |
| A10 | Does a straw reaper need a tractor? | Yes, plus an operator | |
| A11 | Can every operator run every machine? | Yes | |
| A12 | Late fee for tools | Same ₹300 for each late day, no extra penalty. Added to the khata, not taken from the deposit | Agreed |
| A13 | Damage above the deposit | The rest goes to the farmer's khata | |
| A14 | How many small tools? | 25 battery sprayers and 10 water pumps | |
| A15 | What does "one bill" cover? | One bill per farmer per season. Every job and tool rental adds lines to it | Agreed |
| A16 | When is a reminder sent? | On the promised date (or 15 days after the first charge), then weekly until paid | |
| A17 | Season dates | Kharif 1 June to 31 October, Rabi 1 November to 31 May | |
| A18 | Drive time | Straight-line distance x 1.3 at 20 km/h, rounded up to 5 minutes, at least 10. No map service needed | |
| A19 | Working day | 6 AM to 7 PM, set in one place (`shared/plan.ts`). The first drive of the day happens before 6 | |
| A20 | Running cost of a machine | Diesel, operator pay, servicing, repairs. EMIs are shown beside it, not inside it | |
| A21 | Families sharing one phone | Allowed. The same number can belong to several farmers, and staff pick from the list | |
| A22 | Hours an operator is paid for | Hour meter hours on the job, stuck time included | |
| A23 | Operator pay on a job with two machines | Split like the income, 50/50 | |
| A24 | What does a used spare part cost? | The average cost of the stock at that moment, to the nearest paisa; the last part takes what is left | |
| A25 | The farmer is not at the field to sign | Charge is held until the manager confirms by phone | |
| A26 | A job runs late | Later jobs that day slide automatically if they still fit. An overdue machine takes no new jobs that day | |
| A27 | How long is a repair before the mechanic has looked? | The rest of today | |
| A28 | How long does an acre take? | Rotavator 60 minutes, seed drill 40, harvester and straw reaper 30. Used only to plan; the bill uses what was measured | |
| A29 | How far ahead is the queue planned? | Everyone who needs a machine within 7 days. Rain changes plans too often to promise further | |
| A30 | How do farmers hear their time, or a change? | Staff phone them; the saved plan lists the numbers. The statement asks for one Hindi message, the booking confirmation | |
