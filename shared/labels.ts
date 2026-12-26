// Plain words for every code stored in the database.
export const ROLES = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  OPERATOR: 'Operator',
  MECHANIC: 'Mechanic',
  FARMER: 'Farmer',
};
/** The five kinds of people who log in. Each one lands on their own screen. */
export type Role = keyof typeof ROLES;

export const SOURCES = {
  CALL: 'Call',
  MISSED_CALL: 'Missed call',
  VOICE_NOTE: 'Voice note',
  WALK_IN: 'Came to office',
  FARMER_PAGE: 'Farmer page',
};
export type Source = keyof typeof SOURCES;

export const CROPS = { WHEAT: 'Wheat', SOYBEAN: 'Soybean', OTHER: 'Other' };
export type Crop = keyof typeof CROPS;

export const AREA_UNITS = { BIGHA: 'bigha', ACRE: 'acre' };
export const RENTAL_UNITS = { HOUR: 'hour', ACRE: 'acre', DAY: 'day' };
export type RentalUnit = keyof typeof RENTAL_UNITS;

export const BOOKING_STATUS = {
  WAITING: 'To collect',
  SCHEDULED: 'Booked',
  DONE: 'Done',
  CANCELLED: 'Cancelled',
};
export type BookingStatus = keyof typeof BOOKING_STATUS;
/** A machine comes to the field at a time. A tool waits at the office, then goes home with the farmer. */
export const bookingStatus = (status: BookingStatus, unit: string) =>
  status === 'SCHEDULED' && unit === 'DAY' ? 'With the farmer' : BOOKING_STATUS[status];

export const JOB_STATUS = {
  PLANNED: 'Not started',
  STARTED: 'Working now',
  HELD: 'Not confirmed',
  DONE: 'Done',
};
export type JobStatus = keyof typeof JOB_STATUS;
/** What the farmer said when the operator showed the figures. */
export const ANSWERS = {
  AGREED: 'Signed',
  NOT_RIGHT: 'The farmer says it is not right',
  NOT_HERE: 'The farmer was not there',
};
export type Answer = keyof typeof ANSWERS;

export const MACHINE_TYPES = {
  TRACTOR: 'Tractors',
  SEED_DRILL: 'Seed drills',
  HARVESTER: 'Combine harvesters',
  STRAW_REAPER: 'Straw reapers',
};
export type MachineType = keyof typeof MACHINE_TYPES;
/** An operator drives these. A tractor pulls the others. */
export const DRIVEN: MachineType[] = ['TRACTOR', 'HARVESTER'];
/** One of a kind, for a form. */
export const MACHINE_KINDS: Record<MachineType, string> = {
  TRACTOR: 'Tractor',
  SEED_DRILL: 'Seed drill',
  HARVESTER: 'Harvester',
  STRAW_REAPER: 'Straw reaper',
};

export const PAY_METHODS = { CASH: 'Cash', UPI: 'UPI' };
export type PayMethod = keyof typeof PAY_METHODS;

export const PERIODS = { TODAY: 'Today', WEEK: 'This week', SEASON: 'This season' };
export type Period = keyof typeof PERIODS;

/** The steps of a subsidy claim, in order. */
export const CLAIM_STAGES = {
  APPLIED: 'Applied',
  INSPECTED: 'Machine checked',
  APPROVED: 'Approved',
  RECEIVED: 'Money received',
};
export type ClaimStage = keyof typeof CLAIM_STAGES;

export const CONDITIONS = { GOOD: 'Good', WORN: 'Worn', DAMAGED: 'Damaged' };
export type Condition = keyof typeof CONDITIONS;

/** What the operator taps when a machine stops. */
export const PROBLEMS = {
  ENGINE: 'Engine',
  BELT: 'Belt',
  TYRE: 'Tyre',
  HYDRAULICS: 'Hydraulics',
  OTHER: 'Something else',
};
export type Problem = keyof typeof PROBLEMS;

/** Hindi names of what we hire out, for messages and the farmer's page. */
export const MACHINES_HI: Record<string, string> = {
  ROTAVATOR: 'ट्रैक्टर + रोटावेटर',
  SEED_DRILL: 'सीड ड्रिल',
  HARVESTER: 'कंबाइन हार्वेस्टर',
  STRAW_REAPER: 'स्ट्रॉ रीपर',
  SPRAYER: 'बैटरी स्प्रेयर',
  WATER_PUMP: 'पानी का पंप',
};
