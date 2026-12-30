// Vercel opens this once a day, at the hour set under "crons" in vercel.json.
import { handleDailyRequest } from '../../server/reminders.ts';

export const GET = handleDailyRequest;
