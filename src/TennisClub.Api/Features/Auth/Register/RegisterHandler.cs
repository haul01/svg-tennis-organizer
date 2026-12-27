using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Infrastructure.Email;
using TennisClub.Api.Infrastructure.Persistence.Seed;

namespace TennisClub.Api.Features.Auth.Register;

/// <summary>
/// Self-registers a Guest. The flow mirrors the admin-create-member
/// happy path (no password set, welcome mail with set-password link) so
/// existing identity infrastructure is reused 1:1. Response is always
/// generic 200 OK - prevents email enumeration just like ForgotPassword.
/// </summary>
public sealed class RegisterHandler(
    UserManager<Member> users,
    EmailQueue email,
    EmailTemplateRenderer templates,
    IOptions<FrontendSettings> frontend,
    TimeProvider time,
    ILogger<RegisterHandler> log)
{
    public async Task Handle(RegisterRequest req, CancellationToken ct)
    {
        var emailTrimmed = req.Email.Trim();

        // The caller gets the same generic 200 for a known address as for a
        // brand-new sign-up, so nobody can probe who has an account.
        var existing = await users.FindByEmailAsync(emailTrimmed);
        if (existing is not null)
        {
            log.LogInformation(
                "Register: address {Email} already registered, returning generic OK", emailTrimmed);

            // Without a password the account was never used, most likely
            // because the first link expired. Only the mailbox owner sees the
            // new one. The names typed in now are ignored: anybody could have
            // sent them.
            if (existing.IsActive && existing.PasswordHash is null)
            {
                var isGuest = await users.IsInRoleAsync(existing, SeedData.GuestRole);
                await SendWelcomeMailAsync(existing, isGuest ? "welcome-guest" : "welcome", ct);
            }
            return;
        }

        var member = new Member
        {
            Id = Guid.NewGuid(),
            UserName = emailTrimmed,
            Email = emailTrimmed,
            EmailConfirmed = true,
            FirstName = req.FirstName.Trim(),
            LastName = req.LastName.Trim(),
            IsActive = true,
            CreatedAt = time.GetUtcNow()
        };

        var create = await users.CreateAsync(member);
        if (!create.Succeeded)
        {
            // Identity rejected the user (e.g. malformed email even though
            // FluentValidation passed). Log + bail; still a generic 200.
            log.LogWarning(
                "Register: identity rejected {Email}: {Errors}",
                emailTrimmed,
                string.Join("; ", create.Errors.Select(e => $"{e.Code}:{e.Description}")));
            return;
        }

        await users.AddToRoleAsync(member, SeedData.GuestRole);
        await SendWelcomeMailAsync(member, "welcome-guest", ct);
    }

    private async Task SendWelcomeMailAsync(Member member, string template, CancellationToken ct)
    {
        var token = await users.GeneratePasswordResetTokenAsync(member);
        var encodedToken = WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(token));
        var encodedEmail = Uri.EscapeDataString(member.Email!);
        var setPasswordUrl = $"{frontend.Value.BaseUrl.TrimEnd('/')}" +
                             $"/set-password?email={encodedEmail}&token={encodedToken}";

        // Best-effort: failed mail must not block the (already-created)
        // account. The dispatcher logs its own errors.
        try
        {
            var rendered = await templates.RenderEmailAsync(template, new
            {
                FirstName = member.FirstName,
                SetPasswordUrl = setPasswordUrl
            }, ct);

            await email.EnqueueAsync(
                new EmailMessage(member.Email!, "Willkommen bei SVG Tennis",
                    rendered.Html, rendered.Plain),
                ct);
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Register: failed to enqueue welcome mail for {Email}", member.Email);
        }
    }
}
