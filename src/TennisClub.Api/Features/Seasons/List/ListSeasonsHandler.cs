using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Features.Seasons.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Seasons.List;

public sealed class ListSeasonsHandler(AppDbContext db)
{
    public async Task<List<SeasonDto>> HandleAsync(CancellationToken ct)
    {
        var seasons = await db.Seasons
            .AsNoTracking()
            .OrderBy(s => s.StartDate)
            .ToListAsync(ct);

        return seasons.Select(SeasonDto.From).ToList();
    }
}
