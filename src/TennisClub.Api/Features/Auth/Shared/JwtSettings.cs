namespace TennisClub.Api.Features.Auth.Shared;

public class JwtSettings
{
    public const string SectionName = "Jwt";

    public string Issuer { get; set; } = null!;
    public string Audience { get; set; } = null!;
    public string SigningKey { get; set; } = null!;
    public int AccessTokenMinutes { get; set; } = 15;
    public int RefreshTokenDays { get; set; } = 7;

    /// <summary>
    /// Refuses keys that would let others forge tokens: short ones and the
    /// placeholder from deploy/.env.example, which anyone can look up.
    /// </summary>
    public void EnsureSigningKeyIsSafe()
    {
        if (SigningKey is null || SigningKey.Length < 32)
        {
            throw new InvalidOperationException(
                "Jwt:SigningKey must be at least 32 characters long.");
        }

        if (SigningKey.StartsWith("change_me", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException(
                "Jwt:SigningKey is still the example value. Generate one with: openssl rand -base64 48");
        }
    }
}
