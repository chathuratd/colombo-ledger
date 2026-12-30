// Netlify runs this every morning by itself. It has no address, so nobody else can start it.
import { sendDailyReminders } from '../../server/reminders.ts';

export default () => sendDailyReminders(process.env.URL ?? '', 'morning');

// In UTC: 7:30 in the morning in Sri Lanka.
export const config = { schedule: '0 2 * * *' };
