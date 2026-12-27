import type { ErrorRequestHandler } from 'express';
import pg from 'pg';
import { z } from 'zod';

/** An error we expect, with a message a person can act on. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: { code?: string; fields?: Record<string, string>; instead?: object } = {},
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, `We could not find that ${what}.`);
export const invalid = (fields: Record<string, string>) =>
  new AppError(400, 'Please check the highlighted boxes.', { fields });

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  throw invalid(
    Object.fromEntries(
      result.error.issues.map((issue) => [issue.path.join('.') || 'form', issue.message]),
    ),
  );
}

// What each database rule means in plain words.
const DATABASE_RULES: Record<string, string> = {
  one_open_booking_per_field: 'This field is already booked for the same machine.',
  machine_promised_once: 'That machine is already promised to someone else at that time.',
  operator_promised_once: 'That operator is already busy or away at that time.',
  enough_drive_time:
    'There is not enough time to drive there from the job before or to the next one.',
  one_open_tool_booking: 'This farmer is already in line for the same tool.',
  tool_with_one_farmer: 'This tool is already with a farmer.',
  tool_charged_once: 'This tool is already on the bill.',
  one_open_breakdown: "This machine is already on the mechanic's list.",
  enough_stock: 'There are not enough of these in the store. Enter what was bought first.',
  spare_parts_name_key: 'A part with this name is already saved.',
  one_promise_per_booking: 'This booking already has a time.',
  job_charged_once: 'This job is already on the bill.',
  upi_saved_once: 'This UPI number was already saved for another payment.',
  undone_once: 'This payment was already undone.',
  one_loan_per_machine: 'This machine already has a loan here.',
  one_claim_per_machine: 'This machine already has a subsidy claim here.',
  field_belongs_to_farmer: 'That field belongs to a different farmer.',
  users_phone_key:
    'This number already belongs to someone on the staff. Look under removed staff too.',
  farmer_groups_name_key: 'Another group already has this name.',
  farmers_phone_name_key: 'This farmer is already saved with the same phone number.',
  fields_farmer_id_name_key: 'This farmer already has a field with that name.',
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof AppError) {
    res.status(error.status).json({ message: error.message, ...error.extra });
    return;
  }
  if (error instanceof pg.DatabaseError) {
    const rule = DATABASE_RULES[error.constraint ?? ''];
    if (rule) {
      res.status(409).json({ message: rule });
      return;
    }
    if (error.code === '23503') {
      res
        .status(400)
        .json({ message: 'Something you chose no longer exists. Please choose again.' });
      return;
    }
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ message: 'That file is too large. The limit is 5 MB.' });
    return;
  }
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ message: 'We could not read what was sent. Please try again.' });
    return;
  }
  console.error(error);
  res
    .status(500)
    .json({ message: 'Something went wrong on our side. Nothing was saved. Please try again.' });
};
