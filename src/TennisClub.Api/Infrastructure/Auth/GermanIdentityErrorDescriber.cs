using Microsoft.AspNetCore.Identity;

namespace TennisClub.Api.Infrastructure.Auth;

/// <summary>
/// German texts for the Identity errors our handlers pass on to the UI.
/// Errors that cannot occur here (role management, password classes we do
/// not require) keep Identity's defaults.
/// </summary>
public sealed class GermanIdentityErrorDescriber : IdentityErrorDescriber
{
    public override IdentityError DefaultError() => new()
    {
        Code = nameof(DefaultError),
        Description = "Das hat leider nicht geklappt. Bitte versuche es erneut."
    };

    public override IdentityError ConcurrencyFailure() => new()
    {
        Code = nameof(ConcurrencyFailure),
        Description = "Die Daten wurden inzwischen geändert. Bitte lade die Seite neu."
    };

    public override IdentityError PasswordMismatch() => new()
    {
        Code = nameof(PasswordMismatch),
        Description = "Das aktuelle Passwort ist falsch."
    };

    public override IdentityError PasswordTooShort(int length) => new()
    {
        Code = nameof(PasswordTooShort),
        Description = $"Das Passwort muss mindestens {length} Zeichen lang sein."
    };

    public override IdentityError InvalidEmail(string? email) => new()
    {
        Code = nameof(InvalidEmail),
        Description = "Die E-Mail-Adresse ist ungültig."
    };

    public override IdentityError DuplicateEmail(string email) => new()
    {
        Code = nameof(DuplicateEmail),
        Description = "Diese E-Mail-Adresse wird bereits verwendet."
    };

    // The user name always equals the e-mail address.
    public override IdentityError InvalidUserName(string? userName) => new()
    {
        Code = nameof(InvalidUserName),
        Description = "Die E-Mail-Adresse enthält unzulässige Zeichen."
    };

    public override IdentityError DuplicateUserName(string userName) => new()
    {
        Code = nameof(DuplicateUserName),
        Description = "Diese E-Mail-Adresse wird bereits verwendet."
    };
}
