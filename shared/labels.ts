// Plain words for every code stored in the database.
export const ROLES = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  OPERATOR: 'Operator',
  MECHANIC: 'Mechanic',
};
export type Role = keyof typeof ROLES;

export const SOURCES = {
  CALL: 'Call',
  MISSED_CALL: 'Missed call',
  VOICE_NOTE: 'Voice note',
  WALK_IN: 'Came to office',
};
export type Source = keyof typeof SOURCES;

export const CROPS = { WHEAT: 'Wheat', SOYBEAN: 'Soybean', OTHER: 'Other' };
export type Crop = keyof typeof CROPS;

export const AREA_UNITS = { BIGHA: 'bigha', ACRE: 'acre' };
export const RENTAL_UNITS = { HOUR: 'hour', ACRE: 'acre', DAY: 'day' };
export type RentalUnit = keyof typeof RENTAL_UNITS;

export const BOOKING_STATUS = {
  WAITING: 'Needs a time',
  SCHEDULED: 'Has a time',
  CANCELLED: 'Cancelled',
};
export type BookingStatus = keyof typeof BOOKING_STATUS;
/** Bookings split by what they need next. The first list is the one with work to do. */
export const BOOKING_LISTS = {
  NEEDS_TIME: 'Needs a time',
  LATER: 'For later',
  HAS_TIME: 'Has a time',
};
export type BookingListName = keyof typeof BOOKING_LISTS;
/** Tools are collected from the office for whole days, so they never need a time. */
export const bookingStatus = (status: BookingStatus, unit: string) =>
  status === 'WAITING' && unit === 'DAY' ? 'Booked' : BOOKING_STATUS[status];

export const MACHINE_TYPES = {
  TRACTOR: 'Tractors',
  SEED_DRILL: 'Seed drills',
  HARVESTER: 'Combine harvesters',
  STRAW_REAPER: 'Straw reapers',
};
export type MachineType = keyof typeof MACHINE_TYPES;
/** An operator drives these. A tractor pulls the others. */
export const DRIVEN: MachineType[] = ['TRACTOR', 'HARVESTER'];
