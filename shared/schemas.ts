// Input checks used by both the browser and the server.
import { z } from 'zod';
import { dayOf } from './days.ts';
import { chargeFor } from './job.ts';

// Our security header bans code made from text, so Zod must not try it.
z.config({ jitless: true });

const text = (label: string, max: number) =>
  z
    .string({ error: `Enter ${label}` })
    .trim()
    .min(1, `Enter ${label}`)
    .max(max, `Keep it under ${max} letters`);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} letters`)
    .nullish()
    .transform((value) => value || null);
const id = (message: string) => z.coerce.number({ error: message }).int(message).positive(message);
const date = (message: string) => z.iso.date(message);

/** Takes a number typed any usual way: 98765 43210, 098765-43210, +91 9876543210. */
export const phone = z
  .string({ error: 'Enter a 10-digit mobile number' })
  .transform((value) => value.replace(/[\s()-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number'));

const source = z.enum(
  ['CALL', 'MISSED_CALL', 'VOICE_NOTE', 'WALK_IN'],
  'Choose how they reached us',
);

export const loginInput = z.object({
  phone,
  password: z.string().min(1, 'Enter your password or PIN').max(200),
});

const PASSWORD_RULE = 'Use at least 8 letters or numbers';
export const newStaffInput = z.object({
  name: text('their name', 80),
  phone,
  role: z.enum(['MANAGER', 'OPERATOR', 'MECHANIC'], 'Choose what they do'),
  password: z.string({ error: PASSWORD_RULE }).min(8, PASSWORD_RULE).max(200),
});
/** An empty password keeps the old one. */
export const changeStaffInput = newStaffInput.extend({
  password: z
    .string()
    .max(200)
    .refine((value) => !value || value.length >= 8, PASSWORD_RULE)
    .default(''),
});

export const newRequestInput = z.object({
  source,
  phone,
  note: optionalText(500),
  audioFileId: z.coerce.number().int().positive().nullish(),
});

export const reasonInput = z.object({ reason: text('a reason', 200) });

const size = z.coerce
  .number({ error: 'Enter the size' })
  .positive('Size must be more than 0')
  .max(500, 'That is too large for one field')
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
    'Use at most 2 decimals',
  );

export const fieldInput = z.object({
  name: text('a name for the field', 60),
  villageId: id('Choose the village'),
  size,
  unit: z.enum(['BIGHA', 'ACRE'], 'Choose bigha or acre'),
});

export const farmerInput = z.object({
  name: text("the farmer's name", 80),
  phone,
  villageId: id('Choose the village'),
  groupId: z.coerce.number().int().positive().nullish(),
});

/** sharedPhone is sent after staff confirm that two families really use one number. */
export const newFarmerInput = farmerInput.extend({
  field: fieldInput.omit({ villageId: true }).nullish(),
  sharedPhone: z.boolean().default(false),
});

const crop = z.enum(['WHEAT', 'SOYBEAN', 'OTHER'], 'Choose the crop').nullish();
/** The time on screen, sent back exactly as it was shown. */
const chosenStart = z.iso.datetime({ error: 'Choose a day' }).nullish();
/** A machine needs a field and a time. A tool needs the day it is collected and the day it comes back. */
const wish = z.object({
  rentalTypeId: id('Choose what they need'),
  fieldId: z.coerce.number().int().positive().nullish(),
  crop,
  day: date('Choose the day'),
  until: z.iso.date('Choose the day it comes back').nullish(),
  start: chosenStart,
});
const backAfter = (value: { day: string; until?: string | null }) =>
  !value.until || value.until > value.day;
const backError = { path: ['until'], message: 'It comes back at least one day later' };

export const bookingInput = wish
  .extend({
    requestId: z.coerce.number().int().positive().nullish(),
    source: source.default('CALL'),
    farmerId: id('Choose the farmer'),
  })
  .refine(backAfter, backError);
/** The farmer books alone. Who they are comes from their login, never from the form. */
export const ownBookingInput = wish
  // The hours that suit the farmer. The work gets the first free time between them.
  .extend({ end: chosenStart })
  .refine(backAfter, backError)
  .refine(({ start, end }) => !end || (!!start && end > start && dayOf(end) === dayOf(start)), {
    path: ['end'],
    message: 'Choose a later time on the same day',
  });

export const groupBookingInput = z.object({
  requestId: z.coerce.number().int().positive().nullish(),
  source: source.default('CALL'),
  rentalTypeId: id('Choose what they need'),
  crop,
  day: date('Choose the first day'),
  callerPhone: phone,
  families: z
    .array(z.object({ farmerId: id('Choose the farmer'), fieldId: id('Choose the field') }))
    .min(1, 'Choose at least one family')
    .max(60, 'Book at most 60 families at a time'),
});

export const timesQuery = z.object({
  rentalTypeId: id('Choose what they need'),
  fieldId: id('Choose the field'),
  from: date('Choose a day'),
});

export const rainInput = z
  .object({
    from: date('Choose the first wet day'),
    until: date('Choose the day work can start again'),
  })
  .refine((value) => value.until > value.from, {
    path: ['until'],
    message: 'Choose a day after the first wet day',
  });
export const awayInput = z
  .object({
    operatorId: id('Choose the operator'),
    from: date('Choose the first day away'),
    to: date('Choose the last day away'),
  })
  .refine((value) => value.to >= value.from, {
    path: ['to'],
    message: 'The last day cannot be before the first',
  });
export const dayQuery = z.object({ day: date('Choose a day') });
export const backInput = z.object({
  operatorId: id('Choose the operator'),
  day: date('Choose a day'),
});
export const freeQuery = z.object({ rentalTypeId: z.coerce.number().int().positive().optional() });

export const groupInput = z
  .object({
    name: text('a name for the group', 80),
    villageId: id('Choose the village'),
    memberIds: z
      .array(id('Choose the farmer'))
      .min(1, 'Choose at least one family')
      .max(200, 'A group can have at most 200 families'),
    headFarmerId: id('Choose the head'),
  })
  .refine((value) => value.memberIds.includes(value.headFarmerId), {
    path: ['headFarmerId'],
    message: 'The head must be one of the chosen families',
  });

/** In rupees as people say it. */
const rate = z.coerce
  .number({ error: 'Enter the rate' })
  .min(1, 'Enter a rate between ₹1 and ₹1,00,000')
  .max(100_000, 'Enter a rate between ₹1 and ₹1,00,000')
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
    'Use at most 2 decimals',
  );
export const priceInput = z.object({ rupees: rate });
/** Empty means the normal price. */
export const groupRateInput = z.object({
  groupId: id('Choose the group'),
  rentalTypeId: id('Choose the machine'),
  rupees: z.union([z.literal('').transform(() => null), z.null(), rate]),
});

const BIGHA_RULE = 'Enter a size between 0.1 and 2 acres';
export const bighaInput = z.object({
  acresPerBigha: z.coerce
    .number({ error: BIGHA_RULE })
    .min(0.1, BIGHA_RULE)
    .max(2, BIGHA_RULE)
    .refine(
      (value) => Math.abs(value * 10_000 - Math.round(value * 10_000)) < 1e-6,
      'Use at most 4 decimals',
    ),
});

/** Money that may be nothing, such as labour done by our own mechanic. */
const money = z.coerce
  .number({ error: 'Enter the amount in rupees' })
  .min(0, 'Enter the amount in rupees')
  .max(1_000_000, 'Check the amount')
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
    'Use at most 2 decimals',
  )
  .default(0);

/** A number typed into a box. An empty box is an error, not a zero. */
const typed = (message: string) =>
  z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number({ error: message }),
  );
const oneDecimal = (value: number) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-6;
const reading = typed('Enter the hour meter reading')
  .refine((value) => value >= 0 && value < 100_000, 'Check the reading')
  .refine(oneDecimal, 'Use at most 1 decimal');
const stuckHours = z.coerce
  .number({ error: 'Choose how long' })
  .min(0, 'Choose how long')
  .max(12, 'Choose how long')
  .multipleOf(0.25, 'Choose how long');
/** How long ago the phone saved this step. Unlike a time, it is right even if the phone's clock is not. */
const secondsAgo = z.coerce
  .number()
  .min(0)
  .max(7 * 86_400)
  .default(0);

export const startInput = z.object({ meterStart: reading, secondsAgo });
export const dieselInput = z.object({
  entryId: z.uuid(),
  litres: typed('Enter the litres')
    .refine((value) => value > 0 && value <= 400, 'Enter between 1 and 400 litres')
    .refine(oneDecimal, 'Use at most 1 decimal'),
  secondsAgo,
});

const MOST_HOURS = 24;
const work = z.object({
  meterStart: reading,
  meterEnd: reading,
  acres: size,
  stuckHours,
  /** Acres still to do, when the work had to stop half way. They are booked again by themselves. */
  leftAcres: z.coerce
    .number({ error: 'Enter the acres left' })
    .min(0, 'Enter the acres left')
    .max(500, 'That is too large for one field')
    .default(0),
});
function checkWork(value: z.output<typeof work>, context: z.RefinementCtx) {
  const wrong = (path: string, message: string) =>
    context.addIssue({ code: 'custom', path: [path], message });
  const { engineHours, workedHours } = chargeFor({ ...value, unit: 'HOUR', ratePaise: 1 });
  if (engineHours <= 0) wrong('meterEnd', 'The end reading must be more than the start reading');
  else if (engineHours > MOST_HOURS)
    wrong('meterEnd', `That is ${engineHours} hours of work. Check both readings`);
  else if (workedHours <= 0) wrong('stuckHours', `The engine ran only ${engineHours} hours in all`);
}
/** What the operator types when the work is over. */
export const workInput = work.superRefine(checkWork);
/** The same, with the photo and the farmer's answer. Saved together or not at all. */
export const finishInput = work
  .extend({
    photoFileId: id('Take a photo of the finished field'),
    answer: z.enum(['AGREED', 'NOT_RIGHT', 'NOT_HERE'], "Choose the farmer's answer"),
    signerName: optionalText(80),
    signatureFileId: z.coerce.number().int().positive().nullish(),
    note: optionalText(200),
    shownAmountPaise: z.coerce.number().int().positive(),
    secondsAgo,
  })
  .superRefine(checkWork)
  .superRefine((value, context) => {
    const need = (path: string, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    if (value.answer === 'AGREED' && !value.signerName) need('signerName', 'Enter who is signing');
    if (value.answer === 'AGREED' && !value.signatureFileId)
      need('signatureFileId', 'The farmer needs to sign');
    if (value.answer === 'NOT_RIGHT' && !value.note) need('note', 'Enter what the farmer says');
  });
/** The office corrects what was recorded. The amount still follows by itself. */
export const settleInput = z.object({
  acres: size,
  stuckHours,
  note: text('what was agreed', 200),
});

/** A machine that stopped. The operator picks it and what is wrong, nothing more. */
export const breakdownInput = z.object({
  machineId: id('Choose the machine'),
  problem: z.enum(['ENGINE', 'BELT', 'TYRE', 'HYDRAULICS', 'OTHER'], 'Choose what is wrong'),
  note: optionalText(200),
  /** The job it stopped on, if none of that field is done. It moves to another machine. */
  nothingDone: z.boolean().default(false),
});
export const readyInput = z.object({ readyOn: date('Choose the day it is ready') });
const parts = z
  .array(
    z.object({ partId: id('Choose the part'), quantity: z.coerce.number().int().min(1).max(99) }),
  )
  .max(20)
  .default([]);
export const repairInput = z.object({ parts, shopRupees: money });
export const serviceInput = z.object({
  meterReading: reading,
  parts,
  labourRupees: money,
  note: optionalText(200),
});
export const partInput = z.object({
  name: text('the name of the part', 60),
  machineType: z.enum(['TRACTOR', 'SEED_DRILL', 'HARVESTER', 'STRAW_REAPER'], 'Choose the machine'),
  minStock: z.coerce.number({ error: 'Enter how many to keep' }).int().min(0).max(999),
  rupees: rate,
});
export const boughtInput = z.object({
  quantity: typed('Enter how many').refine(
    (value) => Number.isInteger(value) && value > 0 && value < 1000,
    'Enter how many',
  ),
  rupees: rate,
});
export const newMachineInput = z.object({
  type: z.enum(['TRACTOR', 'SEED_DRILL', 'HARVESTER', 'STRAW_REAPER'], 'Choose the kind'),
  name: text('the make and model', 60),
});
export const changeMachineInput = z.object({ name: text('the make and model', 60) });

/** With a booking, or for someone who simply walked in. */
export const giveToolInput = z
  .object({
    bookingId: z.coerce.number().int().positive().nullish(),
    farmerId: z.coerce.number().int().positive().nullish(),
    toolId: id('Choose the tool'),
    condition: z.enum(['GOOD', 'WORN'], 'Choose its condition'),
    dueOn: date('Choose the day it comes back'),
  })
  .refine((value) => value.bookingId || value.farmerId, {
    path: ['farmerId'],
    message: 'Choose the farmer',
  });
export const takeBackInput = z
  .object({
    condition: z.enum(['GOOD', 'WORN', 'DAMAGED'], 'Choose its condition'),
    /** Never read an empty box as nothing: the whole deposit would go back. */
    damageRupees: typed('Enter the repair cost, or 0 if the farmer does not pay').refine(
      (value) => money.safeParse(value).success,
      'Check the amount',
    ),
    damageNote: optionalText(200),
    damagePhotoId: z.coerce.number().int().positive().nullish(),
    /** What the farmer was told, so the bill can never say something else. */
    shownPaise: z.coerce.number().int().min(0),
  })
  .superRefine((value, context) => {
    const need = (path: string, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    if (value.condition !== 'DAMAGED') {
      if (value.damageRupees) need('damageRupees', 'Only a damaged tool has a repair cost');
      return;
    }
    if (!value.damageNote) need('damageNote', 'Enter what is damaged');
  });

/** Money that was really given or taken, so never nothing. */
const amount = (most: number) =>
  typed('Enter the amount in rupees')
    .refine((value) => value > 0, 'Enter the amount in rupees')
    .refine((value) => value <= most, 'Check the amount')
    .refine(
      (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
      'Use at most 2 decimals',
    );

/** Cash or UPI from a farmer. entryId is made when the box opens, so pressing twice saves once. */
export const paymentInput = z
  .object({
    entryId: z.uuid(),
    rupees: amount(1_000_000),
    method: z.enum(['CASH', 'UPI'], 'Choose cash or UPI'),
    upiRef: z
      .string()
      .nullish()
      .transform((value) => value?.replace(/\s/g, '') || null),
    secondsAgo,
  })
  .refine((value) => value.method === 'CASH' || /^\d{12}$/.test(value.upiRef ?? ''), {
    path: ['upiRef'],
    message: 'Enter the 12 digits of the UPI number',
  })
  // Typed a UPI number, then the farmer paid in cash after all.
  .transform((value) => (value.method === 'CASH' ? { ...value, upiRef: null } : value))
  .transform((value) => ({ ...value, upiRef: value.method === 'UPI' ? value.upiRef : null }));
export const promiseInput = z.object({ promisedOn: date('Choose the day') });

export const payoutInput = z.object({ rupees: amount(1_000_000) });
export const loanInput = z.object({
  machineId: id('Choose the machine'),
  lender: text('the name of the bank', 60),
  rupees: amount(1_000_000),
  firstDue: date('Choose the day of the next EMI'),
  months: typed('Enter how many EMIs').refine(
    (value) => Number.isInteger(value) && value >= 1 && value <= 120,
    'Enter between 1 and 120',
  ),
});
export const emiInput = z.object({ dueOn: date('Choose the EMI') });
export const claimInput = z.object({
  machineId: id('Choose the machine'),
  rupees: amount(100_000_000),
  percent: typed('Enter the percent').refine(
    (value) => value > 0 && value <= 100 && oneDecimal(value),
    'Enter between 1 and 100',
  ),
  appliedOn: date('Choose the day you applied'),
});
export const stageInput = z.object({
  stage: z.enum(['APPLIED', 'INSPECTED', 'APPROVED', 'RECEIVED'], 'Choose the step'),
});
export const periodQuery = z.object({
  period: z.enum(['TODAY', 'WEEK', 'SEASON']).default('WEEK'),
});

const page = z.coerce.number().int().positive().default(1);
export const billListQuery = z.object({
  show: z.enum(['UNPAID', 'ALL']).default('UNPAID'),
  page,
});
export const farmerListQuery = z.object({
  search: z.string().trim().max(80).default(''),
  villageId: z.coerce.number().int().positive().optional(),
  page,
});
export const requestListQuery = z.object({
  status: z.enum(['NEW', 'BOOKED', 'CLOSED']).default('NEW'),
  page,
});
export const familiesQuery = z
  .object({
    villageId: z.coerce.number().int().positive().optional(),
    groupId: z.coerce.number().int().positive().optional(),
  })
  .refine((value) => value.villageId || value.groupId, 'Choose a village or a group');
export const pageQuery = z.object({ page });
export const idParam = z.object({ id: z.coerce.number().int().positive() });
export const phoneParam = z.object({ phone });
