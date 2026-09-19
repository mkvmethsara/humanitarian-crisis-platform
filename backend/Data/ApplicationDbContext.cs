using Microsoft.EntityFrameworkCore;
using HumanitarianPlatform.API.Models;

namespace HumanitarianPlatform.API.Data;

public class ApplicationDbContext : DbContext
{
    public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
        : base(options)
    {
    }

    public DbSet<User> Users { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.Id);

            // Enforce unique emails at the database level
            entity.HasIndex(e => e.Email).IsUnique();

            // Store enum as string for database readability
            entity.Property(e => e.Role)
                  .HasConversion<string>()
                  .IsRequired();
        });
    }
}