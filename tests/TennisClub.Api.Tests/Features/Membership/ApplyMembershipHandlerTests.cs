using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using TennisClub.Api.Features.Membership.Apply;
using TennisClub.Api.Infrastructure.Email;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Features.Membership;

public class ApplyMembershipHandlerTests
{
    private readonly CollectingEmailSender _sender = new();

    private (ApplyMembershipHandler Handler, EmailQueue Queue) Build(
        string adminEmail = "admin@club.test",
        string smtpFrom = "noreply@club.test",
        string now = "2026-05-20T10:00:00Z")
    {
        var time = new FakeTimeProvider(DateTimeOffset.Parse(now));
        var queue = new EmailQueue(time);
        var renderer = new EmailTemplateRenderer();

        var handler = new ApplyMembershipHandler(
            _sender,
            queue,
            renderer,
            Options.Create(new MembershipApplicationSettings { NotificationEmail = adminEmail }),
            Options.Create(new SmtpSettings { FromAddress = smtpFrom }),
            time,
            NullLogger<ApplyMembershipHandler>.Instance);
        return (handler, queue);
    }

    /// <summary>What went to the club, followed by what is queued for the applicant.</summary>
    private async Task<List<EmailMessage>> CollectAsync(EmailQueue queue)
    {
        var mails = _sender.Sent.ToList();
        await foreach (var msg in queue.ReadAllAsync(CancellationToken.None))
        {
            mails.Add(msg);
            break;
        }
        return mails;
    }

    private static ApplyMembershipRequest SampleRequest() =>
        new(
            FirstName: "Anna",
            LastName: "Beispiel",
            Street: "Hauptstraße 1",
            PostalCode: "4201",
            City: "Gramastetten",
            BirthDate: new DateOnly(1990, 5, 1),
            Phone: "+43 660 1234567",
            Email: "anna@example.com",
            FeeTier: MembershipFeeTiers.AdultE100,
            Comment: "Freue mich auf die Saison.");

    [Theory]
    [InlineData("2026-05-20T10:00:00Z", "20.05.2026 12:00")] // summer time
    [InlineData("2026-12-31T23:30:00Z", "01.01.2027 00:30")] // already the next year in Vienna
    public async Task AdminMail_ShowsLocalTime(string now, string expected)
    {
        var (handler, queue) = Build(now: now);
        await handler.HandleAsync(SampleRequest(), CancellationToken.None);

        _sender.Sent.Single().HtmlBody.Should().Contain($"Eingegangen am {expected}.");
    }

    [Fact]
    public async Task SendsBothMails()
    {
        var (handler, queue) = Build();
        await handler.HandleAsync(SampleRequest(), CancellationToken.None);

        var collected = await CollectAsync(queue);

        collected.Should().HaveCount(2);
        collected.Should().Contain(m => m.To == "admin@club.test"
            && m.Subject.Contains("Anna Beispiel"));
        collected.Should().Contain(m => m.To == "anna@example.com"
            && m.Subject.Contains("Beitrittserklärung"));
    }

    [Fact]
    public async Task FallsBackToSmtpFromAddress_WhenAdminConfigEmpty()
    {
        var (handler, queue) = Build(adminEmail: "", smtpFrom: "fallback@club.test");
        await handler.HandleAsync(SampleRequest(), CancellationToken.None);

        var collected = await CollectAsync(queue);

        collected.Should().Contain(m => m.To == "fallback@club.test");
    }

    [Fact]
    public async Task IncludesFeeTierLabel_InAdminMail()
    {
        var (handler, queue) = Build();
        var req = SampleRequest() with { FeeTier = MembershipFeeTiers.CoupleE190 };
        await handler.HandleAsync(req, CancellationToken.None);

        var collected = await CollectAsync(queue);

        var admin = collected.Single(m => m.To == "admin@club.test");
        admin.HtmlBody.Should().Contain("Kombi Ehepaare");
        admin.PlainTextBody.Should().NotBeNull();
        admin.PlainTextBody!.Should().Contain("Kombi Ehepaare");
    }

    [Fact]
    public async Task EscapesHtmlInAttackerControlledFields_InHtmlBody()
    {
        var (handler, queue) = Build();
        // The /api/membership/apply endpoint is public + unauthenticated, so
        // these fields are fully attacker-controlled.
        var malicious = SampleRequest() with
        {
            FirstName = "<script>alert(1)</script>",
            LastName = "\"><img src=x onerror=alert(1)>",
            Comment = "<a href=\"https://evil.example\">Antrag freigeben</a>"
        };
        await handler.HandleAsync(malicious, CancellationToken.None);

        var collected = await CollectAsync(queue);

        var admin = collected.Single(m => m.To == "admin@club.test");

        // HTML body: no raw markup survives, escaped entities are present.
        admin.HtmlBody.Should().NotContain("<script>");
        admin.HtmlBody.Should().NotContain("<img src=x");
        admin.HtmlBody.Should().NotContain("<a href=\"https://evil.example\"");
        admin.HtmlBody.Should().Contain("&lt;script&gt;");

        // Plain text body stays raw (text/plain — no escaping needed there).
        admin.PlainTextBody!.Should().Contain("<script>alert(1)</script>");
    }

    [Fact]
    public async Task EmitsCommentBlock_OnlyWhenCommentPresent()
    {
        var (handler, queue) = Build();
        var noComment = SampleRequest() with { Comment = null };
        await handler.HandleAsync(noComment, CancellationToken.None);

        var collected = await CollectAsync(queue);

        var admin = collected.Single(m => m.To == "admin@club.test");
        admin.HtmlBody.Should().NotContain("Anmerkung der/des Antragstellenden");
    }
}
