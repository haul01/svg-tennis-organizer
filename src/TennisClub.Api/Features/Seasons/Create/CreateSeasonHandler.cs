using TennisClub.Api.Common.Results;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Seasons.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Seasons.Create;

public sealed class CreateSeasonHandler(AppDbContext db)
{
    public async Task<Result<SeasonDto>> HandleAsync(
        CreateSeasonRequest req, CancellationToken ct)
    {
        // Seasons must not overlap: every day maps to at most one season,
        // which is what the booking rules and the week grid rely on.
        var overlap = await SeasonLookup.FindOverlapAsync(
            db, req.StartDate, req.EndDate, excludeId: null, ct);
        if (overlap is not null)
            return Result.Invalid([SeasonLookup.OverlapFailure(overlap)]);

        var season = new Season
        {
            Name = req.Name.Trim(),
            StartDate = req.StartDate,
            EndDate = req.EndDate,
            OpeningTime = req.OpeningTime,
            ClosingTime = req.ClosingTime,
            SlotDurationMinutes = req.SlotDurationMinutes
        };
        db.Seasons.Add(season);
        await db.SaveChangesAsync(ct);

        return Result.Success(SeasonDto.From(season));
    }
}
