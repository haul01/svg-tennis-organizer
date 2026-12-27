using FluentAssertions;
using TennisClub.Api.Features.Reservations.Rules;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Features.Reservations.Rules;

public class SlotIsWithinSeasonRuleTests
{
    private static BookingAttempt Hour(string startIso) =>
        new(Guid.NewGuid(), 1,
            DateTimeOffset.Parse(startIso),
            DateTimeOffset.Parse(startIso).AddHours(1));

    [Fact]
    public async Task WithinSeason_Passes()
    {
        await using var host = new RuleTestHost();
        host.AddSeason(
            start: new DateOnly(2026, 4, 1),
            end: new DateOnly(2026, 10, 31));
        var rule = new SlotIsWithinSeasonRule(host.Db);

        var result = await rule.CheckAsync(Hour("2026-06-15T18:00:00+02:00"), CancellationToken.None);

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task NoSeasonToday_SlotInUpcomingSeason_Passes()
    {
        // 30 March: the winter break is still on, but the summer season
        // starting 1 April is already set up - its first day is bookable.
        await using var host = new RuleTestHost(DateTimeOffset.Parse("2027-03-30T10:00:00+02:00"));
        host.AddSeason(
            start: new DateOnly(2027, 4, 1),
            end: new DateOnly(2027, 10, 31));
        var rule = new SlotIsWithinSeasonRule(host.Db);

        var result = await rule.CheckAsync(Hour("2027-04-01T18:00:00+02:00"), CancellationToken.None);

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task DayWithoutSeason_FailsOutsideSeason()
    {
        await using var host = new RuleTestHost();
        host.AddSeason(
            start: new DateOnly(2026, 4, 1),
            end: new DateOnly(2026, 10, 31));
        var rule = new SlotIsWithinSeasonRule(host.Db);

        var result = await rule.CheckAsync(Hour("2026-11-15T18:00:00+01:00"), CancellationToken.None);

        result.IsValid.Should().BeFalse();
        result.Code.Should().Be("OUTSIDE_SEASON");
    }

    [Fact]
    public async Task NoSeasonAtAll_FailsOutsideSeason()
    {
        await using var host = new RuleTestHost();
        var rule = new SlotIsWithinSeasonRule(host.Db);

        var result = await rule.CheckAsync(Hour("2026-06-15T18:00:00+02:00"), CancellationToken.None);

        result.IsValid.Should().BeFalse();
        result.Code.Should().Be("OUTSIDE_SEASON");
    }

    [Fact]
    public async Task FirstSeasonDay_JustAfterViennaMidnight_UsesLocalDate()
    {
        // 1 April 00:30 CEST is still 31 March in UTC; the club's day counts.
        await using var host = new RuleTestHost(DateTimeOffset.Parse("2026-03-20T10:00:00+01:00"));
        host.AddSeason(
            start: new DateOnly(2026, 4, 1),
            end: new DateOnly(2026, 10, 31));
        var rule = new SlotIsWithinSeasonRule(host.Db);

        var result = await rule.CheckAsync(Hour("2026-04-01T00:30:00+02:00"), CancellationToken.None);

        result.IsValid.Should().BeTrue();
    }
}
