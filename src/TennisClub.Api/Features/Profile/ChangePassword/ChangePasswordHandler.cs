using Microsoft.AspNetCore.Identity;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Infrastructure.Auth;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Profile.ChangePassword;

/// <summary>
/// Changes the password and ends all sessions of the member: whoever knew the
/// old password must not stay signed in. The device that made the change gets
/// a new session in the response, so its user can simply carry on.
/// </summary>
public sealed class ChangePasswordHandler(
    UserManager<Member> users,
    AppDbContext db,
    JwtTokenService jwt,
    JwtSettings settings,
    TimeProvider time)
{
    public async Task<Result<AuthResponse>> HandleAsync(
        Guid memberId, ChangePasswordRequest req, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(memberId.ToString());
        if (user is null || !user.IsActive) return Result.NotFound("Mitglied nicht gefunden.");

        // All or nothing: a request aborted halfway must not leave a changed
        // password with the old sessions still alive.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);

        var result = await users.ChangePasswordAsync(user, req.CurrentPassword, req.NewPassword);
        if (!result.Succeeded)
        {
            // Identity returns the same error whether the current password was
            // wrong or the new one failed the policy - collect them all so the
            // UI can show each reason.
            var failures = result.Errors
                .Select(e => new ValidationFailure(e.Code, e.Description))
                .ToList();
            return Result.Invalid(failures);
        }

        var now = time.GetUtcNow();
        await MemberSessions.RevokeAllAsync(db, user.Id, now, ct);

        var accessToken = jwt.CreateAccessToken(user, await users.GetRolesAsync(user));
        var refreshToken = jwt.CreateRefreshToken();
        db.RefreshTokens.Add(new RefreshToken
        {
            Id = Guid.NewGuid(),
            MemberId = user.Id,
            TokenHash = JwtTokenService.Hash(refreshToken),
            ExpiresAt = now.AddDays(settings.RefreshTokenDays),
            CreatedAt = now
        });
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);

        return Result.Success(new AuthResponse(accessToken, refreshToken));
    }
}
