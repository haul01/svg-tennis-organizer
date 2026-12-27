using TennisClub.Api.Common.Time;
using TennisClub.Api.Features.Seasons.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Reservations.Rules;

public sealed class SlotIsWithinSeasonRule(AppDbContext db) : IBookingRule
{
    public async Task<RuleResult> CheckAsync(BookingAttempt a, CancellationToken ct)
    {
        // The season of the slot's own day applies, not the one active today:
        // members can book the first days of an upcoming season before it
        // starts. Season dates are DateOnly, so compare on Vienna wall-clock.
        var slotDate = ClubTimeZone.LocalDate(a.StartsAt);
        var season = await SeasonLookup.ForDateAsync(db, slotDate, ct);

        return season is null
            ? RuleResult.Fail(
                "OUTSIDE_SEASON",
                "Für diesen Tag ist keine Saison eingerichtet. Buchungen sind nicht möglich.")
            : RuleResult.Ok();
    }
}
