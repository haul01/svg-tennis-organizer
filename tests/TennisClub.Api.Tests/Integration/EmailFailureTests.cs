using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using MailKit.Net.Smtp;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Reservations.Create;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>What people are told when a mail does or does not go out.</summary>
[Collection("Sql")]
public class EmailFailureTests(PostgresFixture sql) : IAsyncLifetime
{
    private const string Club = "verein@club.test";
    private const string Email = "neu@club.test";

    private ApiTestEnvironment _env = null!;
    private CollectingEmailSender Emails => _env.Factory.Emails;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    private static Exception Quota() => new SmtpCommandException(
        SmtpErrorCode.MessageNotAccepted, SmtpStatusCode.InsufficientStorage, "quota");

    private static Exception UnknownMailbox() => new SmtpCommandException(
        SmtpErrorCode.RecipientNotAccepted, SmtpStatusCode.MailboxUnavailable, "unknown");

    // --- membership application

    [Fact]
    public async Task Apply_ThanksTheApplicant_OnceTheClubHasTheMail()
    {
        var response = await ApplyAsync();

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        Emails.Sent.Should().Contain(m => m.To == Club, "it must be out before the answer");
        await Emails.WaitForAsync(Email);
    }

    [Fact]
    public async Task Apply_AsksToTryAgain_WhenTheClubCannotBeReached()
    {
        Emails.Failure = m => m.To == Club ? Quota() : null;

        var response = await ApplyAsync();

        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
        (await response.Content.ReadAsStringAsync()).Should().Contain("noch einmal");
        await Task.Delay(300);
        Emails.Sent.Should().BeEmpty("a confirmation would be a lie");
    }

    private Task<HttpResponseMessage> ApplyAsync() =>
        _env.Factory.CreateClient().PostAsJsonAsync("/api/membership/apply", new
        {
            firstName = "Anna", lastName = "Beispiel", street = "Hauptstraße 1", postalCode = "4201",
            city = "Gramastetten", birthDate = "1990-05-01", phone = "0660 1", email = Email,
            feeTier = "adult"
        });

    // --- admin creates a member / resets a password

    [Theory]
    [InlineData("", "Sent")]
    [InlineData("quota", "Queued")]
    [InlineData("unknown", "Rejected")]
    public async Task CreateMember_TellsTheAdminWhatBecameOfTheMail(string failure, string expected)
    {
        var admin = await _env.CreateAdminClientAsync();
        Fail(failure);

        var response = await admin.PostAsJsonAsync("/api/members",
            new { firstName = "Anna", lastName = "Neu", email = Email, role = "Member" });

        response.StatusCode.Should().Be(HttpStatusCode.Created, "the member exists either way");
        (await response.Content.ReadFromJsonAsync<Created>())!.WelcomeMail.Should().Be(expected);
    }

    [Theory]
    [InlineData("", HttpStatusCode.OK, "Sent")]
    [InlineData("quota", HttpStatusCode.OK, "Queued")]
    [InlineData("unknown", HttpStatusCode.BadRequest, "prüfe die E-Mail-Adresse")]
    public async Task ResetByAdmin_TellsWhatBecameOfTheMail(
        string failure, HttpStatusCode status, string expected)
    {
        var admin = await _env.CreateAdminClientAsync();
        var member = await _env.CreateMemberAsync(Email);
        Fail(failure);

        var response = await admin.PostAsJsonAsync($"/api/members/{member.Id}/reset-password", new { });

        response.StatusCode.Should().Be(status);
        var body = await response.Content.ReadFromJsonAsync<Dictionary<string, object?>>();
        body!.Values.Select(v => v?.ToString()).Should().Contain(v => v != null && v.Contains(expected));
    }

    private void Fail(string kind) => Emails.Failure = kind switch
    {
        "quota" => _ => Quota(),
        "unknown" => _ => UnknownMailbox(),
        _ => null
    };

    private sealed record Created(string WelcomeMail);

    // --- signing up again

    [Fact]
    public async Task RegisterAgain_WithoutAPasswordYet_SendsANewLink()
    {
        await RegisterAsync("Anna");
        await RegisterAsync("Boshaft");

        var mails = await Emails.WaitForAsync(Email, count: 2);
        mails[1].HtmlBody.Should().Contain("/set-password?").And.Contain("als Gast")
            .And.Contain("Willkommen, Anna!", "nobody else may rename the account");
    }

    [Fact]
    public async Task RegisterAgain_AsInvitedMember_DoesNotCallThemAGuest()
    {
        var admin = await _env.CreateAdminClientAsync();
        await admin.PostAsJsonAsync("/api/members",
            new { firstName = "Anna", lastName = "Neu", email = Email, role = "Member" });

        await RegisterAsync("Anna");

        var mails = await Emails.WaitForAsync(Email, count: 2);
        mails[1].HtmlBody.Should().Contain("/set-password?").And.NotContain("Gast");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RegisterAgain_WithAPasswordOrDeactivated_SendsNothing(bool hasPassword)
    {
        var member = await _env.CreateMemberAsync(Email);
        await _env.QueryAsync(db => db.Users.Where(u => u.Id == member.Id).ExecuteUpdateAsync(s => s
            .SetProperty(u => u.PasswordHash, u => hasPassword ? u.PasswordHash : null)
            .SetProperty(u => u.IsActive, hasPassword)));

        await RegisterAsync("Anna");
        await Task.Delay(300);

        Emails.Sent.Should().BeEmpty();
    }

    private async Task RegisterAsync(string firstName)
    {
        var response = await _env.Factory.CreateClient().PostAsJsonAsync(
            "/api/auth/register", new { email = Email, firstName, lastName = "Muster" });
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    // --- booking confirmation

    [Theory]
    [InlineData(2, "Stornieren kannst du bis ", "kann nicht mehr storniert werden")]
    [InlineData(1000, "kann nicht mehr storniert werden", "Stornieren kannst du")]
    public async Task Confirmation_OnlyOffersToCancel_WhileThatIsPossible(
        int cancellationHours, string expected, string unexpected)
    {
        await _env.QueryAsync(db => db.SystemSettings.ExecuteUpdateAsync(
            s => s.SetProperty(x => x.MinCancellationHours, cancellationHours)));
        var member = await _env.CreateMemberAsync(Email);
        var start = new DateTimeOffset(DateTime.UtcNow.Date.AddDays(2).AddHours(10), TimeSpan.Zero);

        var response = await _env.CreateAuthenticatedClient(_env.IssueJwt(member)).PostAsJsonAsync(
            "/api/reservations",
            new CreateReservationRequest(_env.CourtIds[0], start, start.AddHours(1), GuestPlayerId: null));

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var mail = (await Emails.WaitForAsync(Email)).Single();
        foreach (var body in new[] { mail.HtmlBody, mail.PlainTextBody! })
        {
            var text = string.Join(' ', body.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
            text.Should().Contain(expected).And.NotContain(unexpected);
        }
    }
}
