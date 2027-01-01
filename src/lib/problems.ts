export interface Problem {
  title: string;
  message: string;
}

/** A part of the app that loads when it's first needed didn't arrive. Each browser says it differently. */
const isMissingPart = (error: unknown) =>
  error instanceof Error &&
  /dynamically imported module|importing a module script failed|unable to preload/i.test(error.message);

/** What to tell someone when a page can't be shown. */
export function describeProblem(error: unknown, isOnline: boolean): Problem {
  if (isMissingPart(error)) {
    return isOnline
      ? { title: 'There’s a newer version', message: 'Reload to get it. Your saved entries are safe.' }
      : { title: 'You’re offline', message: 'This page needs the internet the first time you open it. Connect, then reload.' };
  }
  return {
    title: 'Something went wrong',
    message: 'This page couldn’t be shown. Your saved entries are safe. Reload the app to carry on.',
  };
}
