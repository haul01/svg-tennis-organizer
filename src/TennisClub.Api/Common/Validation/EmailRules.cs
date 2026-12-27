using FluentValidation;

namespace TennisClub.Api.Common.Validation;

public static class EmailRules
{
    /// <summary>
    /// Everything an ordinary address may contain, including the apostrophe
    /// in o'brien@... . Identity applies the same list to user names, which
    /// always equal the address. Umlauts stay out: mail servers without
    /// SMTPUTF8 reject them, so the welcome mail would never arrive.
    /// </summary>
    public const string AllowedCharacters =
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
        + "@.!#$%&'*+/=?^_`{|}~-";

    /// <summary>
    /// Rejects an address that no account can be created for. Without it the
    /// self-registration would report success and silently drop the request.
    /// </summary>
    public static IRuleBuilderOptions<T, string> HasSupportedEmailCharacters<T>(
        this IRuleBuilder<T, string> rule) =>
        rule.Must(email => email is null || email.Trim().All(AllowedCharacters.Contains))
            .WithMessage("Die E-Mail-Adresse darf keine Umlaute, Leerzeichen "
                + "oder ungewöhnlichen Sonderzeichen enthalten.");
}
