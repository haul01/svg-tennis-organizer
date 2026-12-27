using TennisClub.Api.Common.Results;
using TennisClub.Api.Features.CourtBlocks.Shared;
using TennisClub.Api.Features.Courts.List;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Courts.Update;

public sealed class UpdateCourtHandler(
    AppDbContext db,
    BlockConflictChecker conflicts,
    BlockCancellationNotifier notifier,
    TimeProvider time)
{
    public async Task<Result<CourtDto>> HandleAsync(
        int id, UpdateCourtRequest req, CancellationToken ct)
    {
        var court = await db.Courts.FindAsync([id], ct);
        if (court is null) return Result.NotFound("Platz nicht gefunden.");

        // Nobody can play on a deactivated court. Same procedure as for a
        // court block: ask first, then cancel and tell the members.
        var now = time.GetUtcNow();
        var upcoming = court.IsActive && !req.IsActive
            ? await conflicts.FindUpcomingAsync(id, now, ct)
            : [];
        if (upcoming.Count > 0 && !req.ForceCancelConflicts)
        {
            return Result.Conflict(upcoming.Count == 1
                ? "Auf diesem Platz ist noch eine Buchung eingetragen."
                : $"Auf diesem Platz sind noch {upcoming.Count} Buchungen eingetragen.");
        }
        BlockConflictChecker.CancelAll(upcoming, now);

        court.Name = req.Name.Trim();
        court.DisplayOrder = req.DisplayOrder;
        court.IsActive = req.IsActive;
        court.IsGuestBookable = req.IsGuestBookable;

        await db.SaveChangesAsync(ct);
        await notifier.NotifyCancelledAsync(upcoming, "Der Platz ist derzeit nicht buchbar.", ct);

        return Result.Success(new CourtDto(
            court.Id, court.Name, court.DisplayOrder, court.IsActive, court.IsGuestBookable));
    }
}
