using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Infrastructure.Email;

namespace TennisClub.Api.Features.Members.TriggerPasswordReset;

public sealed class TriggerPasswordResetHandler(
    UserManager<Member> users,
    EmailDelivery delivery,
    EmailTemplateRenderer templates,
    IOptions<FrontendSettings> frontend)
{
    public async Task<Result<EmailOutcome>> HandleAsync(Guid id, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(id.ToString());
        if (user is null) return Result.NotFound("Mitglied nicht gefunden.");
        if (!user.IsActive) return Result.Invalid("Für inaktive Mitglieder kann kein Passwort-Reset ausgelöst werden.");

        var token = await users.GeneratePasswordResetTokenAsync(user);
        var encodedToken = WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(token));
        var encodedEmail = Uri.EscapeDataString(user.Email!);
        var url = $"{frontend.Value.BaseUrl.TrimEnd('/')}" +
                  $"/set-password?email={encodedEmail}&token={encodedToken}";

        var rendered = await templates.RenderEmailAsync("password-reset", new
        {
            FirstName = user.FirstName,
            ResetUrl = url,
            TriggeredByAdmin = true
        }, ct);

        // The mail is all this action does, so the admin gets to know when it
        // did not go out.
        var outcome = await delivery.DeliverAsync(
            new EmailMessage(user.Email!, "Passwort zurücksetzen",
                rendered.Html, rendered.Plain),
            CancellationToken.None);

        return outcome == EmailOutcome.Rejected
            ? Result.Invalid($"Die Mail an {user.Email} wurde nicht angenommen. Bitte prüfe die E-Mail-Adresse.")
            : Result.Success(outcome);
    }
}
