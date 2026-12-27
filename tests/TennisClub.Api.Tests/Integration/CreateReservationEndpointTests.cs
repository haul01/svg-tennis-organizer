using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Domain.Enums;
using TennisClub.Api.Features.Reservations.Create;
using TennisClub.Api.Infrastructure.Persistence;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

[Collection("Sql")]
public class CreateReservationEndpointTests(PostgresFixture sql) : IAsyncLifetime
{
    private ApiTestEnvironment _env = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    [Fact]
    public async Task Create_ValidRequest_Returns201AndPersistsReservation()
    {
        var member = await _env.CreateMemberAsync("alice@club.test");
        var token = _env.IssueJwt(member);
        var client = _env.CreateAuthenticatedClient(token);

        var startsAt = NextFutureSlot();
        var request = new CreateReservationRequest(
            CourtId: _env.CourtIds[0],
            StartsAt: startsAt,
            EndsAt: startsAt.AddHours(1),
            GuestPlayerId: null);

        var response = await client.PostAsJsonAsync("/api/reservations", request);

        response.StatusCode.Should().Be(HttpStatusCode.Created);

        using var scope = _env.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var stored = await db.Reservations.SingleAsync();
        stored.MemberId.Should().Be(member.Id);
        stored.Status.Should().Be(ReservationStatus.Active);
    }

    [Fact]
    public async Task Create_ParallelRequestsOnSameSlot_ExactlyOneSucceeds()
    {
        // Two distinct members both try to book the same court+slot at the same
        // time. The filtered unique index on (CourtId, StartsAt) WHERE Status=0
        // must allow only one row through. The other request gets 409 when both
        // passed the rules together, or the OVERLAP rule failure when the first
        // booking was already saved by then; the test cannot decide which.
        var alice = await _env.CreateMemberAsync("alice@club.test");
        var bob = await _env.CreateMemberAsync("bob@club.test");

        var clientA = _env.CreateAuthenticatedClient(_env.IssueJwt(alice));
        var clientB = _env.CreateAuthenticatedClient(_env.IssueJwt(bob));

        var startsAt = NextFutureSlot();
        var request = new CreateReservationRequest(
            CourtId: _env.CourtIds[0],
            StartsAt: startsAt,
            EndsAt: startsAt.AddHours(1),
            GuestPlayerId: null);

        var taskA = Task.Run(() => clientA.PostAsJsonAsync("/api/reservations", request));
        var taskB = Task.Run(() => clientB.PostAsJsonAsync("/api/reservations", request));
        var responses = await Task.WhenAll(taskA, taskB);

        var loser = responses.Should()
            .ContainSingle(r => r.StatusCode != HttpStatusCode.Created).Subject;
        if (loser.StatusCode != HttpStatusCode.Conflict)
        {
            loser.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            using var body = JsonDocument.Parse(await loser.Content.ReadAsStringAsync());
            body.RootElement.GetProperty("failures").EnumerateArray()
                .Select(f => f.GetProperty("code").GetString()).Should().Equal("OVERLAP");
        }

        using var scope = _env.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var count = await db.Reservations
            .Where(r => r.Status == ReservationStatus.Active)
            .CountAsync();
        count.Should().Be(1, "exactly one active reservation per (CourtId, StartsAt) slot is allowed");
    }

    [Fact]
    public async Task Create_LosesDeadlockAgainstOverlappingBooking_Returns409()
    {
        // The parallel test above only deadlocks now and then. This one forces
        // it: the rival holds hour 1, the request (hours 1+2) blocks on it, then
        // the rival takes hour 2 and blocks on the request. PostgreSQL aborts
        // the request with 40P01, which must surface as 409, not 500.
        var alice = await _env.CreateMemberAsync("alice@club.test");
        var bob = await _env.CreateMemberAsync("bob@club.test");
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(alice));
        var startsAt = NextFutureSlot();

        using var scope = _env.Factory.Services.CreateScope();
        var rival = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var tx = await rival.Database.BeginTransactionAsync();
        // Only the request's session may run the deadlock check, so it is
        // always the victim (default timeout 1s vs. 30s here).
        await rival.Database.ExecuteSqlRawAsync("SET LOCAL deadlock_timeout = '30s'");
        rival.Reservations.Add(BookedHour(bob.Id, startsAt));
        await rival.SaveChangesAsync();

        var request = client.PostAsJsonAsync("/api/reservations", new CreateReservationRequest(
            CourtId: _env.CourtIds[0],
            StartsAt: startsAt,
            EndsAt: startsAt.AddHours(2),
            GuestPlayerId: null));
        await WaitUntilASessionIsBlockedAsync();
        rival.Reservations.Add(BookedHour(bob.Id, startsAt.AddHours(1)));
        await rival.SaveChangesAsync();
        await tx.CommitAsync();

        var response = await request;
        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync()).Should().Contain("gerade von jemand anderem gebucht");
    }

    private Reservation BookedHour(Guid memberId, DateTimeOffset startsAt) => new()
    {
        Id = Guid.NewGuid(),
        CourtId = _env.CourtIds[0],
        MemberId = memberId,
        StartsAt = startsAt,
        EndsAt = startsAt.AddHours(1),
        Status = ReservationStatus.Active,
        CreatedAt = DateTimeOffset.UtcNow
    };

    private async Task WaitUntilASessionIsBlockedAsync()
    {
        using var scope = _env.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        for (var i = 0; i < 500; i++)
        {
            var blocked = await db.Database
                .SqlQuery<int>($"""
                    SELECT count(*)::int AS "Value" FROM pg_stat_activity
                    WHERE datname = current_database() AND wait_event_type = 'Lock'
                    """)
                .SingleAsync();
            if (blocked > 0) return;
            await Task.Delay(20);
        }
        throw new TimeoutException("The booking request never blocked on the rival transaction.");
    }

    [Fact]
    public async Task Create_SlotInPast_ReturnsBadRequestWithRuleFailure()
    {
        var member = await _env.CreateMemberAsync("dave@club.test");
        var client = _env.CreateAuthenticatedClient(_env.IssueJwt(member));

        var past = DateTimeOffset.UtcNow.AddDays(-2);
        var request = new CreateReservationRequest(
            CourtId: _env.CourtIds[0],
            StartsAt: past,
            EndsAt: past.AddHours(1),
            GuestPlayerId: null);

        var response = await client.PostAsJsonAsync("/api/reservations", request);
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("IN_PAST");
    }

    [Fact]
    public async Task Create_WithoutAuth_Returns401()
    {
        var client = _env.Factory.CreateClient();
        var startsAt = NextFutureSlot();
        var request = new CreateReservationRequest(
            _env.CourtIds[0], startsAt, startsAt.AddHours(1), null);

        var response = await client.PostAsJsonAsync("/api/reservations", request);
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // Aligns to the next full hour at least 2 days out, keeping clear of
    // past-slot and within-season rule boundaries regardless of run time.
    private static DateTimeOffset NextFutureSlot()
    {
        var now = DateTimeOffset.UtcNow;
        var target = now.AddDays(2);
        return new DateTimeOffset(
            target.Year, target.Month, target.Day, 10, 0, 0, TimeSpan.Zero);
    }
}
