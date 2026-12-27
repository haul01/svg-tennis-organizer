using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using TennisClub.Api.Infrastructure.Persistence.Seed;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>
/// Access tokens live for 15 minutes. What a member may do is decided by the
/// database on every request, not by what the token said when it was issued.
/// </summary>
[Collection("Sql")]
public class AccessRevocationTests(PostgresFixture sql) : IAsyncLifetime
{
    private ApiTestEnvironment _env = null!;
    private HttpClient _admin = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
        _admin = await _env.CreateAdminClientAsync();
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    [Fact]
    public async Task DeactivatedMember_IsLockedOutAtOnce_AndBackAfterReactivation()
    {
        var member = await _env.CreateMemberAsync("m@club.test");
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(member));
        (await client.GetAsync("/api/profile")).StatusCode.Should().Be(HttpStatusCode.OK);

        await SetActiveAsync(member.Id, false);
        (await client.GetAsync("/api/profile")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        await SetActiveAsync(member.Id, true);
        (await client.GetAsync("/api/profile")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task DemotedAdmin_CannotMakeThemselvesAdminAgain()
    {
        var other = await _env.CreateMemberAsync("b@club.test", roles: [SeedData.AdminRole]);
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(other, [SeedData.AdminRole]));
        (await client.GetAsync("/api/members")).StatusCode.Should().Be(HttpStatusCode.OK);

        await ChangeRoleAsync(_admin, other.Id, SeedData.MemberRole);

        (await client.GetAsync("/api/members")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await client.PostAsJsonAsync($"/api/members/{other.Id}/role", new { role = SeedData.AdminRole }))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await client.GetAsync("/api/profile")).StatusCode.Should().Be(HttpStatusCode.OK,
            "an ordinary member keeps working");
    }

    [Fact]
    public async Task PromotedMember_GetsTheNewRightsWithoutSigningInAgain()
    {
        var member = await _env.CreateMemberAsync("m@club.test");
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(member));
        (await client.GetAsync("/api/members")).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        await ChangeRoleAsync(_admin, member.Id, SeedData.AdminRole);

        (await client.GetAsync("/api/members")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    private async Task SetActiveAsync(Guid id, bool isActive) =>
        (await _admin.PostAsJsonAsync($"/api/members/{id}/set-active", new { isActive }))
            .EnsureSuccessStatusCode();

    private static async Task ChangeRoleAsync(HttpClient client, Guid id, string role) =>
        (await client.PostAsJsonAsync($"/api/members/{id}/role", new { role }))
            .EnsureSuccessStatusCode();
}
