import express, { Router } from 'express';
import {
  awayInput,
  backInput,
  bighaInput,
  billListQuery,
  bookingInput,
  boughtInput,
  breakdownInput,
  changeMachineInput,
  changeStaffInput,
  claimInput,
  dayQuery,
  dieselInput,
  emiInput,
  familiesQuery,
  farmerInput,
  farmerListQuery,
  fieldInput,
  finishInput,
  freeQuery,
  giveToolInput,
  groupBookingInput,
  groupInput,
  groupRateInput,
  idParam,
  loanInput,
  loginInput,
  newFarmerInput,
  newMachineInput,
  newRequestInput,
  newStaffInput,
  ownBookingInput,
  pageQuery,
  partInput,
  paymentInput,
  payoutInput,
  periodQuery,
  phoneParam,
  priceInput,
  promiseInput,
  rainInput,
  readyInput,
  reasonInput,
  repairInput,
  requestListQuery,
  serviceInput,
  settleInput,
  stageInput,
  startInput,
  takeBackInput,
  timesQuery,
} from '@shared/schemas.ts';
import { asSheet } from '@shared/numbers.ts';
import { allow, clearSession, currentUser, sessionToken, setSession } from '../access.ts';
import { parse } from '../errors.ts';
import * as bills from '../rules/bills.ts';
import * as bookings from '../rules/bookings.ts';
import * as calendar from '../rules/calendar.ts';
import { dieselWeek } from '../rules/diesel.ts';
import * as own from '../rules/farmer-page.ts';
import * as farmers from '../rules/farmers.ts';
import * as files from '../rules/files.ts';
import { publicPage } from '../rules/free.ts';
import * as groups from '../rules/groups.ts';
import * as jobs from '../rules/jobs.ts';
import { logIn, logOut, newPin } from '../rules/login.ts';
import { listMessages } from '../rules/messages.ts';
import * as moneyOut from '../rules/money-out.ts';
import { businessNumbers } from '../rules/numbers.ts';
import * as overview from '../rules/overview.ts';
import * as payments from '../rules/payments.ts';
import { setDieselPrice, setGroupRate, setPrice } from '../rules/rates.ts';
import * as requests from '../rules/requests.ts';
import * as staff from '../rules/staff.ts';
import * as tools from '../rules/tools.ts';
import * as upkeep from '../rules/upkeep.ts';

const office = allow('OWNER', 'MANAGER');
const owner = allow('OWNER');
const operator = allow('OPERATOR');
const farmer = allow('FARMER');
/** The mechanic does the work, the office can do it too when the mechanic is away. */
const workshop = allow('OWNER', 'MANAGER', 'MECHANIC');
const upload = express.raw({ type: () => true, limit: files.MAX_UPLOAD });
const id = (params: unknown) => parse(idParam, params).id;

export const api = Router();

// Login
api.post('/login', async (req, res) => {
  const { phone, password } = parse(loginInput, req.body);
  setSession(res, await logIn(phone, password, req.ip ?? 'unknown'));
  res.json({ ok: true });
});
api.post('/logout', async (req, res) => {
  const token = sessionToken(req);
  if (token) await logOut(token);
  clearSession(res);
  res.json({ ok: true });
});
api.get('/me', async (req, res) => {
  res.json((await currentUser(req)) ?? null);
});

// What is free and who comes when, open to everyone
api.get('/free', async (req, res) => {
  res.json(await publicPage(parse(freeQuery, req.query).rentalTypeId));
});

// The farmer's own page. Each farmer reaches only their own data
api.get('/farmer-page', farmer, async (req, res) => {
  res.json(await own.farmerPage(req.user!));
});
api.get('/farmer-page/times', farmer, async (req, res) => {
  res.json(await own.ownTimes(req.user!, parse(timesQuery, req.query)));
});
api.post('/farmer-page/bookings', farmer, async (req, res) => {
  res.status(201).json(await own.bookOwn(req.user!, parse(ownBookingInput, req.body)));
});
api.post('/farmer-page/bookings/:id/cancel', farmer, async (req, res) => {
  await bookings.cancelBooking(req.user!, id(req.params), parse(reasonInput, req.body).reason);
  res.json({ ok: true });
});

