// What the API returns, taken straight from the server's own functions so the two cannot disagree.
import type { getBill, listBills } from '../../../server/rules/bills.ts';
import type { createBookings, listBookings } from '../../../server/rules/bookings.ts';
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
import type { fleet, lookups, todayView } from '../../../server/rules/overview.ts';
import type { planDay, previewPlan } from '../../../server/rules/plan.ts';
import type { publicQueue } from '../../../server/rules/queue.ts';
import type { getRequest, listRequests } from '../../../server/rules/requests.ts';
import type { listStaff } from '../../../server/rules/staff.ts';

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
export type Fleet = Result<typeof fleet>;
export type RequestList = Result<typeof listRequests>;
export type RequestRow = Result<typeof getRequest>;
export type FarmerList = Result<typeof listFarmers>;
export type Farmer = Result<typeof farmersByPhone>[number];
export type FarmerDetail = Result<typeof getFarmer>;
export type FarmerField = Farmer['fields'][number];
export type Family = Result<typeof families>[number];
export type BookingList = Result<typeof listBookings>;
export type BookingRow = BookingList['rows'][number];
export type BookingSaved = Result<typeof createBookings>[number];
export type MessageList = Result<typeof listMessages>;
export type Group = Lookups['groups'][number];
export type RentalType = Lookups['rentalTypes'][number];
export type District = Lookups['districts'][number];
export type AgreedRate = Group['rates'][number];
export type PlanDay = Result<typeof planDay>;
export type PlanRow = PlanDay['machines'][number] | PlanDay['operators'][number];
export type PlanBlock = PlanRow['blocks'][number];
export type PlanPreview = Result<typeof previewPlan>;
export type PlanMove = PlanPreview['moves'][number];
export type MyJob = Result<typeof myJobs>[number];
export type HeldJob = Result<typeof heldJobs>[number];
export type JobRecord = Result<typeof jobRecord>;
export type BillList = Result<typeof listBills>;
export type Bill = Result<typeof getBill>;
export type DieselMachine = Result<typeof dieselWeek>[number];
export type PublicQueue = Result<typeof publicQueue>;
