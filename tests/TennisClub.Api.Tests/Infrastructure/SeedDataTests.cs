using FluentAssertions;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Infrastructure.Persistence.Seed;
using TennisClub.Api.Tests.TestInfrastructure;

namespace TennisClub.Api.Tests.Infrastructure;

/// <summary>The seed runs on every start of the API, not only on the first.</summary>
public class SeedDataTests
{
    private const string StartEmail = "start@tennisclub.local";

    [Fact]
    public async Task FirstStart_CreatesTheConfiguredAdmin()
    {
        await using var host = new AuthTestHost();

        await SeedAsync(host);

        (await AdminsAsync(host)).Should().Equal(StartEmail);
    }

    [Fact]
    public async Task AdminWithNewAddress_DoesNotBringTheStartAccountBack()
    {
        await using var host = new AuthTestHost();
        await SeedAsync(host);
        using (var scope = host.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<Member>>();
            var admin = (await users.FindByEmailAsync(StartEmail))!;
            admin.Email = admin.UserName = "chair@tennisclub.local";
            (await users.UpdateAsync(admin)).Succeeded.Should().BeTrue();
        }

        await SeedAsync(host);

        (await AdminsAsync(host)).Should().Equal("chair@tennisclub.local");
    }

    [Fact]
    public async Task NoActiveAdminLeft_CreatesTheConfiguredAdmin()
    {
        await using var host = new AuthTestHost();
        await host.SeedMemberAsync("former@tennisclub.local", isActive: false, roles: [SeedData.AdminRole]);

        await SeedAsync(host);

        (await AdminsAsync(host)).Should().Contain(StartEmail);
    }

    private static Task SeedAsync(AuthTestHost host)
    {
        var options = host.Services.GetRequiredService<IOptions<SeedOptions>>().Value;
        options.Admin.Email = StartEmail;
        options.Admin.Password = "Start123!";
        options.Season.Name = "Sommersaison 2026";
        return SeedData.RunAsync(host.Services);
    }

    private static async Task<IEnumerable<string>> AdminsAsync(AuthTestHost host)
    {
        using var scope = host.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Member>>();
        return (await users.GetUsersInRoleAsync(SeedData.AdminRole)).Select(a => a.Email!);
    }
}
