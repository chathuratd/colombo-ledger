// Vercel serves this file at /api/reminders.
import { handleRemindersRequest } from '../../server/reminders.ts';

export const GET = handleRemindersRequest;
export const POST = handleRemindersRequest;
