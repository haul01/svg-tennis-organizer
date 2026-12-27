using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TennisClub.Api.Common.Time;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Domain.Enums;
using TennisClub.Api.Features.CourtBlocks.CreateSeries;
using TennisClub.Api.Features.Reservations.Create;
using TennisClub.Api.Infrastructure.Persistence;
using TennisClub.Api.Infrastructure.Persistence.Seed;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>
/// End-to-end cover for weekly court blocks against real Postgres. Npgsql
/// only accepts DateTimeOffset values with offset 0 for timestamptz, so the
/// Vienna-local instants produced by the series expansion must be
/// normalised to UTC before they reach a query or an INSERT.
/// </summary>
[Collection("Sql")]
public class CreateCourtBlockSeriesEndpointTests(PostgresFixture sql) : IAsyncLifetime
{
    private ApiTestEnvironment _env = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        // Season around "now" so the booking rules in the last test pass.
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        await _env.SeedBaselineAsync(
            seasonStart: today.AddDays(-30),
            seasonEnd: new DateOnly(2027, 12, 31));
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    [Fact]
    public async Task Series_TuesdaysAcrossDst_Returns201AndStoresLocalWallClock()
    {
        var client = await AdminClientAsync();

        // Tuesdays 17:00-21:00 local, 16 Mar - 6 Apr 2027. DST starts on
        // Sun 28 Mar 2027, so two occurrences are CET and two are CEST.
        var request = SeriesRequest(
            DayOfWeek.Tuesday,
            new DateOnly(2027, 3, 16),
            new DateOnly(2027, 4, 6));

        var response = await client.PostAsJsonAsync("/api/court-blocks/series", request);

        response.StatusCode.Should().Be(HttpStatusCode.Created,
            await response.Content.ReadAsStringAsync());
        var body = await response.Content.ReadFromJsonAsync<CreateSeriesResponse>();
        body!.BlocksCreated.Should().Be(4);

        using var scope = _env.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var blocks = await db.CourtBlocks.OrderBy(b => b.StartsAt).ToListAsync();

        blocks.Should().HaveCount(4);
        blocks.Should().OnlyContain(b => b.SeriesId == body.SeriesId);
        blocks.Select(b => ClubTimeZone.LocalDate(b.StartsAt)).Should().Equal(
            new DateOnly(2027, 3, 16), new DateOnly(2027, 3, 23),
            new DateOnly(2027, 3, 30), new DateOnly(2027, 4, 6));
        blocks.Should().AllSatisfy(b =>
        {
            ClubTimeZone.LocalTimeOfDay(b.StartsAt).Should().Be(new TimeOnly(17, 0));
            ClubTimeZone.LocalTimeOfDay(b.EndsAt).Should().Be(new TimeOnly(21, 0));
        });
    }

    [Fact]
    public async Task Series_OverlappingReservation_Returns409ThenForceCancels()
    {
        var client = await AdminClientAsync();
        var member = await _env.CreateMemberAsync("bob@club.test");

        // Tue 13 Apr 2027, 18:00-19:00 Vienna (CEST) = 16:00-17:00Z.
        var reservationId = Guid.NewGuid();
        using (var scope = _env.Factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Reservations.Add(new Reservation
            {
                Id = reservationId,
                CourtId = _env.CourtIds[0],
                MemberId = member.Id,
                StartsAt = new DateTimeOffset(2027, 4, 13, 16, 0, 0, TimeSpan.Zero),
                EndsAt = new DateTimeOffset(2027, 4, 13, 17, 0, 0, TimeSpan.Zero),
                Status = ReservationStatus.Active,
                CreatedAt = DateTimeOffset.UtcNow
            });
            await db.SaveChangesAsync();
        }

        var request = SeriesRequest(
            DayOfWeek.Tuesday,
            new DateOnly(2027, 4, 6),
            new DateOnly(2027, 4, 27));

        var conflict = await client.PostAsJsonAsync("/api/court-blocks/series", request);
        conflict.StatusCode.Should().Be(HttpStatusCode.Conflict,
            await conflict.Content.ReadAsStringAsync());

        var forced = await client.PostAsJsonAsync(
            "/api/court-blocks/series", request with { ForceCancelConflicts = true });
        forced.StatusCode.Should().Be(HttpStatusCode.Created,
            await forced.Content.ReadAsStringAsync());
        var body = await forced.Content.ReadFromJsonAsync<CreateSeriesResponse>();
        body!.CancelledReservations.Should().Be(1);

        using var verify = _env.Factory.Services.CreateScope();
        var verifyDb = verify.ServiceProvider.GetRequiredService<AppDbContext>();
        var reservation = await verifyDb.Reservations.SingleAsync(r => r.Id == reservationId);
        reservation.Status.Should().Be(ReservationStatus.Cancelled);
    }

    [Fact]
    public async Task AfterSeries_MemberCannotBookBlockedSlot()
    {
        var admin = await AdminClientAsync();

        // Block the weekday that is three days out, so the booking below is
        // within MaxAdvanceBookingDays and not in the past.
        var today = ClubTimeZone.LocalDate(DateTimeOffset.UtcNow);
        var target = today.AddDays(3);
        var request = SeriesRequest(target.DayOfWeek, today, today.AddDays(14));

        var created = await admin.PostAsJsonAsync("/api/court-blocks/series", request);
        created.StatusCode.Should().Be(HttpStatusCode.Created,
            await created.Content.ReadAsStringAsync());

        var member = await _env.CreateMemberAsync("carla@club.test");
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(member));
        var startsAt = ClubTimeZone.ToInstant(target.ToDateTime(new TimeOnly(18, 0)));

        var booking = await client.PostAsJsonAsync("/api/reservations",
            new CreateReservationRequest(
                CourtId: _env.CourtIds[0],
                StartsAt: startsAt.ToUniversalTime(),
                EndsAt: startsAt.AddHours(1).ToUniversalTime(),
                GuestPlayerId: null));

        booking.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await booking.Content.ReadAsStringAsync()).Should().Contain("COURT_BLOCKED");
    }

    private async Task<HttpClient> AdminClientAsync()
    {
        var admin = await _env.CreateMemberAsync(
            $"admin-{Guid.NewGuid():N}@club.test", roles: [SeedData.AdminRole]);
        return _env.CreateAuthenticatedClient(_env.IssueJwt(admin, [SeedData.AdminRole]));
    }

    private CreateSeriesRequest SeriesRequest(DayOfWeek weekday, DateOnly from, DateOnly to) =>
        new(
            CourtId: _env.CourtIds[0],
            Weekday: weekday,
            StartTime: new TimeOnly(17, 0),
            EndTime: new TimeOnly(21, 0),
            StartDate: from,
            EndDate: to,
            Reason: "Gemeinsames Spiel",
            ForceCancelConflicts: false);
}
