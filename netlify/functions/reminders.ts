// Netlify serves this at the path below.
import { handleRemindersRequest } from '../../server/reminders.ts';

export default handleRemindersRequest;

export const config = { path: '/api/reminders' };
