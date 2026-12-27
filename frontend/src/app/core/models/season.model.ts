export interface SeasonDto {
  id: number;
  name: string;
  startDate: string;        // "YYYY-MM-DD" from System.Text.Json DateOnly
  endDate: string;
  openingTime: string;      // "HH:mm:ss" from TimeOnly
  closingTime: string;
  slotDurationMinutes: number;
}

/** Body for creating and updating a season (same fields on both). */
export interface SeasonRequest {
  name: string;
  startDate: string;        // "YYYY-MM-DD"
  endDate: string;
  openingTime: string;      // "HH:mm:ss"
  closingTime: string;
  slotDurationMinutes: number;
}

export type UpdateSeasonRequest = SeasonRequest;
