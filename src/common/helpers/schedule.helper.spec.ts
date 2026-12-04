import { BadRequestException } from '@nestjs/common';
import {
  isEffectivelyClosed,
  isRegistrationClosed,
  parseWeekStart,
  registrationDeadline,
  shopNow,
  weekDates,
  weekEnd,
  weekStartOf,
} from './schedule.helper';

describe('schedule.helper', () => {
  describe('parseWeekStart', () => {
    it('accepts a Monday', () => {
      expect(parseWeekStart('2026-12-07').toISOString()).toBe(
        '2026-12-07T00:00:00.000Z',
      );
    });

    it.each(['2026-12-08', '2026-02-30', '2026-13-01', '07/12/2026', '', 7])(
      'rejects %p',
      (value) => {
        expect(() => parseWeekStart(value)).toThrow(BadRequestException);
      },
    );
  });

  it('lists Monday..Sunday', () => {
    const dates = weekDates(parseWeekStart('2026-12-28'));
    expect(dates.map((d) => d.toISOString().slice(0, 10))).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(weekEnd(dates[0]).toISOString().slice(0, 10)).toBe('2027-01-03');
  });

  it('shifts the real instant to shop wall-clock time', () => {
    // 2026-12-05 15:00Z = Sat 22:00 in Asia/Ho_Chi_Minh
    expect(shopNow(new Date('2026-12-05T15:00:00Z')).toISOString()).toBe(
      '2026-12-05T22:00:00.000Z',
    );
  });

  describe('registration deadline', () => {
    const monday = parseWeekStart('2026-12-07');

    it('defaults to 24h before weekStart (Sunday 00:00)', () => {
      expect(registrationDeadline(monday, null).toISOString()).toBe(
        '2026-12-06T00:00:00.000Z',
      );
    });

    it('uses availabilityCloseHoursBefore when set', () => {
      expect(registrationDeadline(monday, 36).toISOString()).toBe(
        '2026-12-05T12:00:00.000Z',
      );
    });

    it('is open on Sat 22:00 shop time and closed on Sun 08:00', () => {
      expect(
        isRegistrationClosed(monday, null, new Date('2026-12-05T15:00:00Z')),
      ).toBe(false);
      expect(
        isRegistrationClosed(monday, null, new Date('2026-12-06T01:00:00Z')),
      ).toBe(true);
    });

    it('closes exactly at the deadline', () => {
      // Sun 00:00 shop time = Sat 17:00Z
      expect(
        isRegistrationClosed(monday, null, new Date('2026-12-05T17:00:00Z')),
      ).toBe(true);
      expect(
        isRegistrationClosed(monday, null, new Date('2026-12-05T16:59:59Z')),
      ).toBe(false);
    });
  });

  describe('weekStartOf', () => {
    const monday = new Date('2026-12-07T00:00:00.000Z');
    it('returns a Monday itself', () => {
      expect(weekStartOf(monday)).toEqual(monday);
    });
    it('maps Wednesday and Sunday back to that Monday', () => {
      expect(weekStartOf(new Date('2026-12-09T00:00:00.000Z'))).toEqual(monday);
      expect(weekStartOf(new Date('2026-12-13T00:00:00.000Z'))).toEqual(monday);
    });
    it('ignores the time part and process TZ', () => {
      expect(weekStartOf(new Date('2026-12-13T23:30:00.000Z'))).toEqual(monday);
      expect(weekStartOf(new Date('2026-12-14T00:00:00.000Z'))).toEqual(
        new Date('2026-12-14T00:00:00.000Z'),
      );
    });
  });

  it('treats a khung as closed when it or its day is closed', () => {
    const khung = (own: boolean, day: boolean) => ({
      isClosed: own,
      masterShift: { isClosed: day },
    });
    expect(isEffectivelyClosed(khung(false, false))).toBe(false);
    expect(isEffectivelyClosed(khung(true, false))).toBe(true);
    expect(isEffectivelyClosed(khung(false, true))).toBe(true);
  });
});
