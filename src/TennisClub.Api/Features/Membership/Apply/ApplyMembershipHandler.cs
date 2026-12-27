using Microsoft.Extensions.Options;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Common.Time;
using TennisClub.Api.Infrastructure.Email;

namespace TennisClub.Api.Features.Membership.Apply;

/// <summary>
/// Applications are not stored: the mail to the club is the only copy.
/// So it is sent right away, and the applicant is only thanked once the
/// mail server has accepted it.
/// </summary>
public sealed class ApplyMembershipHandler(
    IEmailSender sender,
    EmailQueue email,
    EmailTemplateRenderer templates,
    IOptions<MembershipApplicationSettings> settings,
    IOptions<SmtpSettings> smtp,
    TimeProvider time,
    ILogger<ApplyMembershipHandler> log)
{
    private const string NotDelivered =
        "Deine Beitrittserklärung konnte gerade nicht übermittelt werden. "
        + "Bitte versuche es in ein paar Minuten noch einmal.";

    public async Task<Result> HandleAsync(ApplyMembershipRequest req, CancellationToken ct)
    {
        var submittedAt = ClubTimeZone.LocalDateTime(time.GetUtcNow());
        var feeLabel = MembershipFeeTiers.Label(req.FeeTier);

        // Admin recipient: dedicated config wins, otherwise the SMTP From
        // address (the verein's own inbox) so the mail always lands
        // somewhere a human reads.
        var adminRecipient = settings.Value.NotificationEmail;
        if (string.IsNullOrWhiteSpace(adminRecipient))
        {
            adminRecipient = smtp.Value.FromAddress;
        }
        if (string.IsNullOrWhiteSpace(adminRecipient))
        {
            log.LogError(
                "Membership application from {Email} refused: no recipient is configured "
                + "(MembershipApplications:NotificationEmail and Smtp:FromAddress are both empty).",
                req.Email);
            return Result.Unavailable(NotDelivered);
        }

        var adminModel = new
        {
            FirstName = req.FirstName,
            LastName = req.LastName,
            Street = req.Street,
            PostalCode = req.PostalCode,
            City = req.City,
            BirthDate = req.BirthDate.ToString("dd.MM.yyyy"),
            Phone = req.Phone,
            Email = req.Email,
            FeeTier = feeLabel,
            Comment = req.Comment ?? "",
            HasComment = !string.IsNullOrWhiteSpace(req.Comment),
            SubmittedAt = submittedAt.ToString("dd.MM.yyyy HH:mm")
        };

        try
        {
            var adminMail = await templates.RenderEmailAsync(
                "membership-application-admin", adminModel, ct);
            // Not tied to the request: a phone losing its connection now must
            // not take the application with it.
            await sender.SendAsync(
                new EmailMessage(adminRecipient,
                    $"Neue Beitrittserklärung: {req.FirstName} {req.LastName}",
                    adminMail.Html, adminMail.Plain),
                CancellationToken.None);
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Membership application from {Email} could not be "
                + "delivered to the club.", req.Email);
            return Result.Unavailable(NotDelivered);
        }

        try
        {
            var applicantMail = await templates.RenderEmailAsync(
                "membership-application-confirmation", adminModel, CancellationToken.None);
            await email.EnqueueAsync(
                new EmailMessage(req.Email,
                    "Beitrittserklärung eingegangen",
                    applicantMail.Html, applicantMail.Plain),
                CancellationToken.None);
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Failed to enqueue applicant confirmation for "
                + "membership application from {Email}.", req.Email);
        }

        return Result.Success();
    }
}
