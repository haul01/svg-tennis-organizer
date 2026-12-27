namespace TennisClub.Api.Infrastructure.Email;

/// <summary>
/// Hosted service that drains the EmailQueue. EmailDelivery is resolved
/// per message from a fresh DI scope, matching the request lifetime model;
/// it also deals with failures, so one bad mail doesn't stop the queue.
/// </summary>
public sealed class EmailDispatcher(
    EmailQueue queue,
    IServiceProvider services) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var message in queue.ReadAllAsync(stoppingToken))
        {
            using var scope = services.CreateScope();
            var delivery = scope.ServiceProvider.GetRequiredService<EmailDelivery>();
            await delivery.DeliverAsync(message, stoppingToken);
        }
    }
}
