import { isDateText } from './deviations.mjs';
import { fail } from './errors.mjs';

// NB-22: the current date, settable for tests with NOBACK_TODAY.
export function todayOf(env, now = new Date()) {
  const forced = env.NOBACK_TODAY;
  if (forced === undefined || forced === '') return now.toISOString().slice(0, 10);
  if (!isDateText(forced)) fail(`NOBACK_TODAY must be YYYY-MM-DD, got "${forced}"`);
  return forced;
}
