using System.Net;
using System.Net.Sockets;
using FluentAssertions;
using MailKit.Net.Smtp;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using MimeKit;
using TennisClub.Api.Infrastructure.Email;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Infrastructure;

public class EmailDeliveryTests
{
    private readonly FakeTimeProvider _time = new();
    private readonly CollectingEmailSender _sender = new();
    private readonly EmailQueue _queue;
    private readonly EmailDelivery _delivery;

    public EmailDeliveryTests()
    {
        _queue = new EmailQueue(_time);
        _delivery = new EmailDelivery(_sender, _queue, NullLogger<EmailDelivery>.Instance);
    }

    private static EmailMessage Mail(string to = "a@club.test") => new(to, "Betreff", "<p>Text</p>");

    private static SmtpCommandException Answer(int code) => new(
        SmtpErrorCode.RecipientNotAccepted, (SmtpStatusCode)code, "no");

    /// <summary>The next queued mail, or null if there is none.</summary>
    private async Task<EmailMessage?> NextAsync()
    {
        using var limit = new CancellationTokenSource(TimeSpan.FromMilliseconds(200));
        try
        {
            await foreach (var mail in _queue.ReadAllAsync(limit.Token)) return mail;
        }
        catch (OperationCanceledException) { }
        return null;
    }

    public static TheoryData<string> TemporaryFailures => ["quota", "timeout", "connection"];

    [Theory]
    [MemberData(nameof(TemporaryFailures))]
    public async Task TemporaryFailure_IsTriedAgainAfterAMinute(string kind)
    {
        _sender.Failure = _ => kind switch
        {
            "quota" => Answer(452),
            "timeout" => new TimeoutException(),
            _ => new SocketException()
        };

        (await _delivery.DeliverAsync(Mail())).Should().Be(EmailOutcome.Queued);

        _time.Advance(TimeSpan.FromSeconds(59));
        (await NextAsync()).Should().BeNull("hammering a server in trouble does not help");
        _time.Advance(TimeSpan.FromSeconds(1));
        var again = await NextAsync();
        again!.To.Should().Be("a@club.test");

        _sender.Failure = null;
        (await _delivery.DeliverAsync(again)).Should().Be(EmailOutcome.Sent);
        _sender.Sent.Should().ContainSingle();
    }

    [Fact]
    public async Task PermanentFailure_IsNotTriedAgain()
    {
        foreach (var error in new Exception[] { Answer(550), new ParseException("bad address", 0, 0) })
        {
            _sender.Failure = _ => error;
            (await _delivery.DeliverAsync(Mail())).Should().Be(EmailOutcome.Rejected);
        }

        _time.Advance(TimeSpan.FromDays(2));
        (await NextAsync()).Should().BeNull();
    }

    [Fact]
    public async Task KeepsTryingForHours_ButGivesUpWhileThePasswordLinkIsStillValid()
    {
        _sender.Failure = _ => Answer(452);
        var start = _time.GetUtcNow();
        var mail = Mail();

        while (await _delivery.DeliverAsync(mail) == EmailOutcome.Queued)
        {
            EmailMessage? next;
            while ((next = await NextAsync()) is null) _time.Advance(TimeSpan.FromHours(1));
            mail = next;
        }

        (_time.GetUtcNow() - start).Should().BeGreaterThan(TimeSpan.FromHours(12))
            .And.BeLessThan(TimeSpan.FromHours(24));
    }

    [Fact]
    public async Task Dispatcher_SendsTheOthers_WhileOneMailWaitsForItsRetry()
    {
        _sender.Failure = m => m.To == "a@club.test" ? Answer(452) : null;
        await using var services = new ServiceCollection()
            .AddScoped(_ => _delivery)
            .BuildServiceProvider();
        using var dispatcher = new EmailDispatcher(_queue, services);

        await _queue.EnqueueAsync(Mail());
        await _queue.EnqueueAsync(Mail("b@club.test"));
        await dispatcher.StartAsync(CancellationToken.None);
        await _sender.WaitForAsync("b@club.test");
        _sender.Failure = null;
        _time.Advance(TimeSpan.FromMinutes(1));

        await _sender.WaitForAsync("a@club.test");
        await dispatcher.StopAsync(CancellationToken.None);
    }

    [Fact]
    public async Task SilentServer_DoesNotHoldUpTheQueueForMinutes()
    {
        // Accepts the connection and never says a word.
        using var server = new TcpListener(IPAddress.Loopback, 0);
        server.Start();
        var sender = new SmtpEmailSender(
            Options.Create(new SmtpSettings
            {
                Host = "127.0.0.1",
                Port = ((IPEndPoint)server.LocalEndpoint).Port,
                FromAddress = "verein@club.test",
                TimeoutSeconds = 1
            }),
            NullLogger<SmtpEmailSender>.Instance);

        var send = () => sender.SendAsync(Mail());

        await send.Should().ThrowAsync<TimeoutException>().WaitAsync(TimeSpan.FromSeconds(10));
    }

    [Fact]
    public void DefaultLimit_IsShort() =>
        new SmtpSettings().TimeoutSeconds.Should().BeInRange(5, 30);
}
