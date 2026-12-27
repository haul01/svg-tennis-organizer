using TennisClub.Api.Common.Endpoints;

namespace TennisClub.Api.Features.Seasons.List;

/// <summary>
/// All seasons, oldest first. Open to every signed-in user: the week grid
/// picks the season per displayed day and shows when the next one starts.
/// </summary>
public sealed class ListSeasonsEndpoint : IEndpoint
{
    public void MapEndpoint(IEndpointRouteBuilder app) =>
        app.MapGet("/api/seasons", async (
            ListSeasonsHandler handler,
            CancellationToken ct) =>
            Results.Ok(await handler.HandleAsync(ct)))
        .RequireAuthorization();
}
