using TennisClub.Api.Domain.Entities;

namespace TennisClub.Api.Features.Seasons.Shared;

public sealed record SeasonDto(
    int Id,
    string Name,
    DateOnly StartDate,
    DateOnly EndDate,
    TimeOnly OpeningTime,
    TimeOnly ClosingTime,
    int SlotDurationMinutes)
{
    public static SeasonDto From(Season s) => new(
        s.Id, s.Name, s.StartDate, s.EndDate,
        s.OpeningTime, s.ClosingTime, s.SlotDurationMinutes);
}
