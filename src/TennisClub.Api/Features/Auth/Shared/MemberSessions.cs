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
}
