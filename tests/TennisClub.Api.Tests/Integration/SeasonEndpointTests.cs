using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using TennisClub.Api.Common.Results;
using TennisClub.Api.Features.Seasons.Create;
using TennisClub.Api.Features.Seasons.Shared;
using TennisClub.Api.Features.Seasons.Update;
using TennisClub.Api.Infrastructure.Persistence.Seed;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>
/// Season management end to end: list, create, update, and the rule that
/// seasons never overlap (every day maps to at most one season).
/// </summary>
[Collection("Sql")]
public class SeasonEndpointTests(PostgresFixture sql) : IAsyncLifetime
{
    // Fixed far-future dates keep these tests independent of the baseline
    // season, which brackets "today".
    private static readonly DateOnly SummerStart = new(2031, 4, 1);
    private static readonly DateOnly SummerEnd = new(2031, 10, 31);

    private ApiTestEnvironment _env = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    [Fact]
    public async Task Create_ValidSeason_Returns201AndAppearsInList()
    {
        var client = await AdminClientAsync();

        var response = await client.PostAsJsonAsync("/api/seasons",
            CreateRequest("Sommersaison 2031", SummerStart, SummerEnd));

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var created = await response.Content.ReadFromJsonAsync<SeasonDto>();
        created!.Name.Should().Be("Sommersaison 2031");

        var list = await client.GetFromJsonAsync<List<SeasonDto>>("/api/seasons");
        list.Should().Contain(s => s.Id == created.Id);
        list!.Select(s => s.StartDate).Should().BeInAscendingOrder();
    }

    [Fact]
    public async Task Create_OverlappingSeason_Returns400WithSeasonOverlap()
    {
        var client = await AdminClientAsync();
        (await client.PostAsJsonAsync("/api/seasons",
            CreateRequest("Sommersaison 2031", SummerStart, SummerEnd)))
            .EnsureSuccessStatusCode();

        // Shares 31 October with the summer season.
        var response = await client.PostAsJsonAsync("/api/seasons",
            CreateRequest("Winter 2031/32", SummerEnd, new DateOnly(2032, 3, 31)));

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var body = await response.Content.ReadFromJsonAsync<ErrorBody>();
        body!.Failures.Should().ContainSingle(f => f.Code == "SEASON_OVERLAP");
        body.Failures![0].Message.Should().Contain("Sommersaison 2031");
    }

    [Fact]
    public async Task Update_OwnSeason_DoesNotCountAsOverlap()
    {
        var client = await AdminClientAsync();
        var created = await CreateAsync(client, "Sommersaison 2031", SummerStart, SummerEnd);

        var response = await client.PutAsJsonAsync($"/api/seasons/{created.Id}",
            UpdateRequest("Sommersaison 2031 (verlängert)", SummerStart, SummerEnd.AddDays(7)));

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var updated = await response.Content.ReadFromJsonAsync<SeasonDto>();
        updated!.EndDate.Should().Be(SummerEnd.AddDays(7));
    }

    [Fact]
    public async Task Update_IntoAnotherSeason_Returns400WithSeasonOverlap()
    {
        var client = await AdminClientAsync();
        await CreateAsync(client, "Sommersaison 2031", SummerStart, SummerEnd);
        var winter = await CreateAsync(client, "Winter 2031/32",
            new DateOnly(2031, 11, 1), new DateOnly(2032, 3, 31));

        var response = await client.PutAsJsonAsync($"/api/seasons/{winter.Id}",
            UpdateRequest("Winter 2031/32", new DateOnly(2031, 10, 15), new DateOnly(2032, 3, 31)));

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var body = await response.Content.ReadFromJsonAsync<ErrorBody>();
        body!.Failures.Should().ContainSingle(f => f.Code == "SEASON_OVERLAP");
    }

    [Theory]
    [InlineData("08:59", HttpStatusCode.BadRequest)]
    [InlineData("09:00", HttpStatusCode.Created)]
    public async Task Create_NeedsRoomForAtLeastOneSlot(string closing, HttpStatusCode expected)
    {
        var client = await AdminClientAsync();

        var response = await client.PostAsJsonAsync("/api/seasons",
            CreateRequest("Sommersaison 2031", SummerStart, SummerEnd)
                with { ClosingTime = TimeOnly.Parse(closing) }); // opens 08:00, 60 minute slots

        response.StatusCode.Should().Be(expected);
        if (expected == HttpStatusCode.BadRequest)
            (await response.Content.ReadAsStringAsync()).Should().Contain("mindestens ein Slot passen");
    }

    [Fact]
    public async Task Create_AsMember_Returns403()
    {
        var member = await _env.CreateMemberAsync("member@club.test");
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(member));

        var response = await client.PostAsJsonAsync("/api/seasons",
            CreateRequest("Sommersaison 2031", SummerStart, SummerEnd));

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task List_AsMember_IsAllowed()
    {
        var member = await _env.CreateMemberAsync("member@club.test");
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(member));

        var response = await client.GetAsync("/api/seasons");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    private sealed record ErrorBody(string? Error, List<ValidationFailure>? Failures);

    private static CreateSeasonRequest CreateRequest(string name, DateOnly start, DateOnly end) =>
        new(name, start, end, new TimeOnly(8, 0), new TimeOnly(22, 0), 60);

    private static UpdateSeasonRequest UpdateRequest(string name, DateOnly start, DateOnly end) =>
        new(name, start, end, new TimeOnly(8, 0), new TimeOnly(22, 0), 60);

    private static async Task<SeasonDto> CreateAsync(
        HttpClient client, string name, DateOnly start, DateOnly end)
    {
        var response = await client.PostAsJsonAsync("/api/seasons", CreateRequest(name, start, end));
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<SeasonDto>())!;
    }

    private async Task<HttpClient> AdminClientAsync()
    {
        var admin = await _env.CreateMemberAsync(
            $"admin-{Guid.NewGuid():N}@club.test", roles: [SeedData.AdminRole]);
        return _env.CreateAuthenticatedClient(_env.IssueJwt(admin, [SeedData.AdminRole]));
    }
}
