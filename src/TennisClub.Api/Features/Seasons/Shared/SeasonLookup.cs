using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Common.Time;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Seasons.Shared;

/// <summary>
/// Single source of truth for "which season applies to a given day".
/// Create/Update reject overlapping seasons, so at most one season matches
/// a date; the ordering only keeps lookups deterministic should older data
/// overlap.
/// </summary>
public static class SeasonLookup
{
    /// <summary>Today on the club's wall clock (Vienna), not the UTC date.</summary>
    public static DateOnly Today(TimeProvider time) =>
        ClubTimeZone.LocalDate(time.GetUtcNow());

    public static Task<Season?> ForDateAsync(
        AppDbContext db, DateOnly date, CancellationToken ct) =>
        db.Seasons
            .AsNoTracking()
            .Where(s => s.StartDate <= date && s.EndDate >= date)
            .OrderBy(s => s.StartDate)
            .FirstOrDefaultAsync(ct);

    /// <summary>
    /// First season sharing at least one day with [start, end] (both
    /// inclusive), ignoring <paramref name="excludeId"/> so an update does
    /// not collide with itself.
    /// </summary>
    public static Task<Season?> FindOverlapAsync(
        AppDbContext db, DateOnly start, DateOnly end, int? excludeId, CancellationToken ct) =>
        db.Seasons
            .AsNoTracking()
            .Where(s => (excludeId == null || s.Id != excludeId.Value)
                && s.StartDate <= end
                && s.EndDate >= start)
            .OrderBy(s => s.StartDate)
            .FirstOrDefaultAsync(ct);

    public static ValidationFailure OverlapFailure(Season other) => new(
        "SEASON_OVERLAP",
        $"Überschneidet sich mit „{other.Name}“ ({other.StartDate:dd.MM.yyyy}–{other.EndDate:dd.MM.yyyy}).");
}
