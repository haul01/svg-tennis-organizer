using FluentAssertions;
using TennisClub.Api.Features.Auth.Shared;

namespace TennisClub.Api.Tests.Features.Auth;

public class JwtSettingsTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("too-short")]
    [InlineData("change_me_to_a_random_48_char_secret")] // deploy/.env.example
    public void UnsafeSigningKey_IsRefused(string? key)
    {
        var settings = new JwtSettings { SigningKey = key! };

        settings.Invoking(s => s.EnsureSigningKeyIsSafe())
            .Should().Throw<InvalidOperationException>();
    }

    [Fact]
    public void RandomSigningKey_IsAccepted()
    {
        var settings = new JwtSettings { SigningKey = Convert.ToBase64String(new byte[48]) };

        settings.Invoking(s => s.EnsureSigningKeyIsSafe()).Should().NotThrow();
    }
}
