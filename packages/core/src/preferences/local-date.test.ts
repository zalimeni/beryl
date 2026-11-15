import { describe, expect, it } from 'vitest';
import {
  canonicalTimeZone,
  isSupportedTimeZone,
  localDate,
  supportedTimeZones,
  FALLBACK_TIME_ZONE,
} from './local-date';
import { noteExpiry, weekEndsOnFor } from './note-expiry';

// The zones are neutral test inputs. None describes a household.

describe('localDate', () => {
  it.each([
    // Either side of UTC midnight. UTC is 23:30 on the 16th, or 03:30.
    ['2026-11-16T23:30:00Z', 'UTC', '2026-11-16'],
    ['2026-11-16T23:30:00Z', 'Pacific/Auckland', '2026-11-17'],
    ['2026-11-16T23:30:00Z', 'Pacific/Kiritimati', '2026-11-17'],
    ['2026-11-16T23:30:00Z', 'Asia/Kolkata', '2026-11-17'],
    ['2026-11-16T23:30:00Z', 'America/Los_Angeles', '2026-11-16'],
    ['2026-11-16T23:30:00Z', 'Etc/GMT+12', '2026-11-16'],
    ['2026-11-16T03:30:00Z', 'UTC', '2026-11-16'],
    ['2026-11-16T03:30:00Z', 'America/Los_Angeles', '2026-11-15'],
    ['2026-11-16T03:30:00Z', 'Etc/GMT+12', '2026-11-15'],
    ['2026-11-16T03:30:00Z', 'Pacific/Auckland', '2026-11-16'],
    // Exactly at local midnight, and one second before.
    ['2026-11-16T00:00:00Z', 'UTC', '2026-11-16'],
    ['2026-11-15T23:59:59Z', 'UTC', '2026-11-15'],
    ['2026-11-16T05:00:00Z', 'America/New_York', '2026-11-16'],
    ['2026-11-16T04:59:59Z', 'America/New_York', '2026-11-15'],
    // A zone that is not on the hour.
    ['2026-11-16T18:29:59Z', 'Asia/Kolkata', '2026-11-16'],
    ['2026-11-16T18:30:00Z', 'Asia/Kolkata', '2026-11-17'],
    // Year end and a leap day.
    ['2026-12-31T23:59:59Z', 'UTC', '2026-12-31'],
    ['2026-12-31T23:59:59Z', 'Pacific/Auckland', '2027-01-01'],
    ['2028-02-28T23:30:00Z', 'Pacific/Auckland', '2028-02-29'],
    ['2028-02-29T11:00:00Z', 'America/Los_Angeles', '2028-02-29'],
  ])('at %s in %s it is %s', (instant, zone, expected) => {
    expect(localDate(new Date(instant), zone)).toBe(expected);
  });

  describe('on daylight saving days', () => {
    // North America: clocks go forward on 2026-03-08 (at 07:00 UTC for the
    // east coast) and back on 2026-11-01 (at 06:00 UTC).
    it.each([
      ['2026-03-08T04:59:59Z', 'America/New_York', '2026-03-07'],
      ['2026-03-08T05:00:00Z', 'America/New_York', '2026-03-08'],
      ['2026-03-08T06:59:59Z', 'America/New_York', '2026-03-08'],
      ['2026-03-08T07:00:00Z', 'America/New_York', '2026-03-08'],
      ['2026-03-09T03:59:59Z', 'America/New_York', '2026-03-08'],
      ['2026-03-09T04:00:00Z', 'America/New_York', '2026-03-09'],
      ['2026-11-01T03:59:59Z', 'America/New_York', '2026-10-31'],
      ['2026-11-01T04:00:00Z', 'America/New_York', '2026-11-01'],
      ['2026-11-02T04:59:59Z', 'America/New_York', '2026-11-01'],
      ['2026-11-02T05:00:00Z', 'America/New_York', '2026-11-02'],
      // The same day in a zone that does not change its clocks.
      ['2026-03-09T04:00:00Z', 'Asia/Kolkata', '2026-03-09'],
      // Southern hemisphere: Auckland goes forward on 2026-09-27 and back on 2027-04-04.
      ['2026-09-26T11:59:59Z', 'Pacific/Auckland', '2026-09-26'],
      ['2026-09-26T12:00:00Z', 'Pacific/Auckland', '2026-09-27'],
      ['2026-09-27T10:59:59Z', 'Pacific/Auckland', '2026-09-27'],
      ['2026-09-27T11:00:00Z', 'Pacific/Auckland', '2026-09-28'],
      ['2027-04-03T10:59:59Z', 'Pacific/Auckland', '2027-04-03'],
      ['2027-04-03T11:00:00Z', 'Pacific/Auckland', '2027-04-04'],
      ['2027-04-04T11:59:59Z', 'Pacific/Auckland', '2027-04-04'],
      ['2027-04-04T12:00:00Z', 'Pacific/Auckland', '2027-04-05'],
    ])('at %s in %s it is %s', (instant, zone, expected) => {
      expect(localDate(new Date(instant), zone)).toBe(expected);
    });

    it('gives each day once as time runs through a spring change', () => {
      const days: string[] = [];
      for (let hour = 0; hour < 72; hour += 1) {
        const instant = new Date(Date.UTC(2026, 2, 7, 0) + hour * 3_600_000);
        const day = localDate(instant, 'America/New_York');
        if (days.at(-1) !== day) days.push(day);
      }
      expect(days).toEqual(['2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09']);
    });

    it('gives each day once as time runs through a fall change', () => {
      const days: string[] = [];
      for (let hour = 0; hour < 72; hour += 1) {
        const instant = new Date(Date.UTC(2026, 9, 31, 0) + hour * 3_600_000);
        const day = localDate(instant, 'America/New_York');
        if (days.at(-1) !== day) days.push(day);
      }
      expect(days).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
    });
  });

  describe('with no usable zone', () => {
    const instant = new Date('2026-11-16T23:30:00Z');

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['an empty string', ''],
      ['spaces', '   '],
      ['a made-up name', 'Mars/Olympus_Mons'],
      ['text that looks like SQL', `UTC'; drop table x; --`],
      ['a very long string', 'x'.repeat(10_000)],
    ])('falls back to UTC for %s, with no throw', (_name, zone) => {
      expect(() => localDate(instant, zone)).not.toThrow();
      expect(localDate(instant, zone)).toBe('2026-11-16');
    });

    it('falls back to the UTC date, not the machine date', () => {
      expect(localDate(new Date('2026-11-16T23:59:59Z'), 'nope')).toBe('2026-11-16');
      expect(localDate(new Date('2026-11-17T00:00:00Z'), 'nope')).toBe('2026-11-17');
    });
  });

  it.each([
    // Aliases that the database accepts but Intl.supportedValuesOf leaves out.
    ['2026-11-16T23:30:00Z', 'Asia/Kolkata', '2026-11-17'],
    ['2026-11-16T23:30:00Z', 'America/Argentina/Buenos_Aires', '2026-11-16'],
    ['2026-11-16T23:30:00Z', 'america/los_angeles', '2026-11-16'],
    ['2026-11-16T03:30:00Z', 'america/los_angeles', '2026-11-15'],
  ])('reads %s in the alias or odd case %s as %s', (instant, zone, expected) => {
    expect(localDate(new Date(instant), zone)).toBe(expected);
  });

  it('throws a RangeError for an invalid Date', () => {
    expect(() => localDate(new Date('nope'), 'UTC')).toThrow(RangeError);
  });

  it('feeds noteExpiry the household date, which can move the expiry', () => {
    // 2026-11-22 is a Sunday: the last day of a week that ends on Sunday.
    // At 23:30 UTC on Sunday, a zone ahead of UTC is already on Monday.
    const instant = new Date('2026-11-22T23:30:00Z');
    const weekEnd = weekEndsOnFor(null);
    expect(noteExpiry('this_week', localDate(instant, 'UTC'), weekEnd)).toBe('2026-11-22');
    expect(noteExpiry('this_week', localDate(instant, 'Pacific/Auckland'), weekEnd)).toBe(
      '2026-11-29',
    );
  });
});

