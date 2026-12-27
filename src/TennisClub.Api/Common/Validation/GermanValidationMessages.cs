using System.Globalization;
using FluentValidation;

namespace TennisClub.Api.Common.Validation;

/// <summary>
/// Makes FluentValidation's built-in messages presentable: the forms show
/// them as they are, so both the sentence and the field name must be German.
/// </summary>
public static class GermanValidationMessages
{
    // Keyed by property name, which is unambiguous across our requests.
    private static readonly Dictionary<string, string> FieldNames = new()
    {
        ["BirthDate"] = "Geburtsdatum",
        ["City"] = "Ort",
        ["Comment"] = "Nachricht",
        ["CourtId"] = "Platz",
        ["CurrentPassword"] = "Aktuelles Passwort",
        ["DisplayOrder"] = "Reihenfolge",
        ["Email"] = "E-Mail",
        ["FeeTier"] = "Beitragsstufe",
        ["FirstName"] = "Vorname",
        ["LastName"] = "Nachname",
        ["NewPassword"] = "Neues Passwort",
        ["Password"] = "Passwort",
        ["Phone"] = "Telefon",
        ["PostalCode"] = "PLZ",
        ["Reason"] = "Grund",
        ["Role"] = "Rolle",
        ["StartsAt"] = "Beginn",
        ["Street"] = "Straße"
    };

    /// <summary>Must run before the first validator is created.</summary>
    public static void Use()
    {
        // Pinned: the container runs without a locale, so the default
        // (current UI culture) would produce English sentences there.
        ValidatorOptions.Global.LanguageManager.Culture = CultureInfo.GetCultureInfo("de");
        ValidatorOptions.Global.DisplayNameResolver = (_, member, _) =>
            member is null ? null : FieldNames.GetValueOrDefault(member.Name);
    }
}
