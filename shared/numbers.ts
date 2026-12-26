// The owner's numbers, and the two ways to pass them on: a text for WhatsApp and a spreadsheet.
import { count, day, dayRange, rupees } from './format.ts';
import type { MachineType, Period } from './labels.ts';
import { PERIODS } from './labels.ts';

export interface MachineNumbers {
  id: number;
  code: string;
  name: string;
  type: MachineType;
  incomePaise: number;
  dieselPaise: number;
  payPaise: number;
  upkeepPaise: number;
  leftPaise: number;
  hours: number;
  daysWorked: number;
  /** Paid every month whether the machine works or not, so it is never mixed into the running cost. */
  emiPaise: number | null;
}
export interface VillageDues {
  village: string;
  owedPaise: number;
  farmers: {
    id: number;
    name: string;
    billId: number;
    owedPaise: number;
    promisedOn: string | null;
  }[];
}
export interface Numbers {
  period: Period;
  from: string;
  to: string;
  days: number;
  machines: MachineNumbers[];
  tools: { name: string; incomePaise: number }[];
  incomePaise: number;
  costPaise: number;
  leftPaise: number;
  received: { cashPaise: number; upiPaise: number };
  /** Finished work the farmer has not confirmed. It is not income yet. */
  notConfirmed: number;
  owedPaise: number;
  villages: VillageDues[];
}

export const costOf = (machine: MachineNumbers) =>
  machine.dieselPaise + machine.payPaise + machine.upkeepPaise;
export const idle = (numbers: Numbers) => numbers.machines.filter((machine) => !machine.daysWorked);
/** People, not bills: one farmer can owe on the bills of two seasons. */
export const farmersIn = (villages: VillageDues[]) =>
  new Set(villages.flatMap((village) => village.farmers.map((farmer) => farmer.id))).size;

const BUSINESS = 'Dharti Agri Rentals';

/** Short enough to read on a phone. Stars make a line bold in WhatsApp. */
export function asText(numbers: Numbers) {
  const best = numbers.machines.filter((machine) => machine.leftPaise > 0).slice(0, 3);
  const still = idle(numbers);
  const villages = numbers.villages.slice(0, 5);
  return [
    `*${BUSINESS}*`,
    `${PERIODS[numbers.period]}, ${dayRange(numbers.from, numbers.to)}`,
    '',
    `Earned: ${rupees(numbers.incomePaise)}`,
    `Running cost: ${rupees(numbers.costPaise)}`,
    `*Left over: ${rupees(numbers.leftPaise)}*`,
    `Money received: ${rupees(numbers.received.cashPaise + numbers.received.upiPaise)}`,
    `Still owed today: ${rupees(numbers.owedPaise)} by ${count(farmersIn(numbers.villages), 'farmer')}`,
    ...(best.length
      ? ['', '*Made the most*', ...best.map((one) => `${one.code}: ${rupees(one.leftPaise)}`)]
      : []),
    ...(still.length ? ['', '*Did not work*', still.map((one) => one.code).join(', ')] : []),
    ...(villages.length
      ? ['', '*Who owes*', ...villages.map((one) => `${one.village}: ${rupees(one.owedPaise)}`)]
      : []),
  ].join('\n');
}

/** A name that begins with = or + would be run as a formula by Excel, so it gets a quote in front. */
function cell(value: string | number) {
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const inRupees = (paise: number) => paise / 100;

export function asSheet(numbers: Numbers) {
  const rows: (string | number)[][] = [
    [BUSINESS, PERIODS[numbers.period], numbers.from, numbers.to],
    ['Amounts in rupees'],
    [],
    [
      ...['Machine', 'Name', 'Earned', 'Diesel', 'Operator pay', 'Service and repairs'],
      ...['Left over', 'Hours worked', 'Days worked', 'Days in all', 'Loan EMI each month'],
    ],
    ...numbers.machines.map((one) => [
      ...[one.code, one.name, inRupees(one.incomePaise), inRupees(one.dieselPaise)],
      ...[inRupees(one.payPaise), inRupees(one.upkeepPaise), inRupees(one.leftPaise)],
      ...[one.hours, one.daysWorked, numbers.days, one.emiPaise ? inRupees(one.emiPaise) : ''],
    ]),
    ...numbers.tools.map((tool) => [tool.name, '', inRupees(tool.incomePaise)]),
    ['Total', '', inRupees(numbers.incomePaise), '', '', '', inRupees(numbers.leftPaise)],
    [],
    ['Village', 'Farmer', 'Bill', 'Still owed', 'Promised to pay on'],
    ...numbers.villages.flatMap((village) =>
      village.farmers.map((farmer) => [
        ...[village.village, farmer.name, farmer.billId, inRupees(farmer.owedPaise)],
        farmer.promisedOn ? day(farmer.promisedOn) : '',
      ]),
    ),
    ['Total', '', '', inRupees(numbers.owedPaise)],
  ];
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
