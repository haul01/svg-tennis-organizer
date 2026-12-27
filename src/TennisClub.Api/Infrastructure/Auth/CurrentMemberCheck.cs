using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Common.Auth;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Infrastructure.Auth;

/// <summary>
/// Looks up the member behind every access token. The token alone is up to
/// AccessTokenMinutes old: a deactivated member could go on booking, and a
/// demoted admin could make themselves admin again. Costs one query by
/// primary key per request, which a club of this size does not notice.
/// </summary>
public static class CurrentMemberCheck
{
    public static async Task RunAsync(TokenValidatedContext context)
    {
        if (context.Principal?.Identity is not ClaimsIdentity identity
            || !context.Principal.TryGetMemberId(out var memberId))
        {
            context.Fail("Token carries no member id.");
            return;
        }

        var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
        var member = await db.Users
            .Where(u => u.Id == memberId && u.IsActive)
            .Select(u => new
            {
                Roles = db.UserRoles
                    .Where(ur => ur.UserId == u.Id)
                    .Join(db.Roles, ur => ur.RoleId, r => r.Id, (_, r) => r.Name!)
                    .ToList()
            })
            .FirstOrDefaultAsync(context.HttpContext.RequestAborted);

        if (member is null)
        {
            context.Fail("Member is unknown or deactivated.");
            return;
        }

        // The database decides about roles, not the token.
        foreach (var claim in identity.FindAll(identity.RoleClaimType).ToList())
        {
            identity.RemoveClaim(claim);
        }
        identity.AddClaims(member.Roles.Select(r => new Claim(identity.RoleClaimType, r)));
    }
}
