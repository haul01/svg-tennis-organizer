using FluentValidation;

namespace TennisClub.Api.Features.Seasons.Shared;

/// <summary>Fields shared by the create and update season requests.</summary>
public interface ISeasonFields
{
    string Name { get; }
    DateOnly StartDate { get; }
    DateOnly EndDate { get; }
    TimeOnly OpeningTime { get; }
    TimeOnly ClosingTime { get; }
    int SlotDurationMinutes { get; }
}

/// <summary>
/// Field rules for any season request; request validators pull them in via
/// Include(). Overlap with other seasons needs the database and is checked
/// in the handlers.
/// </summary>
public sealed class SeasonFieldsValidator : AbstractValidator<ISeasonFields>
{
    public SeasonFieldsValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);

        RuleFor(x => x.EndDate)
            .GreaterThanOrEqualTo(x => x.StartDate)
            .WithMessage("Ende-Datum muss am oder nach dem Start-Datum liegen.");

        RuleFor(x => x.ClosingTime)
            .GreaterThan(x => x.OpeningTime)
            .WithMessage("Schlusszeit muss nach der Öffnungszeit liegen.");

        RuleFor(x => x.SlotDurationMinutes)
            .InclusiveBetween(15, 240)
            .WithMessage("Slot-Dauer muss zwischen 15 und 240 Minuten liegen.");

        // Otherwise the season looks fine but nobody can ever book in it.
        // Only with a valid order: TimeOnly differences wrap around midnight.
        RuleFor(x => x.SlotDurationMinutes)
            .Must((season, minutes) =>
                TimeSpan.FromMinutes(minutes) <= season.ClosingTime - season.OpeningTime)
            .WithMessage("In die Öffnungszeiten muss mindestens ein Slot passen.")
            .When(x => x.ClosingTime > x.OpeningTime);
    }
}