// Overview
api.get('/today', office, async (_req, res) => {
  res.json(await overview.todayView());
});
api.get('/lookups', office, async (_req, res) => {
  res.json(await overview.lookups());
});
api.get('/operators', office, async (_req, res) => {
  res.json(await overview.operators());
});

// Requests: calls, missed calls, voice notes, visits
api.get('/requests', office, async (req, res) => {
  res.json(await requests.listRequests(parse(requestListQuery, req.query)));
});
api.post('/requests', office, async (req, res) => {
  res.status(201).json(await requests.addRequest(req.user!, parse(newRequestInput, req.body)));
});
api.get('/requests/:id', office, async (req, res) => {
  res.json(await requests.getRequest(id(req.params)));
});
api.post('/requests/:id/close', office, async (req, res) => {
  await requests.closeRequest(req.user!, id(req.params), parse(reasonInput, req.body).reason);
  res.json({ ok: true });
});
api.post('/voice-notes', office, upload, async (req, res) => {
  res.status(201).json(await files.saveFile(req.user!, 'VOICE_NOTE', req.body));
});
api.get('/files/:id', office, async (req, res) => {
  const file = await files.findFile(id(req.params));
  res.type(file.mime).sendFile(file.name, { root: file.folder });
});

// Farmers and fields
api.get('/farmers', office, async (req, res) => {
  res.json(await farmers.listFarmers(parse(farmerListQuery, req.query)));
});
api.post('/farmers', office, async (req, res) => {
  res.status(201).json(await farmers.addFarmer(req.user!, parse(newFarmerInput, req.body)));
});
api.get('/farmers/by-phone/:phone', office, async (req, res) => {
  res.json(await farmers.farmersByPhone(parse(phoneParam, req.params).phone));
});
api.get('/farmers/:id', office, async (req, res) => {
  res.json(await farmers.getFarmer(id(req.params)));
});
api.put('/farmers/:id', office, async (req, res) => {
  await farmers.updateFarmer(req.user!, id(req.params), parse(farmerInput, req.body));
  res.json({ ok: true });
});
api.post('/farmers/:id/pin', office, async (req, res) => {
  res.json(await newPin(req.user!, id(req.params)));
});
api.post('/farmers/:id/fields', office, async (req, res) => {
  res
    .status(201)
    .json(await farmers.addField(req.user!, id(req.params), parse(fieldInput, req.body)));
});
api.put('/fields/:id', office, async (req, res) => {
  await farmers.updateField(req.user!, id(req.params), parse(fieldInput, req.body));
  res.json({ ok: true });
});
api.get('/families', office, async (req, res) => {
  res.json(await farmers.families(parse(familiesQuery, req.query)));
});

// Farmer groups. Deleting one also removes its agreed rates, which only the owner may change.
api.post('/groups', office, async (req, res) => {
  res.status(201).json(await groups.saveGroup(req.user!, parse(groupInput, req.body)));
});
api.put('/groups/:id', office, async (req, res) => {
  res.json(await groups.saveGroup(req.user!, parse(groupInput, req.body), id(req.params)));
});
api.delete('/groups/:id', owner, async (req, res) => {
  await groups.deleteGroup(req.user!, id(req.params));
  res.json({ ok: true });
});
api.put('/group-rates', owner, async (req, res) => {
  await setGroupRate(req.user!, parse(groupRateInput, req.body));
  res.json({ ok: true });
});

