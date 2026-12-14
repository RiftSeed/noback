import { isDateText } from './deviations.mjs';
import { fail } from './errors.mjs';

// NB-22, NB-24: the current date, settable for tests with NOBACK_TODAY, and where it came from.
export function todayOf(env, now = new Date()) {
  const forced = env.NOBACK_TODAY;
  if (forced === undefined || forced === '') return { date: now.toISOString().slice(0, 10), source: 'clock' };
  if (!isDateText(forced)) fail(`NOBACK_TODAY must be YYYY-MM-DD, got "${forced}"`);
  return { date: forced, source: 'NOBACK_TODAY' };
}
