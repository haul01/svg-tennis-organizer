using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Options;
using MimeKit;

namespace TennisClub.Api.Infrastructure.Email;

/// <summary>
/// Production sender using MailKit + SMTP (Brevo by default per
/// docs/email.md). System.Net.Mail.SmtpClient is obsolete; MailKit is
/// the supported client for modern .NET.
/// </summary>
public sealed class SmtpEmailSender(
    IOptions<SmtpSettings> options,
    ILogger<SmtpEmailSender> log) : IEmailSender
{
    private readonly SmtpSettings _settings = options.Value;

    public async Task SendAsync(EmailMessage message, CancellationToken ct = default)
    {
        var mime = new MimeMessage();
        mime.From.Add(new MailboxAddress(_settings.FromName, _settings.FromAddress));
        mime.To.Add(MailboxAddress.Parse(message.To));
        mime.Subject = message.Subject;

        var body = new BodyBuilder { HtmlBody = message.HtmlBody };
        if (message.PlainTextBody is not null) body.TextBody = message.PlainTextBody;
        mime.Body = body.ToMessageBody();

        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromSeconds(_settings.TimeoutSeconds));

        using var client = new SmtpClient();
        try
        {
            await client.ConnectAsync(_settings.Host, _settings.Port, SecureSocketOptions.StartTls, limit.Token);
            await client.AuthenticateAsync(_settings.Username, _settings.Password, limit.Token);
            await client.SendAsync(mime, limit.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new TimeoutException(
                $"The SMTP server did not finish within {_settings.TimeoutSeconds} seconds.");
        }

        log.LogInformation("Email sent to {To} with subject {Subject}", message.To, message.Subject);

        // The mail is out. A failing goodbye must not count as a failed mail,
        // otherwise the retry would deliver it twice.
        try { await client.DisconnectAsync(true, limit.Token); }
        catch (Exception ex) { log.LogDebug(ex, "SMTP disconnect failed after sending"); }
    }
}
