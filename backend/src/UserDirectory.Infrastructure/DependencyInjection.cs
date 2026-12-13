using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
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
        if (string.IsNullOrWhiteSpace(postgresConnection))
        {
            throw new InvalidOperationException("Set ConnectionStrings__PostgreSql to the PostgreSQL connection string before starting the API.");
        }

        var connectionString = PostgreSqlConnection.Normalize(postgresConnection.Trim());
        services.AddDbContext<UserDirectoryDbContext>(options => options.UseNpgsql(connectionString));
        services.AddScoped<IUserRepository, UserRepository>();

        return services;
    }

    public static async Task InitializeDatabaseAsync(this IServiceProvider serviceProvider)
    {
        using var scope = serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<UserDirectoryDbContext>();
        var configuration = scope.ServiceProvider.GetRequiredService<IConfiguration>();
        await dbContext.Database.MigrateAsync();
        await AuthSeeder.SeedAsync(dbContext, configuration);
    }
}
