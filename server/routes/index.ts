import express, { Router } from 'express';
import {
  backInput,
  bighaInput,
  bookingInput,
  bookingListQuery,
  changeStaffInput,
  dayQuery,
  familiesQuery,
  farmerInput,
  farmerListQuery,
  fieldInput,
  groupBookingInput,
  groupInput,
  groupRateInput,
  idParam,
  loginInput,
  newFarmerInput,
  newRequestInput,
  newStaffInput,
  pageQuery,
  phoneParam,
  planChange,
  priceInput,
  queueQuery,
  reasonInput,
  requestListQuery,
  savePlanInput,
} from '@shared/schemas.ts';
import { allow, clearSession, currentUser, sessionToken, setSession } from '../access.ts';
import { parse } from '../errors.ts';
import * as bookings from '../rules/bookings.ts';
import * as farmers from '../rules/farmers.ts';
import * as files from '../rules/files.ts';
import * as groups from '../rules/groups.ts';
import { logIn, logOut } from '../rules/login.ts';
import { listMessages } from '../rules/messages.ts';
import * as overview from '../rules/overview.ts';
import * as plan from '../rules/plan.ts';
import { publicQueue } from '../rules/queue.ts';
import { setGroupRate, setPrice } from '../rules/rates.ts';
import * as requests from '../rules/requests.ts';
import * as staff from '../rules/staff.ts';

const office = allow('OWNER', 'MANAGER');
const owner = allow('OWNER');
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

// The queue, open to everyone
api.get('/queue', async (req, res) => {
  res.json(await publicQueue(parse(queueQuery, req.query).rentalTypeId));
});

// Overview
api.get('/today', office, async (_req, res) => {
  res.json(await overview.todayView());
});
api.get('/lookups', office, async (_req, res) => {
  res.json(await overview.lookups());
});
api.get('/fleet', office, async (_req, res) => {
  res.json(await overview.fleet());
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
api.post(
  '/voice-notes',
  office,
  express.raw({ type: () => true, limit: files.MAX_UPLOAD }),
  async (req, res) => {
    const content = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    res.status(201).json(await files.saveVoiceNote(req.user!, content));
  },
);
api.get('/files/:id', office, async (req, res) => {
  const file = await files.findFile(id(req.params));
  res.type(file.mime).sendFile(file.path);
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

// Bookings
api.get('/bookings', office, async (req, res) => {
  res.json(await bookings.listBookings(parse(bookingListQuery, req.query)));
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

// The plan: who goes where, and when
api.get('/plan', office, async (req, res) => {
  res.json(await plan.planDay(parse(dayQuery, req.query).day));
});
api.get('/plan/preview', office, async (req, res) => {
  res.json(await plan.previewPlan(parse(planChange, req.query)));
});
api.post('/plan', office, async (req, res) => {
  const { change, version } = parse(savePlanInput, req.body);
  res.json(await plan.savePlan(req.user!, change, version));
});
api.post('/plan/rain-over', office, async (req, res) => {
  await plan.endRain(parse(dayQuery, req.body).day);
  res.json({ ok: true });
});
api.post('/plan/operator-back', office, async (req, res) => {
  const { operatorId, day } = parse(backInput, req.body);
  await plan.endLeave(req.user!, operatorId, day);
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
