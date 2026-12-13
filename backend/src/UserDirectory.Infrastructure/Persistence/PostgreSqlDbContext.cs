using Microsoft.EntityFrameworkCore;

namespace UserDirectory.Infrastructure.Persistence;

// A distinct context keeps PostgreSQL and SQLite migration histories independent.
public sealed class PostgreSqlDbContext(DbContextOptions<PostgreSqlDbContext> options) : UserDirectoryDbContext(options);
