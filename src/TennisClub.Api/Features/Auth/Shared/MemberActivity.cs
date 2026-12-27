using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Auth.Shared;

public static class MemberActivity
{
    /// <summary>
    /// Records <c>Member.LastActiveAt</c> with a direct UPDATE instead of via
    /// the tracked entity. The tracked update is guarded by Identity's
    /// ConcurrencyStamp, so any parallel change to the member (admin edit,
    /// failed login) would abort the login or refresh it is part of.
    /// Call it before saving the new refresh token: if this statement fails,
    /// the presented token has not been spent yet.
    /// </summary>
    public static Task RecordAsync(
        AppDbContext db, Guid memberId, DateTimeOffset now, CancellationToken ct) =>
        db.Users
            .Where(u => u.Id == memberId)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.LastActiveAt, now), ct);
}
