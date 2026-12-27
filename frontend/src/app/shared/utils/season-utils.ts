import { addYears } from 'date-fns';

import { SeasonDto, SeasonRequest } from '../../core/models/season.model';
import { fromIsoDate, toIsoDate } from './date-format';

// Seasons are date-only ("YYYY-MM-DD"), so plain string comparison orders
// them correctly and avoids any time-zone arithmetic.

export type SeasonStatus = 'active' | 'upcoming' | 'past';

/** The season that contains the given calendar day, if any. */
export function seasonForDate(seasons: readonly SeasonDto[], date: Date): SeasonDto | null {
  const day = toIsoDate(date);
  return seasons.find(s => s.startDate <= day && day <= s.endDate) ?? null;
}

/** The earliest season starting after the given day, if any. */
export function nextSeasonAfter(seasons: readonly SeasonDto[], date: Date): SeasonDto | null {
  const day = toIsoDate(date);
  return [...seasons]
    .filter(s => s.startDate > day)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ?? null;
}

export function seasonStatus(season: SeasonDto, today: Date): SeasonStatus {
  const day = toIsoDate(today);
  if (day < season.startDate) return 'upcoming';
  if (day > season.endDate) return 'past';
  return 'active';
}

/**
 * Pre-fill for "Neue Saison": the latest season moved one year ahead, with
 * years in its name bumped ("Sommersaison 2026" -> "Sommersaison 2027",
 * "Winter 2026/27" -> "Winter 2027/28"). Without any season, a summer season
 * April-October of the coming season year.
 */
export function suggestNextSeason(seasons: readonly SeasonDto[], today: Date): SeasonRequest {
  const latest = [...seasons].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  if (!latest) {
    // After October the next summer season is next year's.
    const year = today.getMonth() >= 10 ? today.getFullYear() + 1 : today.getFullYear();
    return {
      name: `Sommersaison ${year}`,
      startDate: `${year}-04-01`,
      endDate: `${year}-10-31`,
      openingTime: '08:00:00',
      closingTime: '22:00:00',
      slotDurationMinutes: 60
    };
  }

  return {
    name: bumpYears(latest.name),
    startDate: toIsoDate(addYears(fromIsoDate(latest.startDate), 1)),
    endDate: toIsoDate(addYears(fromIsoDate(latest.endDate), 1)),
    openingTime: latest.openingTime,
    closingTime: latest.closingTime,
    slotDurationMinutes: latest.slotDurationMinutes
  };
}

function bumpYears(name: string): string {
  // The lookahead keeps "2026/2027" from matching as "2026/20" + "27"; both
  // four-digit years are then bumped on their own.
  return name.replace(/(\d{4})(?:\/(\d{2})(?!\d))?/g, (_match, year: string, short?: string) => {
    const next = Number(year) + 1;
    return short === undefined
      ? String(next)
      : `${next}/${String((Number(short) + 1) % 100).padStart(2, '0')}`;
  });
}
