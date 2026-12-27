using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Members.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Members.List;

public sealed class ListMembersHandler(AppDbContext db)
{
    public async Task<List<MemberListItemDto>> HandleAsync(
        string? search,
        string? status,
        string? role,
        CancellationToken ct)
    {
        // Joined query against Identity role tables - keeps a single roundtrip.
        var query =
            from m in db.Users.AsNoTracking()
            join ur in db.UserRoles on m.Id equals ur.UserId into mRoles
            from ur in mRoles.DefaultIfEmpty()
            join r in db.Roles on ur.RoleId equals r.Id into rs
            from r in rs.DefaultIfEmpty()
            select new { Member = m, RoleName = r != null ? r.Name : null };

        if (!string.IsNullOrWhiteSpace(search))
        {
            // Postgres compares LIKE case-sensitively, hence ILIKE. The term is
            // plain text: "_" (common in addresses) and "%" are no wildcards.
            // Every word has to match somewhere, so "Anna Huber" and "Huber Anna"
            // both find the member although the names are separate columns.
            foreach (var word in search.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
            {
                var pattern = "%" + word
                    .Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_") + "%";
                query = query.Where(x =>
                    EF.Functions.ILike(x.Member.FirstName, pattern, @"\") ||
                    EF.Functions.ILike(x.Member.LastName, pattern, @"\") ||
                    EF.Functions.ILike(x.Member.Email!, pattern, @"\"));
            }
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            if (status.Equals("active", StringComparison.OrdinalIgnoreCase))
                query = query.Where(x => x.Member.IsActive);
            else if (status.Equals("inactive", StringComparison.OrdinalIgnoreCase))
                query = query.Where(x => !x.Member.IsActive);
        }

        if (!string.IsNullOrWhiteSpace(role))
        {
            query = query.Where(x => x.RoleName == role);
        }

        var rows = await query
            .OrderBy(x => x.Member.LastName).ThenBy(x => x.Member.FirstName)
            .ToListAsync(ct);

        // A member with no role assignment still needs a default displayed;
        // Identity normally keeps every user in at least one role via seed.
        return [.. rows.Select(x => new MemberListItemDto(
            x.Member.Id,
            x.Member.Email ?? "",
            x.Member.FirstName,
            x.Member.LastName,
            x.RoleName ?? "Member",
            x.Member.IsActive,
            x.Member.CreatedAt,
            x.Member.LastActiveAt))];
    }
}
