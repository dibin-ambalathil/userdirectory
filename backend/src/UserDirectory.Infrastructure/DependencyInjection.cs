using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using UserDirectory.Application.Features.Users.Interfaces;
using UserDirectory.Infrastructure.Persistence;
using UserDirectory.Infrastructure.Repositories;
using UserDirectory.Infrastructure.Seed;

namespace UserDirectory.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var postgresConnection = configuration.GetConnectionString("PostgreSql");
        if (!string.IsNullOrWhiteSpace(postgresConnection))
        {
            var connectionString = PostgreSqlConnection.Normalize(postgresConnection.Trim());
            services.AddDbContext<UserDirectoryDbContext, PostgreSqlDbContext>(
                options => options.UseNpgsql(connectionString));
        }
        else
        {
            var connectionString = configuration.GetConnectionString("DefaultConnection")
                ?? "Data Source=/data/app.db";
            services.AddDbContext<UserDirectoryDbContext>(options => options.UseSqlite(connectionString));
        }
        services.AddScoped<IUserRepository, UserRepository>();

        return services;
    }

    public static async Task InitializeDatabaseAsync(this IServiceProvider serviceProvider)
    {
        using var scope = serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<UserDirectoryDbContext>();
        var configuration = scope.ServiceProvider.GetRequiredService<IConfiguration>();
        var hostEnvironment = scope.ServiceProvider.GetRequiredService<IHostEnvironment>();

        if (dbContext.Database.IsSqlite())
        {
            var directory = Path.GetDirectoryName(dbContext.Database.GetDbConnection().DataSource);
            if (!string.IsNullOrWhiteSpace(directory))
            {
                Directory.CreateDirectory(directory);
            }
        }

        await dbContext.Database.MigrateAsync();

        if (dbContext.Database.IsSqlite())
        {
            await UserSeeder.SeedAsync(dbContext);
        }
        await AuthSeeder.SeedAsync(dbContext, configuration, hostEnvironment);
    }
}
