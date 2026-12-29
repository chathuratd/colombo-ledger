// Vercel serves this file at /api/voice/parse.
import { handleVoiceRequest } from '../../server/voice.ts';

export const POST = handleVoiceRequest;
