import { formatDayDate, formatDayDateTime, relativeDayPhrase } from './date-format';

describe('date-format', () => {
  describe('formatDayDate', () => {
    it('uses the de-AT short weekday style', () => {
      expect(formatDayDate(new Date(2027, 3, 1))).toBe('Do, 01.04.2027');
    });
  });

  describe('formatDayDateTime', () => {
    it('matches the documented format "Mo, 15.04.2026 18:00"', () => {
      expect(formatDayDateTime(new Date(2026, 3, 15, 18, 0))).toBe('Mi, 15.04.2026 18:00');
    });
  });

  describe('relativeDayPhrase', () => {
    const today = new Date(2026, 11, 27, 9, 30);

    it('says "Heute" for the current day regardless of the time', () => {
      expect(relativeDayPhrase(new Date(2026, 11, 27), today)).toBe('Heute');
    });

    it('says "Morgen" for the next day', () => {
      expect(relativeDayPhrase(new Date(2026, 11, 28), today)).toBe('Morgen');
    });

    it('names any other day with weekday and date', () => {
      expect(relativeDayPhrase(new Date(2026, 11, 29), today)).toBe('Am Di, 29.12.2026');
    });
  });
});
