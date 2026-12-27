namespace TennisClub.Api.Infrastructure.Email;

public sealed class SmtpSettings
{
    public const string SectionName = "Smtp";

    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string Username { get; set; } = "";
    public string Password { get; set; } = "";
    public string FromName { get; set; } = "TennisClub";
    public string FromAddress { get; set; } = "";

    /// <summary>
    /// Limit for one mail. A healthy server needs about a second; MailKit on
    /// its own would wait two minutes and hold up all mails behind it.
    /// </summary>
    public int TimeoutSeconds { get; set; } = 20;

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(Host)
        && !string.IsNullOrWhiteSpace(FromAddress);
}
