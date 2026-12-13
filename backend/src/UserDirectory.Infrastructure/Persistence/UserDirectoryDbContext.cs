using Microsoft.EntityFrameworkCore;
using UserDirectory.Domain.Entities;

namespace UserDirectory.Infrastructure.Persistence;

public class UserDirectoryDbContext : DbContext
{
    public UserDirectoryDbContext(DbContextOptions<UserDirectoryDbContext> options)
        : this((DbContextOptions)options)
    {
    }

    protected UserDirectoryDbContext(DbContextOptions options)
        : base(options)
    {
    }

    public DbSet<User> Users => Set<User>();

    public DbSet<AuthUser> AuthUsers => Set<AuthUser>();

    public DbSet<AuthRole> AuthRoles => Set<AuthRole>();

    public DbSet<AuthUserRole> AuthUserRoles => Set<AuthUserRole>();

    public DbSet<ChatRoom> ChatRooms => Set<ChatRoom>();
    public DbSet<ChatMembership> ChatMemberships => Set<ChatMembership>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(UserDirectoryDbContext).Assembly);
        modelBuilder.Entity<ChatMembership>().HasKey(member => new { member.RoomId, member.AccountId });
        modelBuilder.Entity<ChatMembership>().HasOne<ChatRoom>().WithMany().HasForeignKey(member => member.RoomId);
        modelBuilder.Entity<ChatMessage>().HasOne<ChatRoom>().WithMany().HasForeignKey(message => message.RoomId);
        modelBuilder.Entity<ChatMessage>().HasIndex(message => new { message.RoomId, message.Id });
        modelBuilder.Entity<ChatMessage>().HasIndex(message => new { message.RoomId, message.ClientId }).IsUnique();
        base.OnModelCreating(modelBuilder);
    }
}
