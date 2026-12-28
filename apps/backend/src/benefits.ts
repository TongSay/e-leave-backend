// Fiscal years use the organization calendar (January–December, UTC+7).
// Monthly grants post at the start of each month. Carry is consumed first.
export function grant(days: number, monthly: boolean, month: number) {
  return monthly ? Math.floor(((days * month) / 12) * 10000) / 10000 : days;
}
export function rollover(
  previous: number,
  limit: number,
  expiryMonth: number,
  month: number,
  consumed: number,
) {
  const amount = Math.min(Math.max(0, previous), limit);
  return month > expiryMonth ? Math.min(amount, Math.max(consumed, 0)) : amount;
}