describe('supportedTimeZones', () => {
  it('is sorted, has no repeats, and includes UTC', () => {
    const zones = supportedTimeZones();
    expect(zones).toEqual([...zones].sort());
    expect(new Set(zones).size).toBe(zones.length);
    expect(zones).toContain(FALLBACK_TIME_ZONE);
  });

  it.each(['Pacific/Auckland', 'America/Los_Angeles', 'America/New_York', 'Europe/London'])(
    'includes %s',
    (zone) => {
      expect(supportedTimeZones()).toContain(zone);
    },
  );
});

describe('isSupportedTimeZone', () => {
  it.each(['UTC', 'Pacific/Auckland', 'America/New_York'])('accepts %s', (zone) => {
    expect(isSupportedTimeZone(zone)).toBe(true);
  });

  it.each(['', ' UTC', 'utc', 'america/new_york', 'Mars/Olympus_Mons', null, undefined, 42, {}])(
    'rejects %j',
    (value) => {
      expect(isSupportedTimeZone(value)).toBe(false);
    },
  );
});

describe('canonicalTimeZone', () => {
  it.each([
    ['UTC', 'UTC'],
    ['utc', 'UTC'],
    ['Etc/UTC', 'UTC'],
    ['Pacific/Auckland', 'Pacific/Auckland'],
    ['pacific/auckland', 'Pacific/Auckland'],
    ['AMERICA/NEW_YORK', 'America/New_York'],
    ['  America/New_York  ', 'America/New_York'],
    // Aliases: the canonical name is what `Intl` lists.
    ['Asia/Kolkata', 'Asia/Calcutta'],
    ['asia/kolkata', 'Asia/Calcutta'],
    ['US/Pacific', 'America/Los_Angeles'],
    ['GB', 'Europe/London'],
  ])('turns %j into %j', (value, expected) => {
    expect(canonicalTimeZone(value)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'Mars/Olympus_Mons',
    '+05:00',
    '-0800',
    `UTC'; drop table x; --`,
    'x'.repeat(5000),
    null,
    undefined,
    42,
    {},
  ])('gives null for %j', (value) => {
    expect(canonicalTimeZone(value)).toBeNull();
  });

  it('gives a name that is its own canonical name', () => {
    for (const zone of supportedTimeZones()) {
      expect(canonicalTimeZone(zone)).toBe(zone);
    }
  });
});
