using Microsoft.AspNetCore.Identity;
using TennisClub.Api.Common.Auth;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Members.Shared;
using TennisClub.Api.Infrastructure.Persistence;
using TennisClub.Api.Infrastructure.Persistence.Seed;

namespace TennisClub.Api.Features.Members.Update;

public sealed class UpdateMemberHandler(UserManager<Member> users, AppDbContext db)
{
    public async Task<Result<MemberDetailDto>> HandleAsync(
        Guid id, UpdateMemberRequest req, Guid actorId, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(id.ToString());
        if (user is null) return Result.NotFound("Mitglied nicht gefunden.");

        var roles = await users.GetRolesAsync(user);
        var roleChanges = roles.FirstOrDefault() != req.Role;

        // Guard: admins can't demote themselves - easy lock-out foot-gun.
        if (roleChanges && user.Id == actorId && req.Role != SeedData.AdminRole)
        {
            return Result.Invalid("Administratoren können ihre eigene Admin-Rolle nicht entfernen.");
        }

        // UserManager saves after every step. All or nothing: a rejected
        // change must not leave part of the form saved.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);

        user.FirstName = req.FirstName.Trim();
        user.LastName = req.LastName.Trim();

        var newEmail = req.Email.Trim();
        if (!string.Equals(user.Email, newEmail, StringComparison.OrdinalIgnoreCase))
        {
            var setEmail = await users.SetEmailAsync(user, newEmail);
            if (!setEmail.Succeeded) return MapErrors(setEmail);

            var setUser = await users.SetUserNameAsync(user, newEmail);
            if (!setUser.Succeeded) return MapErrors(setUser);
        }

        var update = await users.UpdateAsync(user);
        if (!update.Succeeded) return MapErrors(update);

        if (roleChanges)
        {
            if (roles.Count > 0)
            {
                var remove = await users.RemoveFromRolesAsync(user, roles);
                if (!remove.Succeeded) return MapErrors(remove);
            }
            var add = await users.AddToRoleAsync(user, req.Role);
            if (!add.Succeeded) return MapErrors(add);
        }

        await transaction.CommitAsync(ct);

        return Result.Success(new MemberDetailDto(
            user.Id, user.Email ?? "", user.FirstName, user.LastName,
            req.Role, user.IsActive, user.CreatedAt));
    }

    private static Result MapErrors(IdentityResult result) =>
        Result.Invalid([.. result.Errors
            .Select(e => new ValidationFailure(e.Code, e.Description))]);
}
