using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace TennisClub.Api.Common.Exceptions;

public static class DbUpdateExceptionExtensions
{
    /// <summary>
    /// Detects PostgreSQL uniqueness violations from both classic unique
    /// indexes (23505) and GiST exclusion constraints (23P01). The latter
    /// is what catches overlapping reservations whose StartsAt differs.
    /// </summary>
    public static bool IsUniqueConstraintViolation(this DbUpdateException ex)
    {
        if (ex.InnerException is not PostgresException pg) return false;
        return pg.SqlState is PostgresErrorCodes.UniqueViolation
            or PostgresErrorCodes.ExclusionViolation;
    }

    /// <summary>
    /// Detects PostgreSQL's deadlock detector aborting this transaction
    /// (40P01). The other participant keeps running and usually commits.
    /// Takes any exception on purpose: Npgsql classes deadlocks as transient,
    /// so without a retrying strategy EF wraps the DbUpdateException in an
    /// InvalidOperationException ("likely due to a transient failure").
    /// Catching DbUpdateException alone never sees a real deadlock.
    /// </summary>
    public static bool IsDeadlock(this Exception ex)
    {
        for (Exception? e = ex; e is not null; e = e.InnerException)
        {
            if (e is PostgresException pg)
                return pg.SqlState == PostgresErrorCodes.DeadlockDetected;
        }
        return false;
    }
}
