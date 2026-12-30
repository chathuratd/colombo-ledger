/** Shared by the browser and the server, so it must not import anything from either. */

/** Supabase writes how far a sign-in got in its token: "aal2" once a code was entered. */
function enteredCode(accessToken: string): boolean {
  try {
    const details = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(details)) as { aal?: unknown }).aal === 'aal2';
  } catch {
    return false;
  }
}

/** Whether this person uses two-step sign-in, but got this token with the password alone. */
export function needsCode(
  accessToken: string,
  factors: ReadonlyArray<{ status: string }> | undefined,
): boolean {
  return Boolean(factors?.some((factor) => factor.status === 'verified')) && !enteredCode(accessToken);
}
