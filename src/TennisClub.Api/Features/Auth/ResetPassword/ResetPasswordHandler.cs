using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Auth.ResetPassword;

public sealed class ResetPasswordHandler(
    UserManager<Member> users, AppDbContext db, TimeProvider time)
{
    // Same answer for an unknown address and a bad token - no hint whether
    // the email exists.
    private const string InvalidLink =
        "Der Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.";

    public async Task<Result> HandleAsync(ResetPasswordRequest req, CancellationToken ct)
    {
        var user = await users.FindByEmailAsync(req.Email);
        if (user is null || !user.IsActive) return Result.Invalid(InvalidLink);

        string decodedToken;
        try
        {
            decodedToken = Encoding.UTF8.GetString(WebEncoders.Base64UrlDecode(req.Token));
        }
        catch (FormatException)
        {
            return Result.Invalid(InvalidLink);
        }

        // All or nothing: a request aborted halfway must not leave a new
        // password with the old sessions still alive.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);

        var result = await users.ResetPasswordAsync(user, decodedToken, req.NewPassword);
        if (!result.Succeeded)
        {
            if (result.Errors.Any(e => e.Code == nameof(IdentityErrorDescriber.InvalidToken)))
                return Result.Invalid(InvalidLink);

            var failures = result.Errors
                .Select(e => new ValidationFailure(e.Code, e.Description))
                .ToList();
            return Result.Invalid(failures);
        }

        // A reset is often the reaction to a stolen password, so whoever is
        // signed in with the old one has to go.
        await MemberSessions.RevokeAllAsync(db, user.Id, time.GetUtcNow(), ct);
        await MemberSessions.LiftLockoutAsync(db, user.Id, ct);
        await transaction.CommitAsync(ct);

        return Result.Success();
    }
}
