using Microsoft.AspNetCore.Identity;

namespace TennisClub.Api.Domain.Entities;

public class Member : IdentityUser<Guid>
{
    public string FirstName { get; set; } = null!;
    public string LastName { get; set; } = null!;
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// Last sign-in or session refresh (access tokens live 15 minutes, so an
    /// active user refreshes at least that often). Null until the first
    /// login. Shown to admins only.
    /// </summary>
    public DateTimeOffset? LastActiveAt { get; set; }

    public ICollection<Reservation> Reservations { get; set; } = [];
}
