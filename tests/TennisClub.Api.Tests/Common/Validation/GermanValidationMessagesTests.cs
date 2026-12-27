using System.Globalization;
using FluentAssertions;
using TennisClub.Api.Common.Validation;
using TennisClub.Api.Features.Members.Create;

namespace TennisClub.Api.Tests.Common.Validation;

public class GermanValidationMessagesTests
{
    [Fact]
    public void BuiltInMessages_AreGerman_EvenWithoutAGermanServer()
    {
        var before = CultureInfo.CurrentUICulture;
        // What the Linux container reports.
        CultureInfo.CurrentUICulture = CultureInfo.InvariantCulture;
        try
        {
            GermanValidationMessages.Use();

            var errors = new CreateMemberValidator()
                .Validate(new CreateMemberRequest("  ", "Huber", "keine-adresse", "Member"))
                .Errors.Select(e => e.ErrorMessage);

            errors.Should().BeEquivalentTo(
                "'Vorname' darf nicht leer sein.",
                "'E-Mail' ist keine gültige E-Mail-Adresse.");
        }
        finally
        {
            CultureInfo.CurrentUICulture = before;
        }
    }
}
