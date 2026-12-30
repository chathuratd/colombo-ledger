// npm run reminder-keys: makes the two secrets that reminders need. Run it once, and add what it
// prints to your host's environment variables. Making new ones later turns reminders off everywhere.
import { createECDH, randomBytes } from 'node:crypto';

const curve = createECDH('prime256v1');
curve.generateKeys();
const privateKey = Buffer.concat([Buffer.alloc(32), curve.getPrivateKey()]).subarray(-32);

console.log(`REMINDER_PRIVATE_KEY=${privateKey.toString('base64url')}`);
console.log(`CRON_SECRET=${randomBytes(32).toString('base64url')}`);
