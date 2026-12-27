using System.Net;
using System.Net.Http.Json;
using System.Text;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Features.Members.ImportCsv;
using TennisClub.Api.Infrastructure.Persistence.Seed;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>Creating, importing and editing members over HTTP.</summary>
[Collection("Sql")]
public class MemberAdministrationTests(PostgresFixture sql) : IAsyncLifetime
{
    private const string AdminEmail = "admin@club.test";
    private ApiTestEnvironment _env = null!;
    private HttpClient _admin = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
        _admin = await _env.CreateAdminClientAsync(AdminEmail);
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    // --- registration

    [Fact]
    public async Task Register_AddressWithApostrophe_CreatesTheAccountAndSendsTheMail()
    {
        const string email = "o'brien@club.test";

        var response = await RegisterAsync(email);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await NameOfAsync(email)).Should().Be("Pat Muster");
        var mail = (await _env.Factory.Emails.WaitForAsync(email)).Single();
        mail.HtmlBody.Should().Contain("o%27brien%40club.test", "the link has to carry the address");
    }

    [Fact]
    public async Task Register_AddressWithUmlaut_SaysWhyInsteadOfReportingSuccess()
    {
        var response = await RegisterAsync("jörg@club.test");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadFromJsonAsync<Problem>())!.Errors["Email"]
            .Should().ContainSingle().Which.Should().Contain("Umlaute");
        (await NameOfAsync("jörg@club.test")).Should().BeNull();
    }

    [Fact]
    public async Task Register_KnownAddress_LooksLikeANewOne()
    {
        var known = await RegisterAsync(AdminEmail);
        var unknown = await RegisterAsync("neu@club.test");

        known.StatusCode.Should().Be(unknown.StatusCode);
        (await known.Content.ReadAsStringAsync())
            .Should().Be(await unknown.Content.ReadAsStringAsync());
    }

    // --- import

    [Theory]
    [InlineData("windows-1252", false)]
    [InlineData("utf-8", false)]
    [InlineData("utf-8", true)]
    [InlineData("utf-16", true)]
    public async Task Import_KeepsUmlauts_WhateverExcelSaved(string encoding, bool withBom)
    {
        var enc = CodePagesEncodingProvider.Instance.GetEncoding(encoding) ?? Encoding.GetEncoding(encoding);
        var bytes = enc.GetBytes("Vorname;Nachname;E-Mail\r\nJürgen;Größwang;j@club.test\r\n");

        var summary = await ImportAsync(withBom ? [.. enc.GetPreamble(), .. bytes] : bytes);

        summary.Created.Should().Be(1);
        summary.Failed.Should().BeEmpty();
        (await NameOfAsync("j@club.test")).Should().Be("Jürgen Größwang");
    }

    [Fact]
    public async Task Import_WithoutHeader_KeepsTheFirstPerson()
    {
        var summary = await ImportAsync("Max;Muster;max@club.test\nEva;Zweite;eva@club.test\n");

        summary.TotalRows.Should().Be(2);
        summary.Created.Should().Be(2);
        (await NameOfAsync("max@club.test")).Should().Be("Max Muster");
    }

    [Fact]
    public async Task Import_FirstLineNeitherHeaderNorPerson_IsReported()
    {
        var summary = await ImportAsync("Max;Muster;max.club.test\nEva;Zweite;eva@club.test\n");

        summary.Created.Should().Be(1);
        summary.Failed.Should().ContainSingle().Which.LineNumber.Should().Be(1);
    }

    [Fact]
    public async Task Import_UnusableRows_AreReportedAndTheRestIsImported()
    {
        var summary = await ImportAsync(
            "Vorname;Nachname;E-Mail\n"
            + "Eins;Gut;eins@club.test\n"
            + $"{new string('x', 120)};Lang;lang@club.test\n"
            + "Jörg;Umlaut;jörg@club.test\n"
            + "Zwei;Gut;zwei@club.test\n");

        summary.Created.Should().Be(2);
        summary.Failed.Select(f => f.LineNumber).Should().Equal(3, 4);
        summary.Failed[0].Message.Should().Contain("Vorname").And.Contain("100");
        summary.Failed[1].Message.Should().Contain("Umlaute");
        (await NameOfAsync("zwei@club.test")).Should().Be("Zwei Gut");
    }

    // --- edit

    [Fact]
    public async Task Edit_OwnAdminRoleRemoved_SavesNothingAtAll()
    {
        var id = await _env.QueryAsync(db =>
            db.Users.Where(u => u.Email == AdminEmail).Select(u => u.Id).SingleAsync());

        var response = await EditAsync(id, "Neu", "neu@club.test", SeedData.MemberRole);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync()).Should().Contain("eigene Admin-Rolle");
        (await NameOfAsync(AdminEmail)).Should().Be($"Test {AdminEmail}");
        (await NameOfAsync("neu@club.test")).Should().BeNull();
    }

    [Fact]
    public async Task Edit_Accepted_SavesNameAddressAndRole()
    {
        var member = await _env.CreateMemberAsync("alt@club.test");

        var response = await EditAsync(member.Id, "Neu", "neu@club.test", SeedData.TrainerRole);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await NameOfAsync("neu@club.test")).Should().Be("Neu Muster");
        (await _env.QueryAsync(db => db.UserRoles
            .Where(ur => ur.UserId == member.Id)
            .Join(db.Roles, ur => ur.RoleId, r => r.Id, (_, r) => r.Name)
            .ToListAsync())).Should().Equal(SeedData.TrainerRole);
    }

    private sealed record Problem(Dictionary<string, string[]> Errors);

    private Task<HttpResponseMessage> RegisterAsync(string email) =>
        _env.Factory.CreateClient().PostAsJsonAsync("/api/auth/register",
            new { firstName = "Pat", lastName = "Muster", email });

    private Task<HttpResponseMessage> EditAsync(Guid id, string firstName, string email, string role) =>
        _admin.PutAsJsonAsync($"/api/members/{id}",
            new { firstName, lastName = "Muster", email, role });

    private Task<ImportCsvSummary> ImportAsync(string csv) => ImportAsync(Encoding.UTF8.GetBytes(csv));

    private async Task<ImportCsvSummary> ImportAsync(byte[] csv)
    {
        using var form = new MultipartFormDataContent { { new ByteArrayContent(csv), "file", "m.csv" } };
        var response = await _admin.PostAsync("/api/members/import", form);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        return (await response.Content.ReadFromJsonAsync<ImportCsvSummary>())!;
    }

    private Task<string?> NameOfAsync(string email) =>
        _env.QueryAsync(db => db.Users
            .Where(u => u.Email == email)
            .Select(u => u.FirstName + " " + u.LastName)
            .SingleOrDefaultAsync());
}