// Normal prices and the size of a bigha, for the owner only
api.put('/rentals/:id/price', owner, async (req, res) => {
  await setPrice(req.user!, id(req.params), parse(priceInput, req.body).rupees);
  res.json({ ok: true });
});
api.put('/districts/:id/bigha', owner, async (req, res) => {
  await farmers.setBigha(req.user!, id(req.params), parse(bighaInput, req.body).acresPerBigha);
  res.json({ ok: true });
});

// Bookings. Each one gets its day and time when it is made
api.get('/times', office, async (req, res) => {
  res.json(await bookings.timesForField(parse(timesQuery, req.query)));
});
api.post('/bookings', office, async (req, res) => {
  const { farmerId, fieldId, ...order } = parse(bookingInput, req.body);
  const [saved] = await bookings.createBookings(req.user!, {
    ...order,
    families: [{ farmerId, fieldId }],
  });
  res.status(201).json(saved);
});
api.post('/bookings/group', office, async (req, res) => {
  res
    .status(201)
    .json(await bookings.createBookings(req.user!, parse(groupBookingInput, req.body)));
});
api.post('/bookings/:id/cancel', office, async (req, res) => {
  await bookings.cancelBooking(req.user!, id(req.params), parse(reasonInput, req.body).reason);
  res.json({ ok: true });
});

// The calendar: who goes where, and when. One press moves the jobs that lost their time
api.get('/calendar', office, async (req, res) => {
  res.json(await calendar.calendarDay(parse(dayQuery, req.query).day));
});
api.post('/calendar/rain', office, async (req, res) => {
  const closure = { kind: 'RAIN' as const, ...parse(rainInput, req.body) };
  res.json(await calendar.closeAndMove(req.user!, closure));
});
api.post('/calendar/rain-over', office, async (req, res) => {
  await calendar.endRain(parse(dayQuery, req.body).day);
  res.json({ ok: true });
});
api.post('/calendar/operator-away', office, async (req, res) => {
  const closure = { kind: 'LEAVE' as const, ...parse(awayInput, req.body) };
  res.json(await calendar.closeAndMove(req.user!, closure));
});
api.post('/calendar/operator-back', office, async (req, res) => {
  const { operatorId, day } = parse(backInput, req.body);
  await calendar.endLeave(req.user!, operatorId, day);
  res.json({ ok: true });
});

// The job sheet on the operator's phone. Each operator reaches only their own jobs
api.get('/my/jobs', operator, async (req, res) => {
  res.json(await jobs.myJobs(req.user!));
});
api.post('/my/photos', operator, upload, async (req, res) => {
  res.status(201).json(await files.saveFile(req.user!, 'FIELD_PHOTO', req.body));
});
api.post('/my/signatures', operator, upload, async (req, res) => {
  res.status(201).json(await files.saveFile(req.user!, 'SIGNATURE', req.body));
});
api.post('/my/jobs/:id/start', operator, async (req, res) => {
  await jobs.startJob(req.user!, id(req.params), parse(startInput, req.body));
  res.json({ ok: true });
});
api.post('/my/jobs/:id/diesel', operator, async (req, res) => {
  await jobs.addDiesel(req.user!, id(req.params), parse(dieselInput, req.body));
  res.json({ ok: true });
});
api.post('/my/jobs/:id/finish', operator, async (req, res) => {
  await jobs.finishJob(req.user!, id(req.params), parse(finishInput, req.body));
  res.json({ ok: true });
});

api.post('/my/jobs/:id/payment', operator, async (req, res) => {
  res.json(await jobs.payOnJob(req.user!, id(req.params), parse(paymentInput, req.body)));
});
api.post('/my/jobs/:id/breakdown', operator, async (req, res) => {
  await upkeep.reportBreakdown(req.user!, parse(breakdownInput, req.body), id(req.params));
  res.json({ ok: true });
});

