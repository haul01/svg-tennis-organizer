import { SeasonDto } from '../../core/models/season.model';
import { nextSeasonAfter, seasonForDate, seasonStatus, suggestNextSeason } from './season-utils';

function season(id: number, name: string, startDate: string, endDate: string): SeasonDto {
  return {
    id,
    name,
    startDate,
    endDate,
    openingTime: '09:00:00',
    closingTime: '21:00:00',
    slotDurationMinutes: 30
  };
}

const summer26 = season(1, 'Sommersaison 2026', '2026-04-01', '2026-10-31');
const summer27 = season(2, 'Sommersaison 2027', '2027-04-01', '2027-10-31');
const seasons = [summer26, summer27];

describe('season-utils', () => {
  describe('seasonForDate', () => {
    it('finds the season containing the day, inclusive of both ends', () => {
      expect(seasonForDate(seasons, new Date(2026, 3, 1))).toBe(summer26);
      expect(seasonForDate(seasons, new Date(2026, 9, 31, 23, 30))).toBe(summer26);
      expect(seasonForDate(seasons, new Date(2027, 5, 15))).toBe(summer27);
    });

    it('returns null between seasons', () => {
      expect(seasonForDate(seasons, new Date(2026, 11, 27))).toBeNull();
    });
  });

  describe('nextSeasonAfter', () => {
    it('returns the earliest season starting after the day', () => {
      expect(nextSeasonAfter(seasons, new Date(2026, 11, 27))).toBe(summer27);
      expect(nextSeasonAfter(seasons, new Date(2026, 0, 10))).toBe(summer26);
    });

    it('returns null when nothing is planned', () => {
      expect(nextSeasonAfter(seasons, new Date(2027, 5, 1))).toBeNull();
    });
  });

  describe('seasonStatus', () => {
    it('classifies past, active and upcoming seasons', () => {
      const today = new Date(2027, 5, 1);
      expect(seasonStatus(summer26, today)).toBe('past');
      expect(seasonStatus(summer27, today)).toBe('active');
      expect(seasonStatus(summer27, new Date(2027, 2, 31))).toBe('upcoming');
    });
  });

  describe('suggestNextSeason', () => {
    it('shifts the latest season by one year and bumps the year in its name', () => {
      const suggestion = suggestNextSeason([summer26], new Date(2026, 11, 27));

      expect(suggestion).toEqual({
        name: 'Sommersaison 2027',
        startDate: '2027-04-01',
        endDate: '2027-10-31',
        openingTime: '09:00:00',
        closingTime: '21:00:00',
        slotDurationMinutes: 30
      });
    });

    it('bumps both parts of a winter season name', () => {
      const winter = season(3, 'Winter 2026/27', '2026-11-01', '2027-03-31');

      expect(suggestNextSeason([winter], new Date()).name).toBe('Winter 2027/28');
    });

    it('bumps two four-digit years independently', () => {
      const winter = season(3, 'Winter 2026/2027', '2026-11-01', '2027-03-31');

      expect(suggestNextSeason([winter], new Date()).name).toBe('Winter 2027/2028');
    });

    it('proposes next summer when no season exists yet', () => {
      const late = suggestNextSeason([], new Date(2026, 11, 27));
      const early = suggestNextSeason([], new Date(2026, 1, 10));

      expect(late.startDate).toBe('2027-04-01');
      expect(late.name).toBe('Sommersaison 2027');
      expect(early.startDate).toBe('2026-04-01');
    });
  });
});
