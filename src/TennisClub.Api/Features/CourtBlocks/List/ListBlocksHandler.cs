using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Common.Time;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.CourtBlocks.List;

public sealed class ListBlocksHandler(AppDbContext db, TimeProvider time)
{
    public async Task<List<CourtBlockListItemDto>> HandleAsync(
        DateTimeOffset? from, DateTimeOffset? to, int? courtId, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        // Default window: from today, unlimited forward. Keeps the admin
        // list focused on upcoming sperren unless a range is requested.
        var fromDate = from ?? new DateTimeOffset(now.Date, TimeSpan.Zero);

        var query = db.CourtBlocks
            .AsNoTracking()
            .Where(b => b.EndsAt >= fromDate);

        if (to is not null) query = query.Where(b => b.StartsAt <= to);
        if (courtId is not null) query = query.Where(b => b.CourtId == courtId);

        var rows = await query
            .Select(b => new
            {
                CourtOrder = b.Court.DisplayOrder,
                Item = new CourtBlockListItemDto(
                    b.Id, b.CourtId, b.Court.Name,
                    b.StartsAt, b.EndsAt, b.Reason, b.SeriesId,
                    b.SeriesId == null
                        ? 1
                        : db.CourtBlocks.Where(o => o.SeriesId == b.SeriesId)
                            .Select(o => o.StartsAt).Distinct().Count())
            })
            .ToListAsync(ct);

        // Day by day, and within a day court by court. Sorted here because
        // the day is the one in Vienna, not the one in UTC.
        return rows
            .OrderBy(r => ClubTimeZone.LocalDate(r.Item.StartsAt))
            .ThenBy(r => r.CourtOrder)
            .ThenBy(r => r.Item.CourtName)
            .ThenBy(r => r.Item.StartsAt)
            .Select(r => r.Item)
            .ToList();
    }
}

/// <summary>
/// SeriesDates counts the dates of the whole series, past ones included. A
/// one-off block on all courts shares a SeriesId as well, but has one date;
/// only this tells the two apart once most of a weekly series is over.
/// </summary>
public sealed record CourtBlockListItemDto(
    Guid Id,
    int CourtId,
    string CourtName,
    DateTimeOffset StartsAt,
    DateTimeOffset EndsAt,
    string Reason,
    Guid? SeriesId,
    int SeriesDates);
