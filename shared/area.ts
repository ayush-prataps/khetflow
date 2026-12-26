export type AreaUnit = 'BIGHA' | 'ACRE';

/**
 * The one place a field size becomes acres. A bigha differs by district, so its size is passed in.
 * Works in whole hundredths and ten-thousandths to avoid decimal drift.
 */
export function toAcres(size: number, unit: AreaUnit, acresPerBigha: number): number {
  const hundredths = Math.round(size * 100);
  if (unit === 'ACRE') return hundredths / 100;
  return Math.round((hundredths * Math.round(acresPerBigha * 10_000)) / 10_000) / 100;
}
