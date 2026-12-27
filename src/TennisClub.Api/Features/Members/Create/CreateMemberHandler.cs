using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Infrastructure.Email;

namespace TennisClub.Api.Features.Members.Create;

public sealed class CreateMemberHandler(
    UserManager<Member> users,
    EmailQueue email,
    EmailDelivery delivery,
    EmailTemplateRenderer templates,
    IOptions<FrontendSettings> frontend,
    TimeProvider time,
    ILogger<CreateMemberHandler> log)
{
    public async Task<Result<CreatedMemberDto>> HandleAsync(
        CreateMemberRequest req, bool waitForMail, CancellationToken ct)
    {
        var member = new Member
        {
            Id = Guid.NewGuid(),
            UserName = req.Email.Trim(),
            Email = req.Email.Trim(),
            EmailConfirmed = true,
            FirstName = req.FirstName.Trim(),
            LastName = req.LastName.Trim(),
            IsActive = true,
            CreatedAt = time.GetUtcNow()
        };

        // Create without a password - the welcome mail routes the user to
        // the set-password flow, same token shape as forgot-password.
        var create = await users.CreateAsync(member);
        if (!create.Succeeded)
        {
            var failures = create.Errors
                .Select(e => new ValidationFailure(e.Code, e.Description))
                .ToList();
            return Result.Invalid(failures);
        }

        await users.AddToRoleAsync(member, req.Role);

        var token = await users.GeneratePasswordResetTokenAsync(member);
        var encodedToken = WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(token));
        var encodedEmail = Uri.EscapeDataString(member.Email!);
        var setPasswordUrl = $"{frontend.Value.BaseUrl.TrimEnd('/')}" +
                             $"/set-password?email={encodedEmail}&token={encodedToken}";

        // A failed mail must not undo the member creation, but the admin has
        // to know: without the link the member cannot sign in.
        EmailOutcome mail;
        try
        {
            var rendered = await templates.RenderEmailAsync("welcome", new
            {
                FirstName = member.FirstName,
                SetPasswordUrl = setPasswordUrl
            }, ct);

            var message = new EmailMessage(member.Email!, "Willkommen bei SVG Tennis",
                rendered.Html, rendered.Plain);

            if (waitForMail)
            {
                mail = await delivery.DeliverAsync(message, CancellationToken.None);
            }
            else
            {
                await email.EnqueueAsync(message, ct);
                mail = EmailOutcome.Queued;
            }
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Welcome mail for {Email} could not be prepared", member.Email);
            mail = EmailOutcome.Rejected;
        }

        return Result.Success(new CreatedMemberDto(
            member.Id, member.Email!, member.FirstName, member.LastName,
            req.Role, member.IsActive, member.CreatedAt, mail));
    }
}
