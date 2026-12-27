using FluentValidation;
using TennisClub.Api.Features.Seasons.Shared;

namespace TennisClub.Api.Features.Seasons.Update;

public sealed class UpdateSeasonValidator : AbstractValidator<UpdateSeasonRequest>
{
    public UpdateSeasonValidator()
    {
        Include(new SeasonFieldsValidator());
    }
}
