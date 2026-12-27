using System.Net;
using System.Net.Http.Json;
using System.Text;
using FluentAssertions;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>
/// A new password ends all sessions opened with the old one. Only the device
/// that made the change carries on, with the session it gets in return.
/// </summary>
[Collection("Sql")]
public class PasswordSessionTests(PostgresFixture sql) : IAsyncLifetime
{
    private const string Email = "m@club.test";
    private const string OldPassword = "Member123!"; // CreateMemberAsync default
    private const string NewPassword = "Anders456!";
    private ApiTestEnvironment _env = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
        await _env.CreateMemberAsync(Email);
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    [Fact]
    public async Task ChangePassword_EndsOtherSessions_ButKeepsThisDeviceSignedIn()
    {
        var otherDevice = await LoginAsync(OldPassword);
        var thisDevice = await LoginAsync(OldPassword);

        var response = await ChangePasswordAsync(thisDevice, OldPassword);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var renewed = (await response.Content.ReadFromJsonAsync<AuthResponse>())!;
        (await _env.CreateAuthenticatedClient(renewed.AccessToken).GetAsync("/api/profile"))
            .StatusCode.Should().Be(HttpStatusCode.OK);
        (await RefreshAsync(otherDevice)).Should().Be(HttpStatusCode.Unauthorized);
        (await RefreshAsync(thisDevice)).Should().Be(HttpStatusCode.Unauthorized,
            "the old session of this device is replaced as well");
        (await RefreshAsync(renewed)).Should().Be(HttpStatusCode.OK);
        (await LoginAsync(NewPassword)).AccessToken.Should().NotBeEmpty();
    }

    [Fact]
    public async Task ChangePassword_WrongCurrentPassword_KeepsSessionsAndSaysWhy()
    {
        var otherDevice = await LoginAsync(OldPassword);
        var thisDevice = await LoginAsync(OldPassword);

        var response = await ChangePasswordAsync(thisDevice, "Falsch123!");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync()).Should().Contain("Das aktuelle Passwort ist falsch.");
        (await RefreshAsync(otherDevice)).Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task ResetPassword_EndsAllSessions()
    {
        var session = await LoginAsync(OldPassword);

        var response = await ResetPasswordAsync(Email, await CreateResetTokenAsync());

        response.StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await RefreshAsync(session)).Should().Be(HttpStatusCode.Unauthorized);
        (await LoginAsync(NewPassword)).AccessToken.Should().NotBeEmpty();
    }

    [Fact]
    public async Task ResetPassword_LiftsTheLockout_SoTheNewPasswordWorksAtOnce()
    {
        using (var scope = _env.Factory.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<Member>>();
            var user = (await users.FindByEmailAsync(Email))!;
            for (var i = 0; i < 5; i++) await users.AccessFailedAsync(user);
            (await users.IsLockedOutAsync(user)).Should().BeTrue();
        }
        await FluentActions.Awaiting(() => LoginAsync(OldPassword))
            .Should().ThrowAsync<HttpRequestException>("the account is locked");

        var response = await ResetPasswordAsync(Email, await CreateResetTokenAsync());

        response.StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await LoginAsync(NewPassword)).AccessToken.Should().NotBeEmpty();
    }

    [Fact]
    public async Task ResetPassword_BadLink_KeepsSessionsAndDoesNotRevealTheAccount()
    {
        var session = await LoginAsync(OldPassword);
        var badToken = WebEncoders.Base64UrlEncode("erfunden"u8);

        var known = await ResetPasswordAsync(Email, badToken);
        var unknown = await ResetPasswordAsync("niemand@club.test", badToken);

        known.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        unknown.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var message = await known.Content.ReadAsStringAsync();
        message.Should().Be(await unknown.Content.ReadAsStringAsync());
        (await known.Content.ReadFromJsonAsync<ErrorBody>())!.Error.Should().StartWith("Der Link ist ungültig");
        (await RefreshAsync(session)).Should().Be(HttpStatusCode.OK);
    }

    private sealed record ErrorBody(string? Error);

    private async Task<AuthResponse> LoginAsync(string password)
    {
        var response = await _env.Factory.CreateClient().PostAsJsonAsync(
            "/api/auth/login", new { email = Email, password });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<AuthResponse>())!;
    }

    private async Task<HttpStatusCode> RefreshAsync(AuthResponse session) =>
        (await _env.Factory.CreateClient().PostAsJsonAsync(
            "/api/auth/refresh", new { refreshToken = session.RefreshToken })).StatusCode;

    private Task<HttpResponseMessage> ChangePasswordAsync(AuthResponse session, string currentPassword) =>
        _env.CreateAuthenticatedClient(session.AccessToken).PostAsJsonAsync(
            "/api/profile/change-password", new { currentPassword, newPassword = NewPassword });

    private Task<HttpResponseMessage> ResetPasswordAsync(string email, string token) =>
        _env.Factory.CreateClient().PostAsJsonAsync(
            "/api/auth/reset-password", new { email, token, newPassword = NewPassword });

    private async Task<string> CreateResetTokenAsync()
    {
        using var scope = _env.Factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Member>>();
        var user = await users.FindByEmailAsync(Email);
        return WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(
            await users.GeneratePasswordResetTokenAsync(user!)));
    }
}
