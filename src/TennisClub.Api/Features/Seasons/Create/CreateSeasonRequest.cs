using TennisClub.Api.Features.Seasons.Shared;

namespace TennisClub.Api.Features.Seasons.Create;

public sealed record CreateSeasonRequest(
    string Name,
    DateOnly StartDate,
    DateOnly EndDate,
    TimeOnly OpeningTime,
    TimeOnly ClosingTime,
    int SlotDurationMinutes) : ISeasonFields;
