using System.Text.Json.Serialization;
using MailKit.Net.Smtp;
using MimeKit;

namespace TennisClub.Api.Infrastructure.Email;

[JsonConverter(typeof(JsonStringEnumConverter<EmailOutcome>))]
public enum EmailOutcome
{
    /// <summary>The mail server accepted the message.</summary>
    Sent,

    /// <summary>Not sent yet; the queue takes care of it.</summary>
    Queued,

    /// <summary>Given up. Trying again would not help.</summary>
    Rejected
}

/// <summary>
/// One attempt to send a mail, and the decision what happens if it fails.
/// The dispatcher uses it for queued mails. Handlers call it directly when
/// the person waiting has to know whether the mail went out.
/// </summary>
public sealed class EmailDelivery(
    IEmailSender sender,
    EmailQueue queue,
    ILogger<EmailDelivery> log)
{
    public async Task<EmailOutcome> DeliverAsync(EmailMessage message, CancellationToken ct = default)
    {
        try
        {
            await sender.SendAsync(message, ct);
            return EmailOutcome.Sent;
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            if (!IsPermanent(ex) && queue.TryScheduleRetry(message, out var delay))
            {
                log.LogWarning(ex, "Email to {To} not sent, next attempt in {Delay}", message.To, delay);
                return EmailOutcome.Queued;
            }

            log.LogError(ex, "Giving up on email to {To} with subject {Subject}", message.To, message.Subject);
            return EmailOutcome.Rejected;
        }
    }

    /// <summary>
    /// SMTP answers 5xx when the same message will be refused again (unknown
    /// mailbox), and 4xx when it is worth another try (daily quota). Anything
    /// that is not an answer, such as a lost connection, is temporary.
    /// </summary>
    private static bool IsPermanent(Exception ex) =>
        ex is ParseException
        || (ex is SmtpCommandException smtp && (int)smtp.StatusCode >= 500);
}
