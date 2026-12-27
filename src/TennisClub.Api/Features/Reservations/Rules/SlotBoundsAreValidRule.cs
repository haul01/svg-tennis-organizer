using Microsoft.EntityFrameworkCore;
using TennisClub.Api.Common.Time;
using TennisClub.Api.Features.Seasons.Shared;
using TennisClub.Api.Infrastructure.Persistence;

namespace TennisClub.Api.Features.Reservations.Rules;

public sealed class SlotBoundsAreValidRule(AppDbContext db) : IBookingRule
{
    public async Task<RuleResult> CheckAsync(BookingAttempt a, CancellationToken ct)
    {
        if (a.StartsAt >= a.EndsAt)
        {
            return RuleResult.Fail(
                "INVALID_BOUNDS",
                "Start-Zeitpunkt muss vor End-Zeitpunkt liegen.");
        }

        // Slot length comes from the season of the slot's day. A day without
        // season is reported by SlotIsWithinSeasonRule; stay silent here.
        var season = await SeasonLookup.ForDateAsync(db, ClubTimeZone.LocalDate(a.StartsAt), ct);
        if (season is null) return RuleResult.Ok();

        var totalMinutes = (a.EndsAt - a.StartsAt).TotalMinutes;
        var slot = season.SlotDurationMinutes;

        // The duration must be a positive integer multiple of the slot
        // length - half a minute tolerance covers DST seconds drift.
        var ratio = totalMinutes / slot;
        var slotCount = (int)Math.Round(ratio);
        if (slotCount < 1 || Math.Abs(totalMinutes - slotCount * slot) > 0.5)
        {
            return RuleResult.Fail(
                "INVALID_DURATION",
                $"Die Buchungsdauer muss ein Vielfaches von {slot} Minuten sein.");
        }

        var settings = await db.SystemSettings.AsNoTracking().FirstOrDefaultAsync(ct);
        var maxSlots = settings?.MaxSlotsPerBooking ?? 4;
        if (slotCount > maxSlots)
        {
            return RuleResult.Fail(
                "INVALID_DURATION",
                $"Maximal {maxSlots} aufeinanderfolgende Slots pro Buchung ({maxSlots * slot} Minuten).");
        }

        return RuleResult.Ok();
    }
}
