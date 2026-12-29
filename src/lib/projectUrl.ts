/**
 * The origin of a Supabase project URL. Also accepts one pasted with a path such as /rest/v1/.
 * Shared by the browser and server.ts, so it must not import anything from either.
 */
export function projectOrigin(value: string | undefined): string {
  try {
    const url = new URL((value ?? '').trim());
    return /^https?:$/.test(url.protocol) ? url.origin : '';
  } catch {
    return '';
  }
}
