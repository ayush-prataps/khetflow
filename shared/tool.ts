// Tool sums, used on the return screen and by the server, so the farmer hears what the bill says.
import { daysBetween } from './days.ts';

export const DEPOSIT_PAISE = 100_000;

export interface ToolReturn {
  ratePaise: number;
  depositPaise: number;
  /** Days as 'YYYY-MM-DD'. */
  out: string;
  due: string;
  back: string;
  damagePaise: number;
}

/** Days as agreed, late days on their own line, and damage out of the deposit first. */
export function toolCharge(tool: ToolReturn) {
  const lateDays = Math.max(0, daysBetween(tool.due, tool.back));
  // Brought back early, only the days it was kept are charged. Never less than one day.
  const days = Math.max(1, daysBetween(tool.out, lateDays ? tool.due : tool.back));
  const fromDeposit = Math.min(tool.damagePaise, tool.depositPaise);
  const extraDamagePaise = tool.damagePaise - fromDeposit;
  return {
    days,
    lateDays,
    rentPaise: days * tool.ratePaise,
    latePaise: lateDays * tool.ratePaise,
    extraDamagePaise,
    refundPaise: tool.depositPaise - fromDeposit,
    onBillPaise: (days + lateDays) * tool.ratePaise + extraDamagePaise,
  };
}
