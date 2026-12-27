using FluentValidation;
using TennisClub.Api.Features.Seasons.Shared;

namespace TennisClub.Api.Features.Seasons.Create;

public sealed class CreateSeasonValidator : AbstractValidator<CreateSeasonRequest>
{
    public CreateSeasonValidator()
    {
        Include(new SeasonFieldsValidator());
    }
}
