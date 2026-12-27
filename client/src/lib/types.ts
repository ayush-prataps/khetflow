// What the API returns, taken straight from the server's own functions so the two cannot disagree.
import type { getBill, listBills } from '../../../server/rules/bills.ts';
import type { createBookings, timesForField } from '../../../server/rules/bookings.ts';
import type { dieselWeek } from '../../../server/rules/diesel.ts';
import type {
  families,
  farmersByPhone,
  getFarmer,
  listFarmers,
} from '../../../server/rules/farmers.ts';
import type { heldJobs, jobRecord, myJobs } from '../../../server/rules/jobs.ts';
import type { CurrentUser } from '../../../server/rules/login.ts';
import type { listMessages } from '../../../server/rules/messages.ts';
import type { loans, operatorPay, subsidyClaims } from '../../../server/rules/money-out.ts';
import type { lookups, operators, todayView } from '../../../server/rules/overview.ts';
import type { calendarFrom, closeAndMove, dayInstead } from '../../../server/rules/calendar.ts';
import type { farmerPage } from '../../../server/rules/farmer-page.ts';
import type { publicPage } from '../../../server/rules/free.ts';
import type { getRequest, listRequests } from '../../../server/rules/requests.ts';
import type { listStaff } from '../../../server/rules/staff.ts';
import type { takeBack, toolsView } from '../../../server/rules/tools.ts';
import type { machinesView, partsView } from '../../../server/rules/upkeep.ts';

// Dates travel as text.
type Json<T> = T extends Date
  ? string
  : T extends (infer Item)[]
    ? Json<Item>[]
    : T extends object
      ? { [Key in keyof T]: Json<T[Key]> }
      : T;
type Result<F extends (...args: never[]) => Promise<unknown>> = Json<Awaited<ReturnType<F>>>;

export type User = CurrentUser;
export type StaffMember = Result<typeof listStaff>[number];
export type TodayView = Result<typeof todayView>;
export type Lookups = Result<typeof lookups>;
export type Operator = Result<typeof operators>[number];
export type RequestList = Result<typeof listRequests>;
export type RequestRow = Result<typeof getRequest>;
export type FarmerList = Result<typeof listFarmers>;
export type Farmer = Result<typeof farmersByPhone>[number];
export type FarmerDetail = Result<typeof getFarmer>;
export type FarmerField = Farmer['fields'][number];
export type Family = Result<typeof families>[number];
export type FreeDay = Result<typeof timesForField>[number];
/** One day in busy and free hours, when the farmer's own time is not free. */
export type DayInstead = Result<typeof dayInstead>;
export type BookingSaved = Result<typeof createBookings>[number];
export type MessageList = Result<typeof listMessages>;
export type Group = Lookups['groups'][number];
export type RentalType = Lookups['rentalTypes'][number];
export type District = Lookups['districts'][number];
export type AgreedRate = Group['rates'][number];
export type CalendarDay = Result<typeof calendarFrom>;
export type CalendarBlock = CalendarDay['machines'][number]['blocks'][number];
/** What one press on rain, away or breakdown did to other people's jobs. */
export type Moved = Result<typeof closeAndMove>;
export type MyJob = Result<typeof myJobs>[number];
export type HeldJob = Result<typeof heldJobs>[number];
export type JobRecord = Result<typeof jobRecord>;
export type BillList = Result<typeof listBills>;
export type Bill = Result<typeof getBill>;
export type PayRow = Result<typeof operatorPay>[number];
export type Loan = Result<typeof loans>[number];
export type Claim = Result<typeof subsidyClaims>[number];
export type DieselMachine = Result<typeof dieselWeek>[number];
export type PublicPage = Result<typeof publicPage>;
export type FarmerPageData = Result<typeof farmerPage>;
export type Tools = Result<typeof toolsView>;
export type ToolType = Tools['types'][number];
export type ToolWaiting = Tools['waiting'][number];
export type ToolOut = Tools['out'][number];
export type ToolBack = Result<typeof takeBack>;
export type Machine = Result<typeof machinesView>[number];
export type Breakdown = NonNullable<Machine['breakdown']>;
export type Part = Result<typeof partsView>[number];
