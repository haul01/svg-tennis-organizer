using TennisClub.Api.Features.Seasons.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Seasons.Current;

public sealed class GetCurrentSeasonHandler(AppDbContext db, TimeProvider time)
{
    public async Task<SeasonDto?> HandleAsync(CancellationToken ct)
    {
        var season = await SeasonLookup.ForDateAsync(db, SeasonLookup.Today(time), ct);
        return season is null ? null : SeasonDto.From(season);
    }
}
