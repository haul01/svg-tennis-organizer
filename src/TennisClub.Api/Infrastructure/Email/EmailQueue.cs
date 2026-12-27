using System.Threading.Channels;

namespace TennisClub.Api.Infrastructure.Email;

/// <summary>
/// In-process queue for outbound mail. Bounded so a runaway producer
/// can't blow up memory; full → wait. Survival across app restart is
/// out of scope for the MVP, that includes mails waiting for a retry.
/// </summary>
public sealed class EmailQueue(TimeProvider time)
{
    // Spread over 17 hours: long enough to outlast a used-up daily quota, but
    // still within the 24 hours a set-password link is valid.
    private static readonly TimeSpan[] RetryDelays =
    [
        TimeSpan.FromMinutes(1),
        TimeSpan.FromMinutes(10),
        TimeSpan.FromHours(1),
        TimeSpan.FromHours(4),
        TimeSpan.FromHours(12)
    ];

    private readonly Channel<EmailMessage> _channel = Channel.CreateBounded<EmailMessage>(
        new BoundedChannelOptions(1000)
        {
            FullMode = BoundedChannelFullMode.Wait,
            SingleReader = true
        });

    public ValueTask EnqueueAsync(EmailMessage message, CancellationToken ct = default) =>
        _channel.Writer.WriteAsync(message, ct);

    /// <summary>
    /// Puts a message that failed back into the queue after a while, so that
    /// others can go out in the meantime. False once all attempts are used up.
    /// </summary>
    public bool TryScheduleRetry(EmailMessage message, out TimeSpan delay)
    {
        delay = default;
        if (message.FailedAttempts >= RetryDelays.Length) return false;

        delay = RetryDelays[message.FailedAttempts];
        _ = EnqueueLaterAsync(message with { FailedAttempts = message.FailedAttempts + 1 }, delay);
        return true;
    }

    private async Task EnqueueLaterAsync(EmailMessage message, TimeSpan delay)
    {
        await Task.Delay(delay, time);
        await EnqueueAsync(message);
    }

    public IAsyncEnumerable<EmailMessage> ReadAllAsync(CancellationToken ct) =>
        _channel.Reader.ReadAllAsync(ct);
}
