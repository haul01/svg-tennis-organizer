using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Auth.Logout;

public sealed class LogoutHandler(AppDbContext db, TimeProvider time)
{
    public Task HandleAsync(Guid memberId, CancellationToken ct) =>
        MemberSessions.RevokeAllAsync(db, memberId, time.GetUtcNow(), ct);
}
