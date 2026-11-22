using HumanitarianPlatform.API.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace HumanitarianPlatform.API.Data;

public class ApplicationDbContext : IdentityDbContext<User, IdentityRole<Guid>, Guid>
{
    public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
        : base(options)
    {
    }

    public DbSet<AssistanceRequest> AssistanceRequests { get; set; }
    public DbSet<AuditLog> AuditLogs { get; set; }
    public DbSet<AiDecisionAuditLog> AiDecisionAuditLogs { get; set; }
    public DbSet<CrisisEvent> CrisisEvents { get; set; }
    public DbSet<Donation> Donations { get; set; }
    public DbSet<HouseholdProfile> HouseholdProfiles { get; set; }
    public DbSet<InventoryItem> InventoryItems { get; set; }
    public DbSet<NotificationLog> NotificationLogs { get; set; }
    public DbSet<Shelter> Shelters { get; set; }
    public DbSet<ShelterAllocation> ShelterAllocations { get; set; }
    public DbSet<ShelterSupplyRequest> ShelterSupplyRequests { get; set; }
    public DbSet<Volunteer> Volunteers { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<User>().ToTable("Users");
        modelBuilder.Entity<IdentityRole<Guid>>().ToTable("Roles");

        var roles = new[]
        {
            new IdentityRole<Guid>
            {
                Id = Guid.Parse("d6fbbd28-cd40-4f4e-9af0-2a7af6a00001"),
                Name = "Coordinator",
                NormalizedName = "COORDINATOR",
                ConcurrencyStamp = "d6fbbd28-cd40-4f4e-9af0-2a7af6a10001"
            },
            new IdentityRole<Guid>
            {
                Id = Guid.Parse("d6fbbd28-cd40-4f4e-9af0-2a7af6a00002"),
                Name = "ShelterManager",
                NormalizedName = "SHELTERMANAGER",
                ConcurrencyStamp = "d6fbbd28-cd40-4f4e-9af0-2a7af6a10002"
            },
            new IdentityRole<Guid>
            {
                Id = Guid.Parse("d6fbbd28-cd40-4f4e-9af0-2a7af6a00003"),
                Name = "FieldVolunteer",
                NormalizedName = "FIELDVOLUNTEER",
                ConcurrencyStamp = "d6fbbd28-cd40-4f4e-9af0-2a7af6a10003"
            },
            new IdentityRole<Guid>
            {
                Id = Guid.Parse("d6fbbd28-cd40-4f4e-9af0-2a7af6a00004"),
                Name = "Citizen",
                NormalizedName = "CITIZEN",
                ConcurrencyStamp = "d6fbbd28-cd40-4f4e-9af0-2a7af6a10004"
            }
        };

        modelBuilder.Entity<IdentityRole<Guid>>().HasData(roles);

        modelBuilder.Entity<Volunteer>(entity =>
        {
            entity.HasOne(volunteer => volunteer.User)
                .WithOne()
                .HasForeignKey<Volunteer>(volunteer => volunteer.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<HouseholdProfile>(entity =>
        {
            entity.HasIndex(profile => profile.UserId).IsUnique();
            entity.HasOne(profile => profile.User)
                .WithOne()
                .HasForeignKey<HouseholdProfile>(profile => profile.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ShelterAllocation>(entity =>
        {
            entity.HasOne(allocation => allocation.Shelter)
                .WithMany()
                .HasForeignKey(allocation => allocation.ShelterId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(allocation => allocation.AssistanceRequest)
                .WithMany()
                .HasForeignKey(allocation => allocation.AssistanceRequestId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<ShelterSupplyRequest>(entity =>
        {
            entity.HasOne(request => request.Shelter)
                .WithMany()
                .HasForeignKey(request => request.ShelterId)
                .OnDelete(DeleteBehavior.Cascade);
        });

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

        modelBuilder.Entity<NotificationLog>()
            .HasIndex(notification => notification.IdempotencyKey)
            .IsUnique();

        modelBuilder.Entity<Donation>()
            .Property(donation => donation.Amount)
            .HasPrecision(18, 2);
    }
}