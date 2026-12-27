using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TennisClub.Api.Common.Exceptions;

namespace TennisClub.Api.Tests.Common.Exceptions;

public class DbUpdateExceptionExtensionsTests
{
    private static DbUpdateException Wrap(string sqlState) =>
        new("save failed", new PostgresException("server error", "ERROR", "ERROR", sqlState));

    [Theory]
    [InlineData(PostgresErrorCodes.UniqueViolation)]
    [InlineData(PostgresErrorCodes.ExclusionViolation)]
    public void IsUniqueConstraintViolation_UniqueOrExclusion_ReturnsTrue(string sqlState)
    {
        Wrap(sqlState).IsUniqueConstraintViolation().Should().BeTrue();
    }

    [Fact]
    public void IsUniqueConstraintViolation_Deadlock_ReturnsFalse()
    {
        Wrap(PostgresErrorCodes.DeadlockDetected).IsUniqueConstraintViolation().Should().BeFalse();
    }

    [Fact]
    public void IsDeadlock_DeadlockDetected_ReturnsTrue()
    {
        Wrap(PostgresErrorCodes.DeadlockDetected).IsDeadlock().Should().BeTrue();
    }

    [Theory]
    [InlineData(PostgresErrorCodes.UniqueViolation)]
    [InlineData(PostgresErrorCodes.ExclusionViolation)]
    [InlineData(PostgresErrorCodes.SerializationFailure)]
    [InlineData(PostgresErrorCodes.ForeignKeyViolation)]
    public void IsDeadlock_OtherSqlState_ReturnsFalse(string sqlState)
    {
        Wrap(sqlState).IsDeadlock().Should().BeFalse();
    }

    [Fact]
    public void BothChecks_NonPostgresInnerException_ReturnFalse()
    {
        var ex = new DbUpdateException("save failed", new TimeoutException());

        ex.IsUniqueConstraintViolation().Should().BeFalse();
        ex.IsDeadlock().Should().BeFalse();
    }
}
