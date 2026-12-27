using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Auth.Shared;

public static class MemberSessions
{
    /// <summary>
    /// Ends every session of the member. Access tokens already handed out
    /// stay valid until they expire (JwtSettings.AccessTokenMinutes), but no
    /// device can renew them any more.
    /// </summary>
    public static Task RevokeAllAsync(
        AppDbContext db, Guid memberId, DateTimeOffset now, CancellationToken ct) =>
        db.RefreshTokens
            .Where(t => t.MemberId == memberId && t.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, now), ct);

    /// <summary>
    /// Too many wrong passwords are the usual reason to request a new one, so
    /// a member who just set it through the mailed link must get in at once.
    /// </summary>
    public static Task LiftLockoutAsync(
        AppDbContext db, Guid memberId, CancellationToken ct) =>
        db.Users
            .Where(u => u.Id == memberId)
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.LockoutEnd, (DateTimeOffset?)null)
                .SetProperty(u => u.AccessFailedCount, 0), ct);
}