// What the operators recorded, the bills that follow, and the diesel
api.get('/jobs/held', office, async (_req, res) => {
  res.json(await jobs.heldJobs());
});
api.get('/jobs/:id', office, async (req, res) => {
  res.json(await jobs.jobRecord(id(req.params)));
});
api.post('/jobs/:id/settle', office, async (req, res) => {
  await jobs.settleJob(req.user!, id(req.params), parse(settleInput, req.body));
  res.json({ ok: true });
});
api.get('/bills', office, async (req, res) => {
  res.json(await bills.listBills(parse(billListQuery, req.query)));
});
api.get('/bills/:id', office, async (req, res) => {
  res.json(await bills.getBill(id(req.params)));
});
api.put('/bills/:id/promise', office, async (req, res) => {
  const { promisedOn } = parse(promiseInput, req.body);
  await payments.promise(req.user!, id(req.params), promisedOn);
  res.json({ ok: true });
});
api.post('/bills/:id/remind', office, async (req, res) => {
  await payments.remindNow(req.user!, id(req.params));
  res.json({ ok: true });
});
api.post('/farmers/:id/payments', office, async (req, res) => {
  const input = parse(paymentInput, req.body);
  res.status(201).json(await payments.takePayment(req.user!, id(req.params), input));
});
api.post('/payments/:id/undo', office, async (req, res) => {
  await payments.undoPayment(req.user!, id(req.params), parse(reasonInput, req.body).reason);
  res.json({ ok: true });
});
api.get('/diesel', office, async (_req, res) => {
  res.json(await dieselWeek());
});

// Sprayers and pumps: out, back, and who is late
api.get('/tools', office, async (_req, res) => {
  res.json(await tools.toolsView());
});
api.post('/tools/give', office, async (req, res) => {
  res.status(201).json(await tools.giveTool(req.user!, parse(giveToolInput, req.body)));
});
api.post('/tool-photos', office, upload, async (req, res) => {
  res.status(201).json(await files.saveFile(req.user!, 'TOOL_PHOTO', req.body));
});
api.post('/tool-rentals/:id/take-back', office, async (req, res) => {
  res.json(await tools.takeBack(req.user!, id(req.params), parse(takeBackInput, req.body)));
});
api.post('/tool-rentals/:id/remind', office, async (req, res) => {
  await tools.remindLate(req.user!, id(req.params));
  res.json({ ok: true });
});
api.post('/tools/:id/repaired', office, async (req, res) => {
  await tools.toolRepaired(req.user!, id(req.params));
  res.json({ ok: true });
});

// Machines, breakdowns, services and spare parts
api.get('/upkeep/machines', workshop, async (_req, res) => {
  res.json(await upkeep.machinesView());
});
api.get('/upkeep/parts', workshop, async (_req, res) => {
  res.json(await upkeep.partsView());
});
api.post('/upkeep/parts', workshop, async (req, res) => {
  res.status(201).json(await upkeep.addPart(req.user!, parse(partInput, req.body)));
});
api.post('/upkeep/parts/:id/bought', workshop, async (req, res) => {
  await upkeep.partBought(req.user!, id(req.params), parse(boughtInput, req.body));
  res.json({ ok: true });
});
api.post('/upkeep/breakdowns', workshop, async (req, res) => {
  res.status(201).json(await upkeep.reportBreakdown(req.user!, parse(breakdownInput, req.body)));
});
api.post('/upkeep/breakdowns/:id/ready-on', workshop, async (req, res) => {
  const { readyOn } = parse(readyInput, req.body);
  res.json(await upkeep.setReadyOn(req.user!, id(req.params), readyOn));
});
api.post('/upkeep/breakdowns/:id/repaired', workshop, async (req, res) => {
  await upkeep.repaired(req.user!, id(req.params), parse(repairInput, req.body));
  res.json({ ok: true });
});
api.post('/upkeep/machines/:id/service', workshop, async (req, res) => {
  await upkeep.serviced(req.user!, id(req.params), parse(serviceInput, req.body));
  res.json({ ok: true });
});
api.post('/machines', owner, async (req, res) => {
  res.status(201).json(await upkeep.addMachine(req.user!, parse(newMachineInput, req.body)));
});
api.put('/machines/:id', owner, async (req, res) => {
  await upkeep.renameMachine(req.user!, id(req.params), parse(changeMachineInput, req.body));
  res.json({ ok: true });
});
api.delete('/machines/:id', owner, async (req, res) => {
  await upkeep.setMachineActive(req.user!, id(req.params), false);
  res.json({ ok: true });
});
api.post('/machines/:id/bring-back', owner, async (req, res) => {
  await upkeep.setMachineActive(req.user!, id(req.params), true);
  res.json({ ok: true });
});

