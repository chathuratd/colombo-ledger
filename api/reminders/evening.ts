// Vercel opens this every evening, at the hour set under "crons" in vercel.json.
import { handleDailyRequest } from '../../server/reminders.ts';

export const GET = (request: Request) => handleDailyRequest(request, 'evening');
