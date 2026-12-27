using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Members.Shared;
using TennisClub.Api.Infrastructure.Persistence.Seed;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>Needs real Postgres: ILIKE and its collation do not exist in SQLite.</summary>
[Collection("Sql")]
public class MemberSearchTests(PostgresFixture sql) : IAsyncLifetime
{
    private ApiTestEnvironment _env = null!;
    private HttpClient _client = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
        var admin = await _env.CreateMemberAsync("admin@club.test", roles: [SeedData.AdminRole]);
        _client = _env.CreateAuthenticatedClient(_env.IssueJwt(admin, [SeedData.AdminRole]));
        await CreateNamedAsync("oe_huber@club.test", "Öller", "Huber");
        await CreateNamedAsync("oexhuber@club.test", "Max", "Muster");
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    [Theory]
    [InlineData("Huber")]
    [InlineData("  huber ", 2)] // matches both e-mail addresses
    [InlineData("HUBER", 2)]
    [InlineData("öller")]
    [InlineData("ÖLLER")]
    [InlineData("OE_")] // literal underscore, not "any character"
    [InlineData("Öller Huber", 1)]
    [InlineData("huber  öll", 1)] // any order, parts of the names
    [InlineData("Max Huber", 1)] // first name and e-mail address
    [InlineData("Öller Muster", 0)] // names of two different members
    [InlineData("%", 0)]
    [InlineData(@"\", 0)]
    public async Task Search_IgnoresCaseAndTakesTheTermLiterally(string term, int? hits = null)
    {
        var found = await _client.GetFromJsonAsync<List<MemberListItemDto>>(
            $"/api/members?search={Uri.EscapeDataString(term)}");

        if (hits is not null) found.Should().HaveCount(hits.Value);
        if (hits != 0 && term != "Max Huber") found.Should().Contain(m => m.LastName == "Huber");
        if (term == "OE_") found.Should().ContainSingle();
    }

    private async Task CreateNamedAsync(string email, string firstName, string lastName)
    {
        await _env.CreateMemberAsync(email);
        using var scope = _env.Factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Member>>();
        var user = (await users.FindByEmailAsync(email))!;
        user.FirstName = firstName;
        user.LastName = lastName;
        (await users.UpdateAsync(user)).Succeeded.Should().BeTrue();
    }
}
