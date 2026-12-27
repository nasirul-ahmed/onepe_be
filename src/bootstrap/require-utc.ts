/**
 * The server runs on UTC, whatever the machine is set to. Many columns are `timestamp` without a time zone, and Node
 * reads and writes those in its own zone: on a machine set to India time every such value was 5½ hours off.
 *
 * Import this before anything else in an entry point, so no date is made before the zone is set.
 */
process.env.TZ = 'UTC';

if (new Date().getTimezoneOffset() !== 0 || new Date(2026, 0, 1).getTimezoneOffset() !== 0) {
  throw new Error('The server must run on UTC and the time zone could not be set. Start it with TZ=UTC.');
}
