using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Common.Time;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Domain.Enums;
using TennisClub.Api.Features.CourtBlocks.List;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Integration;

/// <summary>
/// Blocking or deactivating a court cancels bookings only after the admin
/// agreed, tells the members, and leaves matches alone that are already over.
/// </summary>
[Collection("Sql")]
public class CourtClosureTests(PostgresFixture sql) : IAsyncLifetime
{
    private const string MemberEmail = "m@club.test";
    private ApiTestEnvironment _env = null!;
    private HttpClient _admin = null!;
    private Member _member = null!;

    public async Task InitializeAsync()
    {
        _env = await ApiTestEnvironment.CreateAsync(sql);
        await _env.SeedBaselineAsync();
        _admin = await _env.CreateAdminClientAsync();
        _member = await _env.CreateMemberAsync(MemberEmail);
    }

    public async Task DisposeAsync() => await _env.DisposeAsync();

    // --- blocks

    [Fact]
    public async Task Block_ReachingIntoThePast_KeepsPlayedBookings()
    {
        var played = await BookAsync(startsInHours: -5);
        var running = await BookAsync(startsInHours: -0.5);
        var upcoming = await BookAsync(startsInHours: 3);

        var conflict = await BlockAsync(fromHours: -8, toHours: 8, force: false);
        var forced = await BlockAsync(fromHours: -8, toHours: 8, force: true);

        conflict.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await conflict.Content.ReadAsStringAsync()).Should().Contain("2 Buchungen");
        forced.StatusCode.Should().Be(HttpStatusCode.Created);
        (await StatusOfAsync(played)).Should().Be(ReservationStatus.Active);
        (await StatusOfAsync(running)).Should().Be(ReservationStatus.Cancelled);
        (await StatusOfAsync(upcoming)).Should().Be(ReservationStatus.Cancelled);
        await _env.Factory.Emails.WaitForAsync(MemberEmail, count: 2);
        _env.Factory.Emails.Sent.Should().HaveCount(2);
    }

    [Fact]
    public async Task Series_OnlyPlayedBookingsInTheWay_NeedsNoConfirmation()
    {
        var played = await BookAsync(startsInHours: -7 * 24);
        var day = ClubTimeZone.LocalDate(InHours(-7 * 24));

        var response = await _admin.PostAsJsonAsync("/api/court-blocks/series", new
        {
            courtId = _env.CourtIds[0],
            weekday = (int)day.DayOfWeek,
            startTime = "00:00:00",
            endTime = "23:59:00",
            startDate = day,
            endDate = day.AddDays(21),
            reason = "Training",
            forceCancelConflicts = false
        });

        response.StatusCode.Should().Be(HttpStatusCode.Created,
            await response.Content.ReadAsStringAsync());
        (await StatusOfAsync(played)).Should().Be(ReservationStatus.Active);
    }

    [Fact]
    public async Task List_TellsOneOffBlocksOnAllCourtsFromWeeklySeries()
    {
        var today = ClubTimeZone.LocalDate(DateTimeOffset.UtcNow);
        (await _admin.PostAsJsonAsync("/api/court-blocks", new
        {
            courtId = 0, allCourts = true, startsAt = InHours(24), endsAt = InHours(26),
            reason = "Turnier", forceCancelConflicts = false
        })).StatusCode.Should().Be(HttpStatusCode.Created);
        // Two dates are over and no longer listed, only the last one is left.
        (await _admin.PostAsJsonAsync("/api/court-blocks/series", new
        {
            courtId = 0, allCourts = true, weekday = (int)today.AddDays(1).DayOfWeek,
            startTime = "08:00:00", endTime = "09:00:00",
            startDate = today.AddDays(-13), endDate = today.AddDays(1),
            reason = "Training", forceCancelConflicts = false
        })).StatusCode.Should().Be(HttpStatusCode.Created);

        var blocks = await _admin.GetFromJsonAsync<List<CourtBlockListItemDto>>("/api/court-blocks");

        var courts = _env.CourtIds.Count();
        blocks!.Where(b => b.Reason == "Turnier").Should().HaveCount(courts)
            .And.OnlyContain(b => b.SeriesId != null && b.SeriesDates == 1);
        blocks!.Where(b => b.Reason == "Training").Should().HaveCount(courts)
            .And.OnlyContain(b => b.SeriesId != null && b.SeriesDates == 3);
    }

    [Fact]
    public async Task List_SortsByDayThenCourtThenTime()
    {
        var day = ClubTimeZone.LocalDate(DateTimeOffset.UtcNow).AddDays(2);
        await _env.QueryAsync(async db =>
        {
            void Add(int court, int days, string time) => db.CourtBlocks.Add(new CourtBlock
            {
                Id = Guid.NewGuid(),
                CourtId = _env.CourtIds[court],
                StartsAt = At(day.AddDays(days), time),
                EndsAt = At(day.AddDays(days), time).AddHours(1),
                Reason = "Training",
                CreatedAt = DateTimeOffset.UtcNow,
                CreatedByMemberId = _member.Id
            });
            Add(court: 1, days: 1, "08:00");
            Add(court: 1, days: 0, "08:00");
            Add(court: 0, days: 0, "18:00");
            Add(court: 0, days: 0, "10:00");
            // In UTC this one still belongs to the day before.
            Add(court: 0, days: 1, "00:30");
            return await db.SaveChangesAsync();
        });

        var blocks = await _admin.GetFromJsonAsync<List<CourtBlockListItemDto>>("/api/court-blocks");

        blocks!.Select(b => (b.CourtName, ClubTimeZone.LocalDateTime(b.StartsAt))).Should().Equal(
            ("Platz 1", day.ToDateTime(new TimeOnly(10, 0))),
            ("Platz 1", day.ToDateTime(new TimeOnly(18, 0))),
            ("Platz 2", day.ToDateTime(new TimeOnly(8, 0))),
            ("Platz 1", day.AddDays(1).ToDateTime(new TimeOnly(0, 30))),
            ("Platz 2", day.AddDays(1).ToDateTime(new TimeOnly(8, 0))));

        // Npgsql only accepts UTC.
        static DateTimeOffset At(DateOnly date, string time) =>
            ClubTimeZone.ToInstant(date.ToDateTime(TimeOnly.Parse(time))).ToUniversalTime();
    }

    // --- deactivating a court

    [Fact]
    public async Task Deactivate_WithBookings_AsksFirstThenCancelsAndTellsTheMember()
    {
        var played = await BookAsync(startsInHours: -5);
        var upcoming = await BookAsync(startsInHours: 24);
        var otherCourt = await BookAsync(startsInHours: 24, court: 1);

        var asked = await UpdateCourtAsync(isActive: false);
        asked.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await asked.Content.ReadAsStringAsync()).Should().Contain("noch eine Buchung");
        (await IsActiveAsync()).Should().BeTrue("nothing changes before the admin agreed");
        (await StatusOfAsync(upcoming)).Should().Be(ReservationStatus.Active);

        var agreed = await UpdateCourtAsync(isActive: false, force: true);
        agreed.StatusCode.Should().Be(HttpStatusCode.OK);
        (await IsActiveAsync()).Should().BeFalse();
        (await StatusOfAsync(upcoming)).Should().Be(ReservationStatus.Cancelled);
        (await StatusOfAsync(played)).Should().Be(ReservationStatus.Active);
        (await StatusOfAsync(otherCourt)).Should().Be(ReservationStatus.Active);

        var mail = (await _env.Factory.Emails.WaitForAsync(MemberEmail)).Single();
        mail.Subject.Should().StartWith("Buchung storniert");
        mail.PlainTextBody.Should().Contain("Der Platz ist derzeit nicht buchbar.");
    }

    [Fact]
    public async Task Edit_WithoutDeactivating_LeavesBookingsAlone()
    {
        var upcoming = await BookAsync(startsInHours: 24);

        var response = await UpdateCourtAsync(isActive: true, force: true);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await StatusOfAsync(upcoming)).Should().Be(ReservationStatus.Active);
    }

    [Fact]
    public async Task Deactivate_WithoutBookings_NeedsNoConfirmation()
    {
        await BookAsync(startsInHours: -5);

        (await UpdateCourtAsync(isActive: false)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await IsActiveAsync()).Should().BeFalse();
    }

    private static DateTimeOffset InHours(double hours) => DateTimeOffset.UtcNow.AddHours(hours);

    private Task<HttpResponseMessage> BlockAsync(double fromHours, double toHours, bool force) =>
        _admin.PostAsJsonAsync("/api/court-blocks", new
        {
            courtId = _env.CourtIds[0],
            startsAt = InHours(fromHours),
            endsAt = InHours(toHours),
            reason = "Regen",
            forceCancelConflicts = force
        });

    // Straight into the database: the API does not accept bookings in the past.
    private Task<Guid> BookAsync(double startsInHours, int court = 0) => _env.QueryAsync(async db =>
    {
        var reservation = new Reservation
        {
            Id = Guid.NewGuid(),
            CourtId = _env.CourtIds[court],
            MemberId = _member.Id,
            StartsAt = InHours(startsInHours),
            EndsAt = InHours(startsInHours + 1),
            Status = ReservationStatus.Active,
            CreatedAt = InHours(-200)
        };
        db.Reservations.Add(reservation);
        await db.SaveChangesAsync();
        return reservation.Id;
    });

    private Task<ReservationStatus> StatusOfAsync(Guid id) =>
        _env.QueryAsync(db => db.Reservations.Where(r => r.Id == id).Select(r => r.Status).SingleAsync());

    private Task<bool> IsActiveAsync() => _env.QueryAsync(db =>
        db.Courts.Where(c => c.Id == _env.CourtIds[0]).Select(c => c.IsActive).SingleAsync());

    private Task<HttpResponseMessage> UpdateCourtAsync(bool isActive, bool force = false) =>
        _admin.PutAsJsonAsync($"/api/courts/{_env.CourtIds[0]}", new
        {
            name = "Platz 1", displayOrder = 1, isActive, isGuestBookable = false,
            forceCancelConflicts = force
        });
}