// The owner's own part: what was earned, operators' pay, loans and the subsidy
api.get('/business/numbers', owner, async (req, res) => {
  res.json(await businessNumbers(parse(periodQuery, req.query).period));
});
api.get('/business/sheet', owner, async (req, res) => {
  const numbers = await businessNumbers(parse(periodQuery, req.query).period);
  res.attachment(`khetflow-${numbers.from}-to-${numbers.to}.csv`);
  // The mark in front tells Excel that the file holds Hindi and the rupee sign correctly.
  res.type('text/csv').send(`\uFEFF${asSheet(numbers)}`);
});
api.get('/business/pay', owner, async (_req, res) => {
  res.json(await moneyOut.operatorPay());
});
api.post('/business/pay/:id', owner, async (req, res) => {
  await moneyOut.payOperator(req.user!, id(req.params), parse(payoutInput, req.body).rupees);
  res.json({ ok: true });
});
api.put('/business/pay/:id/rate', owner, async (req, res) => {
  await moneyOut.setOperatorRate(req.user!, id(req.params), parse(priceInput, req.body).rupees);
  res.json({ ok: true });
});
api.put('/business/diesel-price', owner, async (req, res) => {
  await setDieselPrice(req.user!, parse(priceInput, req.body).rupees);
  res.json({ ok: true });
});
api.get('/business/loans', owner, async (_req, res) => {
  res.json(await moneyOut.loans());
});
api.post('/business/loans', owner, async (req, res) => {
  res.status(201).json(await moneyOut.addLoan(req.user!, parse(loanInput, req.body)));
});
api.post('/business/loans/:id/paid', owner, async (req, res) => {
  await moneyOut.emiPaid(req.user!, id(req.params), parse(emiInput, req.body).dueOn);
  res.json({ ok: true });
});
api.get('/business/claims', owner, async (_req, res) => {
  res.json(await moneyOut.subsidyClaims());
});
api.post('/business/claims', owner, async (req, res) => {
  res.status(201).json(await moneyOut.addClaim(req.user!, parse(claimInput, req.body)));
});
api.put('/business/claims/:id/stage', owner, async (req, res) => {
  await moneyOut.moveClaim(req.user!, id(req.params), parse(stageInput, req.body).stage);
  res.json({ ok: true });
});

// Staff accounts, for the owner only
api.get('/staff', owner, async (_req, res) => {
  res.json(await staff.listStaff());
});
api.post('/staff', owner, async (req, res) => {
  res.status(201).json(await staff.addStaff(req.user!, parse(newStaffInput, req.body)));
});
api.put('/staff/:id', owner, async (req, res) => {
  await staff.changeStaff(req.user!, id(req.params), parse(changeStaffInput, req.body));
  res.json({ ok: true });
});
api.delete('/staff/:id', owner, async (req, res) => {
  await staff.setStaffActive(req.user!, id(req.params), false);
  res.json({ ok: true });
});
api.post('/staff/:id/bring-back', owner, async (req, res) => {
  await staff.setStaffActive(req.user!, id(req.params), true);
  res.json({ ok: true });
});

// Messages
api.get('/messages', office, async (req, res) => {
  res.json(await listMessages(parse(pageQuery, req.query).page));
});

api.use((_req, res) => {
  res.status(404).json({ message: 'We could not find that.' });
});
