using FluentValidation;
using Http = Microsoft.AspNetCore.Http;
using TennisClub.Api.Common.Endpoints;
using TennisClub.Api.Common.Results;

namespace TennisClub.Api.Features.Seasons.Create;

public sealed class CreateSeasonEndpoint : IEndpoint
{
    public void MapEndpoint(IEndpointRouteBuilder app) =>
        app.MapPost("/api/seasons", async (
            CreateSeasonRequest req,
            IValidator<CreateSeasonRequest> validator,
            CreateSeasonHandler handler,
            CancellationToken ct) =>
        {
            var validation = await validator.ValidateAsync(req, ct);
            if (!validation.IsValid)
                return Results.ValidationProblem(validation.ToDictionary());

            var result = await handler.HandleAsync(req, ct);
            return result.ToHttpResult(
                onSuccess: s => Http.Results.Created($"/api/seasons/{s.Id}", s));
        })
        .RequireAuthorization("Admin");
}
