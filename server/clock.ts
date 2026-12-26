import { config } from './config.ts';

/** The only place the server asks for the current time. Matches app_now() in the database. */
export const now = () => (config.appNow ? new Date(config.appNow) : new Date());

/** Today in India as 'YYYY-MM-DD'. */
export const today = () => now().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
