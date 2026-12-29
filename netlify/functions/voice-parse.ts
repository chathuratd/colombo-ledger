// Netlify serves this at the path below.
import { handleVoiceRequest } from '../../server/voice.ts';

export default handleVoiceRequest;

export const config = { path: '/api/voice/parse' };
