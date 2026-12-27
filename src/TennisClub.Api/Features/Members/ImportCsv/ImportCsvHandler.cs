using System.Text;
using FluentValidation;
using Microsoft.AspNetCore.Identity;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Members.Create;
using TennisClub.Api.Infrastructure.Persistence.Seed;

namespace TennisClub.Api.Features.Members.ImportCsv;

/// <summary>
/// Bulk-import members from a CSV upload (Vorname;Nachname;Email, with or
/// without a header row). Every row that is not imported is reported.
/// Existing emails are silently skipped; everything else routes through the
/// regular CreateMemberHandler so welcome-mails and role assignment stay
/// identical to the single-member admin flow.
/// </summary>
public sealed class ImportCsvHandler(
    UserManager<Member> users,
    CreateMemberHandler createHandler,
    IValidator<CreateMemberRequest> validator)
{
    private static readonly Encoding StrictUtf8 =
        new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    private static readonly Encoding Windows1252 =
        CodePagesEncodingProvider.Instance.GetEncoding(1252)!;

    public async Task<ImportCsvSummary> HandleAsync(Stream csv, CancellationToken ct)
    {
        using var reader = new StringReader(await ReadTextAsync(csv, ct));

        var created = 0;
        var skipped = new List<string>();
        var failed = new List<ImportCsvRowError>();
        var totalRows = 0;

        var lineNumber = 0;
        var firstLine = true;
        string? line;
        while ((line = await reader.ReadLineAsync(ct)) is not null)
        {
            lineNumber++;
            if (string.IsNullOrWhiteSpace(line)) continue;

            var isHeader = firstLine && IsHeader(line);
            firstLine = false;
            if (isHeader) continue;

            totalRows++;

            var separator = line.Contains(';') ? ';' : ',';
            var parts = line.Split(separator);
            if (parts.Length < 3)
            {
                failed.Add(new ImportCsvRowError(lineNumber, null,
                    "Zeile hat weniger als drei Spalten."));
                continue;
            }

            var firstName = parts[0].Trim().Trim('"');
            var lastName = parts[1].Trim().Trim('"');
            var email = parts[2].Trim().Trim('"');

            if (firstName.Length == 0 || lastName.Length == 0 || email.Length == 0)
            {
                failed.Add(new ImportCsvRowError(lineNumber, email,
                    "Vorname, Nachname oder E-Mail ist leer."));
                continue;
            }

            // Same rules as the form. Without them the database rejects an
            // overlong name, which would abort the import halfway through.
            var req = new CreateMemberRequest(firstName, lastName, email, SeedData.MemberRole);
            var validation = await validator.ValidateAsync(req, ct);
            if (!validation.IsValid)
            {
                failed.Add(new ImportCsvRowError(lineNumber, email,
                    string.Join(" ", validation.Errors.Select(e => e.ErrorMessage))));
                continue;
            }

            var existing = await users.FindByEmailAsync(email);
            if (existing is not null)
            {
                skipped.Add(email);
                continue;
            }

            // Waiting for one mail after the other would take minutes for a
            // long list, so these go out in the background.
            var result = await createHandler.HandleAsync(req, waitForMail: false, ct);

            if (result.IsSuccess)
            {
                created++;
                continue;
            }

            var message = result.Failures is { Count: > 0 }
                ? string.Join("; ", result.Failures.Select(f => f.Message))
                : (result.Error ?? "Anlegen fehlgeschlagen.");
            failed.Add(new ImportCsvRowError(lineNumber, email, message));
        }

        return new ImportCsvSummary(totalRows, created, skipped, failed);
    }

    /// <summary>
    /// German Excel saves "CSV (Trennzeichen-getrennt)" as Windows-1252, not
    /// as UTF-8. Umlauts in that encoding are practically never valid UTF-8,
    /// so a failed strict decode tells the two apart.
    /// </summary>
    private static async Task<string> ReadTextAsync(Stream csv, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        await csv.CopyToAsync(buffer, ct);

        try
        {
            buffer.Position = 0;
            using var reader = new StreamReader(buffer, StrictUtf8, leaveOpen: true);
            return await reader.ReadToEndAsync(ct);
        }
        catch (DecoderFallbackException)
        {
            return Windows1252.GetString(buffer.ToArray());
        }
    }

    /// <summary>
    /// Only a line that reads like a header is skipped. A first line that is
    /// neither header nor valid person shows up as a failed row instead of
    /// getting lost.
    /// </summary>
    private static bool IsHeader(string line) =>
        !line.Contains('@')
        && (line.Contains("name", StringComparison.OrdinalIgnoreCase)
            || line.Contains("mail", StringComparison.OrdinalIgnoreCase));
}
