using FluentAssertions;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using TennisClub.Api.Domain.Entities;
using TennisClub.Api.Features.Auth.ForgotPassword;
using TennisClub.Api.Features.Auth.Login;
using TennisClub.Api.Features.Auth.Refresh;
using TennisClub.Api.Features.Auth.ResetPassword;
using TennisClub.Api.Features.Auth.Shared;
using TennisClub.Api.Infrastructure.Auth;
using TennisClub.Api.Infrastructure.Email;
using TennisClub.Api.Infrastructure.Persistence;
using TennisClub.Api.Infrastructure.Persistence.Seed;

namespace TennisClub.Api.Tests.TestInfrastructure;

/// <summary>What another request does to the member row mid-login/refresh.</summary>
public enum ConcurrentMemberChange { AdminEdit, FailedLogin }

/// <summary>
/// Spins up an in-memory SQLite-backed DI container with just enough of the
/// application's auth stack to exercise handlers end-to-end without HTTP.
/// Each test class instantiates one host; tests share the same DB within.
/// </summary>
public sealed class AuthTestHost : IAsyncDisposable
{
    private readonly SqliteConnection _connection;
    public ServiceProvider Services { get; }
    public FakeTimeProvider Time { get; }
    public JwtSettings JwtSettings { get; }
    public CollectingEmailSender Emails { get; } = new();

    public AuthTestHost(DateTimeOffset? now = null)
    {
        Time = new FakeTimeProvider(now ?? DateTimeOffset.Parse("2026-04-23T10:00:00Z"));

        JwtSettings = new JwtSettings
        {
            Issuer = "TennisClub.Api.Tests",
            Audience = "TennisClub.Api.Tests",
            SigningKey = "test-signing-key-minimum-32-characters-long!",
            AccessTokenMinutes = 15,
            RefreshTokenDays = 7
        };

        // In-memory SQLite that stays alive as long as the connection is open.
        _connection = new SqliteConnection("DataSource=:memory:");
        _connection.Open();

        var services = new ServiceCollection();

        services.AddDbContext<AppDbContext>(opts => opts.UseSqlite(_connection));
        services.AddLogging(b => b.AddFilter(_ => false));
        services.AddDataProtection();

        services.AddIdentityCore<Member>(opts =>
            {
                opts.Password.RequiredLength = 8;
                opts.User.RequireUniqueEmail = true;
                opts.SignIn.RequireConfirmedEmail = false;
                opts.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
                opts.Lockout.MaxFailedAccessAttempts = 5;
            })
            .AddRoles<IdentityRole<Guid>>()
            .AddEntityFrameworkStores<AppDbContext>()
            .AddDefaultTokenProviders();

        services.AddSingleton<TimeProvider>(Time);
        services.AddSingleton(JwtSettings);
        services.AddScoped<JwtTokenService>();

        services.AddScoped<LoginHandler>();
        services.AddScoped<RefreshHandler>();
        services.AddScoped<ForgotPasswordHandler>();
        services.AddScoped<ResetPasswordHandler>();
        services.AddSingleton<IEmailSender>(Emails);
        services.AddSingleton<EmailQueue>();
        services.AddScoped<EmailDelivery>();
        services.AddSingleton<EmailTemplateRenderer>();
        services.Configure<FrontendSettings>(o => o.BaseUrl = "http://localhost:4200");

        Services = services.BuildServiceProvider();

        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Database.EnsureCreated();
    }

    /// <summary>
    /// Pre-creates the four production roles (Admin, Trainer, Member, Guest)
    /// so handlers that switch roles can find them. Idempotent.
    /// </summary>
    public async Task EnsureAllRolesAsync()
    {
        using var scope = Services.CreateScope();
        var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
        foreach (var r in new[]
        {
            SeedData.AdminRole, SeedData.TrainerRole,
            SeedData.MemberRole, SeedData.GuestRole
        })
        {
            if (!await roleManager.RoleExistsAsync(r))
                await roleManager.CreateAsync(new IdentityRole<Guid>(r));
        }
    }

    public async Task<Member> SeedMemberAsync(
        string email = "member@tennisclub.local",
        string password = "Member123!",
        bool isActive = true,
        string[]? roles = null)
    {
        using var scope = Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<Member>>();
        var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<Guid>>>();

        foreach (var r in roles ?? [SeedData.MemberRole])
        {
            if (!await roleManager.RoleExistsAsync(r))
                await roleManager.CreateAsync(new IdentityRole<Guid>(r));
        }

        var user = new Member
        {
            Id = Guid.NewGuid(),
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            FirstName = "Test",
            LastName = "User",
            IsActive = isActive,
            CreatedAt = Time.GetUtcNow()
        };

        var result = await userManager.CreateAsync(user, password);
        if (!result.Succeeded)
            throw new InvalidOperationException(
                "Failed to seed test member: " +
                string.Join("; ", result.Errors.Select(e => $"{e.Code}:{e.Description}")));

        foreach (var r in roles ?? [SeedData.MemberRole])
        {
            await userManager.AddToRoleAsync(user, r);
        }

        return user;
    }

    public async Task<RefreshToken> SeedRefreshTokenAsync(
        Guid memberId,
        string rawToken,
        DateTimeOffset? expiresAt = null,
        DateTimeOffset? revokedAt = null)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var token = new RefreshToken
        {
            Id = Guid.NewGuid(),
            MemberId = memberId,
            TokenHash = JwtTokenService.Hash(rawToken),
            ExpiresAt = expiresAt ?? Time.GetUtcNow().AddDays(7),
            CreatedAt = Time.GetUtcNow(),
            RevokedAt = revokedAt
        };
        db.RefreshTokens.Add(token);
        await db.SaveChangesAsync();
        return token;
    }

    /// <summary>
    /// A token service that first runs <paramref name="interleave"/>. Handlers
    /// create the access token after loading the member and before saving, so
    /// this reproduces another request changing the member in between.
    /// </summary>
    public JwtTokenService JwtServiceThatRunsFirst(Func<Task> interleave) =>
        new(JwtSettings, new InterleavingTimeProvider(Time, interleave));

    public async Task ChangeMemberAsync(Guid memberId, ConcurrentMemberChange change)
    {
        using var scope = Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<Member>>();
        var user = (await users.FindByIdAsync(memberId.ToString()))!;
        if (change == ConcurrentMemberChange.AdminEdit) user.FirstName = "Geändert";

        var result = change == ConcurrentMemberChange.FailedLogin
            ? await users.AccessFailedAsync(user)
            : await users.UpdateAsync(user);
        result.Succeeded.Should().BeTrue();
    }

    /// <summary>The interleaved change is kept and the activity is recorded.</summary>
    public async Task AssertChangeSurvivedAsync(Guid memberId, ConcurrentMemberChange change)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var member = await db.Users.AsNoTracking().SingleAsync(u => u.Id == memberId);

        member.LastActiveAt.Should().Be(Time.GetUtcNow());
        if (change == ConcurrentMemberChange.AdminEdit)
            member.FirstName.Should().Be("Geändert");
        else
            member.AccessFailedCount.Should().Be(1);
    }

    private sealed class InterleavingTimeProvider(TimeProvider inner, Func<Task> interleave)
        : TimeProvider
    {
        private bool _done;

        public override DateTimeOffset GetUtcNow()
        {
            if (!_done)
            {
                _done = true;
                interleave().GetAwaiter().GetResult();
            }
            return inner.GetUtcNow();
        }
    }

    public async ValueTask DisposeAsync()
    {
        await Services.DisposeAsync();
        await _connection.DisposeAsync();
    }
}
