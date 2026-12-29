export const DAY_MS = 24 * 60 * 60 * 1000;

/** SQL: when the Indian financial year (1 April to 31 March) of a `timestamptz` expression began. */
export const financialYearStart = (moment = 'now()') =>
  `((date_trunc('year', (${moment}) AT TIME ZONE 'Asia/Kolkata' - interval '3 months') + interval '3 months')
     AT TIME ZONE 'Asia/Kolkata')`;
