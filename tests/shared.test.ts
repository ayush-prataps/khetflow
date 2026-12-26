import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { toAcres } from '../shared/area.ts';
import { nextReminder } from '../shared/bill.ts';
import { addMonths, daysBetween, weekStart } from '../shared/days.ts';
import { rupees } from '../shared/format.ts';
import { payFor, seasonStart, splitEqually } from '../shared/job.ts';
import { asSheet, asText, type Numbers } from '../shared/numbers.ts';
import { toolCharge } from '../shared/tool.ts';
import * as schemas from '../shared/schemas.ts';

describe('field size', () => {
  test('12 bigha is a different size in each district', () => {
    expect(toAcres(12, 'BIGHA', 0.2755)).toBe(3.31);
    expect(toAcres(12, 'BIGHA', 0.3444)).toBe(4.13);
  });
  test('acres are kept as they are', () => {
    expect(toAcres(3.35, 'ACRE', 0.2755)).toBe(3.35);
  });
  test('never drifts from exact arithmetic for any size up to 500', () => {
    for (let hundredths = 1; hundredths <= 50_000; hundredths++) {
      const exact = (BigInt(hundredths) * 2755n * 2n + 10_000n) / 20_000n;
      expect(toAcres(hundredths / 100, 'BIGHA', 0.2755)).toBe(Number(exact) / 100);
    }
  });
});

test('money is shown the Indian way, with paise only when there are any', () => {
  expect(rupees(12_345_600)).toBe('₹1,23,456');
  expect(rupees(85_050)).toBe('₹850.50');
  expect(rupees(0)).toBe('₹0');
});

test('a phone number can be typed any usual way', () => {
  for (const typed of [
    '9876543210',
    '98765 43210',
    '+91 98765-43210',
    '09876543210',
    '919876543210',
  ]) {
    expect(schemas.phone.parse(typed)).toBe('9876543210');
  }
  for (const typed of ['987654321', '1234567890', '98765432101', 'abcdefghij', '']) {
    expect(schemas.phone.safeParse(typed).success).toBe(false);
  }
});

