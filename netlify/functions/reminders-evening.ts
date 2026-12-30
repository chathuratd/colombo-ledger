// Netlify runs this every evening by itself. It has no address, so nobody else can start it.
import { sendDailyReminders } from '../../server/reminders.ts';

export default () => sendDailyReminders(process.env.URL ?? '', 'evening');

// In UTC: 7:30 in the evening in Sri Lanka.
export const config = { schedule: '0 14 * * *' };
