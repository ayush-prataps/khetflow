import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { toAcres } from '../shared/area.ts';
import { rupees } from '../shared/format.ts';
import { atHour, freeTimes } from '../shared/plan.ts';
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
    wantedFrom: '2026-12-27',
    wantedTo: '2026-12-29',
  };
  const field = { name: 'Big field', size: '12', unit: 'BIGHA' };
  const farmer = {
    name: 'Ramesh',
    phone: '+91 70002 00001',
    villageId: '1',
    groupId: null,
  };
  const work = { meterStart: '1200', meterEnd: '1203.5', acres: '3', stuckHours: '1' };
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
    [schemas.bookingInput, { ...booking, farmerId: 1, fieldId: null, requestId: undefined }],
    [
      schemas.groupBookingInput,
      { ...booking, callerPhone: '7000200006', families: [{ farmerId: 1, fieldId: 1 }] },
    ],
    [schemas.planChange, { kind: 'RAIN', from: '2026-12-27', until: '2026-12-28' }],
    [schemas.planChange, { kind: 'LEAVE', operatorId: '4', from: '2026-12-27', to: '2026-12-27' }],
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
  ];
  for (const [schema, typed] of forms) {
    const sent = schema.parse(typed);
    expect(schema.parse(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
  }
});

test('the last day cannot be before the first', () => {
  const result = schemas.bookingInput.safeParse({
    farmerId: 1,
    rentalTypeId: 1,
    wantedFrom: '2026-12-29',
    wantedTo: '2026-12-27',
  });
  expect(result.error?.issues[0]?.path).toEqual(['wantedTo']);
});

test('free time leaves out jobs, the drive to them and gaps too short to use', () => {
  const day = '2026-12-27';
  const at = (hour: number) => atHour(day, hour);
  const busy = [
    { from: at(11), to: at(13), driveMinutes: 60 },
    { from: at(6), to: at(8), driveMinutes: 0 },
    { from: at(13.75), to: at(15), driveMinutes: 30 },
  ];
  expect(freeTimes(busy, at(6), at(19))).toEqual([
    { from: at(8), to: at(10) },
    { from: at(15), to: at(19) },
  ]);
  expect(freeTimes([{ from: at(0), to: at(24), driveMinutes: 0 }], at(6), at(19))).toEqual([]);
});
