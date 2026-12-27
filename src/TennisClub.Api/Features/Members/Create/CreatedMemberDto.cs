using TennisClub.Api.Infrastructure.Email;

namespace TennisClub.Api.Features.Members.Create;

public sealed record CreatedMemberDto(
    Guid Id,
    string Email,
    string FirstName,
    string LastName,
    string Role,
    bool IsActive,
    DateTimeOffset CreatedAt,
    EmailOutcome WelcomeMail);
