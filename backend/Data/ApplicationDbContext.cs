using HumanitarianPlatform.API.Models;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Data;

public class ApplicationDbContext : DbContext
{
    public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
        : base(options)
    {
    }

    public DbSet<User> Users { get; set; }
    public DbSet<AssistanceRequest> AssistanceRequests { get; set; }
    public DbSet<AuditLog> AuditLogs { get; set; }
    public DbSet<Shelter> Shelters { get; set; }
    public DbSet<Volunteer> Volunteers { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<AssistanceRequest>(entity =>
        {
            entity.HasKey(a => a.Id);
            entity.HasIndex(a => a.RequesterId);

            entity.HasOne(a => a.Requester)
                .WithMany()
                .HasForeignKey(a => a.RequesterId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.Property(a => a.RowVersion)
                .IsRowVersion();
        });
    }
}