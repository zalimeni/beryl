// ISO weekday numbers and their names. 1 is Monday, 7 is Sunday. These match
// the weekday numbers stored in household_settings.

export const WEEKDAYS = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 7, label: 'Sunday' },
] as const;

/** The name of an ISO weekday, or null when the number is not 1 to 7. */
export function weekdayName(value: number | null | undefined): string | null {
  return WEEKDAYS.find((day) => day.value === value)?.label ?? null;
}
