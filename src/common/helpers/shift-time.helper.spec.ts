import { combineWorkDateAndTime, toWorkDate } from './shift-time.helper';

// Run under several process timezones in CI/local (e.g. TZ=UTC and
// TZ=Asia/Ho_Chi_Minh): every expectation below must hold in all of them.
describe('shift-time.helper', () => {
  describe('toWorkDate', () => {
    it('parses YYYY-MM-DD as UTC midnight of that calendar date', () => {
      expect(toWorkDate('2026-11-30').toISOString()).toBe(
        '2026-11-30T00:00:00.000Z',
      );
    });

    it('drops the time part of a floating-convention Date', () => {
      expect(
        toWorkDate(new Date('2026-11-30T21:30:00.000Z')).toISOString(),
      ).toBe('2026-11-30T00:00:00.000Z');
    });
  });

  describe('combineWorkDateAndTime', () => {
    const workDate = new Date('2026-11-30T00:00:00.000Z');

    it('keeps the template wall-clock time on the work date', () => {
      expect(
        combineWorkDateAndTime(
          workDate,
          new Date('1970-01-01T08:00:00.000Z'),
        ).toISOString(),
      ).toBe('2026-11-30T08:00:00.000Z');
    });

    it('handles half hours late in the day without rolling the date', () => {
      expect(
        combineWorkDateAndTime(
          workDate,
          new Date('1970-01-01T21:30:00.000Z'),
        ).toISOString(),
      ).toBe('2026-11-30T21:30:00.000Z');
    });
  });
});