test('whatever the browser check produces, the server check accepts unchanged', () => {
  const booking = {
    rentalTypeId: '2',
    crop: 'WHEAT',
    day: '2026-12-27',
  };
  const field = { name: 'Big field', size: '12', unit: 'BIGHA' };
  const farmer = {
    name: 'Ramesh',
    phone: '+91 70002 00001',
    villageId: '1',
    groupId: null,
  };
  const work = {
    meterStart: '1200',
    meterEnd: '1203.5',
    acres: '3',
    stuckHours: '1',
    leftAcres: '0.5',
  };
  const forms: [z.ZodType, object][] = [
    [schemas.loginInput, { phone: '70001 00002', password: 'x' }],
    [
      schemas.newStaffInput,
      { name: 'Asha', phone: '70001 00050', role: 'MANAGER', password: 'a long one' },
    ],
    [
      schemas.changeStaffInput,
      { name: 'Asha', phone: '70001 00050', role: 'MECHANIC', password: '' },
    ],
    [
      schemas.newRequestInput,
      { source: 'CALL', phone: '70002 00001', note: '', audioFileId: null },
    ],
    [schemas.reasonInput, { reason: ' Wrong number ' }],
    [schemas.farmerInput, farmer],
    [schemas.newFarmerInput, { ...farmer, field }],
    [schemas.fieldInput, { ...field, villageId: '1' }],
    [
      schemas.bookingInput,
      { ...booking, farmerId: 1, fieldId: 1, start: '2026-12-27T02:30:00.000Z', until: null },
    ],
    [schemas.ownBookingInput, { rentalTypeId: 5, day: '2026-12-27', until: '2026-12-29' }],
    [
      schemas.groupBookingInput,
      { ...booking, callerPhone: '7000200006', families: [{ farmerId: 1, fieldId: 1 }] },
    ],
    [schemas.rainInput, { from: '2026-12-27', until: '2026-12-28' }],
    [schemas.awayInput, { operatorId: '4', from: '2026-12-27', to: '2026-12-27' }],
    [schemas.breakdownInput, { machineId: '4', problem: 'BELT', note: '' }],
    [schemas.repairInput, { parts: [{ partId: 1, quantity: 2 }], shopRupees: '350.50' }],
    [schemas.serviceInput, { meterReading: '1204.5', parts: [], labourRupees: 0, note: '' }],
    [schemas.partInput, { name: 'Fan belt', machineType: 'TRACTOR', minStock: '2', rupees: '450' }],
    [schemas.boughtInput, { quantity: '4', rupees: '450' }],
    [schemas.newMachineInput, { type: 'TRACTOR', name: 'Swaraj 744' }],
    [schemas.giveToolInput, { bookingId: 1, toolId: '3', condition: 'GOOD', dueOn: '2026-12-29' }],
    [
      schemas.takeBackInput,
      {
        condition: 'DAMAGED',
        damageRupees: '600',
        damageNote: 'Broken hose',
        damagePhotoId: null,
        shownPaise: 60_000,
      },
    ],
    [schemas.groupInput, { name: 'Samuh', villageId: '1', memberIds: [1, 2], headFarmerId: '2' }],
    [schemas.groupRateInput, { groupId: 1, rentalTypeId: 2, rupees: '850.50' }],
    [schemas.groupRateInput, { groupId: 1, rentalTypeId: 2, rupees: '' }],
    [schemas.priceInput, { rupees: '1250.50' }],
    [schemas.bighaInput, { acresPerBigha: '0.2755' }],
    [schemas.startInput, { meterStart: '1204.5' }],
    [schemas.dieselInput, { entryId: '7d0c1f0e-2f5b-4c8e-9a55-0c4c3f5b6a71', litres: '25.5' }],
    [schemas.workInput, work],
    [
      schemas.finishInput,
      { ...work, photoFileId: 1, answer: 'NOT_HERE', shownAmountPaise: 250000, secondsAgo: 12.5 },
    ],
    [schemas.settleInput, { acres: '3', stuckHours: '1', note: ' Agreed ' }],
    [
      schemas.paymentInput,
      {
        entryId: '7d0c1f0e-2f5b-4c8e-9a55-0c4c3f5b6a71',
        rupees: '2000',
        method: 'UPI',
        upiRef: '5361 2345 6789',
      },
    ],
    [schemas.promiseInput, { promisedOn: '2027-01-12' }],
    [schemas.payoutInput, { rupees: '1160' }],
    [
      schemas.loanInput,
      { machineId: '4', lender: 'Bank', rupees: '18500', firstDue: '2027-01-05', months: '12' },
    ],
    [schemas.emiInput, { dueOn: '2027-01-05' }],
    [
      schemas.claimInput,
      { machineId: '18', rupees: '2450000', percent: '40', appliedOn: '2026-10-13' },
    ],
    [schemas.stageInput, { stage: 'INSPECTED' }],
  ];
  for (const [schema, typed] of forms) {
    const sent = schema.parse(typed);
    expect(schema.parse(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
  }
});

test('a tool comes back at least one day later, and only a damaged one has a repair cost', () => {
  const tool = { farmerId: 1, rentalTypeId: 5, day: '2026-12-29', until: '2026-12-29' };
  expect(schemas.bookingInput.safeParse(tool).error?.issues[0]?.path).toEqual(['until']);
  const back = { condition: 'GOOD', damageRupees: '500', damageNote: '', shownPaise: 0 };
  expect(schemas.takeBackInput.safeParse(back).error?.issues[0]?.path).toEqual(['damageRupees']);
  // An empty repair cost is asked for. Reading it as nothing would give the whole deposit back.
  const cost = (damageRupees: string) =>
    schemas.takeBackInput.safeParse({
      ...back,
      condition: 'DAMAGED',
      damageNote: 'Cracked tank',
      damageRupees,
    });
  expect(cost('').error?.issues[0]?.path).toEqual(['damageRupees']);
  expect(cost('0').success).toBe(true);
  expect(cost('-5').success).toBe(false);
});

describe('what a tool costs', () => {
  const tool = { ratePaise: 30_000, depositPaise: 100_000, damagePaise: 0, out: '2026-12-30' };
  const sums = (extra: object) =>
    toolCharge({ ...tool, due: '2027-01-02', back: '2027-01-02', ...extra });

  test('is counted in days, also over the new year', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(sums({})).toMatchObject({ days: 3, lateDays: 0, onBillPaise: 90_000 });
  });
  test('early costs only the days it was kept, and never less than one', () => {
    expect(sums({ back: '2026-12-31' })).toMatchObject({ days: 1, onBillPaise: 30_000 });
    expect(sums({ back: '2026-12-30' })).toMatchObject({ days: 1, onBillPaise: 30_000 });
  });
  test('late days are charged on their own line', () => {
    expect(sums({ back: '2027-01-04' })).toMatchObject({
      days: 3,
      lateDays: 2,
      rentPaise: 90_000,
      latePaise: 60_000,
      refundPaise: 100_000,
    });
  });
  test('damage comes out of the deposit first, and only the rest goes on the bill', () => {
    expect(sums({ damagePaise: 60_000 })).toMatchObject({
      refundPaise: 40_000,
      extraDamagePaise: 0,
      onBillPaise: 90_000,
    });
    expect(sums({ damagePaise: 130_000 })).toMatchObject({
      refundPaise: 0,
      extraDamagePaise: 30_000,
      onBillPaise: 120_000,
    });
  });
});

describe('when a bill is asked for again', () => {
  const bill = { firstCharge: '2026-12-20', promisedOn: null, remindedOn: null };
  test('after 15 days, then every week until it is paid', () => {
    expect(nextReminder(bill)).toBe('2027-01-04');
    expect(nextReminder({ ...bill, remindedOn: '2027-01-04' })).toBe('2027-01-11');
  });
  test('never before the day the farmer promised', () => {
    expect(nextReminder({ ...bill, promisedOn: '2027-02-01' })).toBe('2027-02-01');
    const again = { ...bill, promisedOn: '2027-02-01', remindedOn: '2027-01-04' };
    expect(nextReminder(again)).toBe('2027-02-01');
    expect(nextReminder({ ...again, remindedOn: '2027-02-01' })).toBe('2027-02-08');
  });
});

test('weeks start on Monday, seasons on 1 June and 1 November, and months keep their day', () => {
  expect(['2026-12-27', '2026-12-28'].map(weekStart)).toEqual(['2026-12-21', '2026-12-28']);
  expect(['2026-10-31', '2026-11-01', '2027-01-15'].map(seasonStart)).toEqual([
    '2026-06-01',
    '2026-11-01',
    '2026-11-01',
  ]);
  expect([1, 2, 12].map((months) => addMonths('2027-01-31', months))).toEqual([
    '2027-02-28',
    '2027-03-31',
    '2028-01-31',
  ]);
});

test('shared money is split to the last paisa, and pay follows the hour meter', () => {
  expect(splitEqually(250_001, 2)).toEqual([125_001, 125_000]);
  expect(splitEqually(100, 3).reduce((sum, part) => sum + part)).toBe(100);
  expect(payFor(3.5, 10_000)).toBe(35_000);
  expect(payFor(Number((1203.1 - 1200.7).toFixed(10)), 10_050)).toBe(24_120);
});

test('cash never carries a UPI number, and UPI never goes without one', () => {
  const paid = { entryId: '7d0c1f0e-2f5b-4c8e-9a55-0c4c3f5b6a71', rupees: '500' };
  const cash = schemas.paymentInput.parse({ ...paid, method: 'CASH', upiRef: '536123456789' });
  expect(cash.upiRef).toBeNull();
  for (const upiRef of ['', '12345', null])
    expect(schemas.paymentInput.safeParse({ ...paid, method: 'UPI', upiRef }).success).toBe(false);
});

describe('sharing the numbers', () => {
  const farmer = { id: 1, name: '=Ramesh', billId: 2001, owedPaise: 100_000, promisedOn: null };
  const machine = { id: 1, code: 'TR-1', name: 'Seed drill, 9 rows', type: 'TRACTOR' as const };
  const zero = { incomePaise: 0, dieselPaise: 0, payPaise: 0, upkeepPaise: 0, leftPaise: 0 };
  const numbers: Numbers = {
    period: 'SEASON',
    from: '2026-11-01',
    to: '2026-12-27',
    days: 57,
    machines: [{ ...machine, ...zero, hours: 0, daysWorked: 0, emiPaise: 1_850_000 }],
    tools: [],
    incomePaise: 0,
    costPaise: 0,
    leftPaise: 0,
    received: { cashPaise: 50_000, upiPaise: 25_000 },
    notConfirmed: 0,
    owedPaise: 150_000,
    villages: [
      {
        village: 'Sanwer',
        owedPaise: 150_000,
        farmers: [farmer, { ...farmer, billId: 2002, owedPaise: 50_000 }],
      },
    ],
  };
  test('one farmer with two unpaid bills is one farmer', () => {
    const text = asText(numbers);
    expect(text).toContain('Still owed today: ₹1,500 by 1 farmer');
    expect(text).toContain('Money received: ₹750');
    expect(text).toContain('*Did not work*\nTR-1');
  });
  test('a name can never become a formula in Excel, and commas stay inside their cell', () => {
    const rows = asSheet(numbers).split('\r\n');
    expect(rows).toContain("Sanwer,'=Ramesh,2001,1000,");
    expect(rows).toContain('TR-1,"Seed drill, 9 rows",0,0,0,0,0,0,0,57,18500');
  });
});
