using System.Collections.Concurrent;
using TennisClub.Api.Infrastructure.Email;

namespace TennisClub.Api.Tests.TestInfrastructure;

public sealed class CollectingEmailSender : IEmailSender
{
    // The dispatcher adds while tests read.
    private readonly ConcurrentQueue<EmailMessage> _sent = new();

    public IReadOnlyCollection<EmailMessage> Sent => _sent;

    /// <summary>Set to make sending fail, as a mail server would.</summary>
    public Func<EmailMessage, Exception?>? Failure { get; set; }

    public Task SendAsync(EmailMessage message, CancellationToken ct = default)
    {
        if (Failure?.Invoke(message) is { } error) return Task.FromException(error);
        _sent.Enqueue(message);
        return Task.CompletedTask;
    }

    /// <summary>
    /// Waits for the mails to one address. Fails after five seconds, so a
    /// missing mail does not hang the test run.
    /// </summary>
    public async Task<IReadOnlyList<EmailMessage>> WaitForAsync(string to, int count = 1)
    {
        for (var i = 0; i < 100; i++)
        {
            var mails = _sent.Where(m => m.To == to).ToList();
            if (mails.Count >= count) return mails;
            await Task.Delay(50);
        }
        throw new TimeoutException($"Less than {count} mail(s) to {to}.");
    }
}
