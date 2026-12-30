/** A setting from the environment. Read on each request, and blank when it isn't there. */
export const setting = (name: string) => (process.env[name] ?? '').trim();

export const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
