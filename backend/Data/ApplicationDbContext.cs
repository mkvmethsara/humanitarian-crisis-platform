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
    public DbSet<Campaign> Campaigns { get; set; }
    public DbSet<Expenditure> Expenditures { get; set; }
    public DbSet<HouseholdProfile> HouseholdProfiles { get; set; }
    public DbSet<InventoryItem> InventoryItems { get; set; }
    public DbSet<ResourceTransaction> ResourceTransactions { get; set; }
    public DbSet<NotificationLog> NotificationLogs { get; set; }
    public DbSet<UserNotification> UserNotifications { get; set; }
    public DbSet<PartnerOrganization> PartnerOrganizations { get; set; }
    public DbSet<PublicAlert> PublicAlerts { get; set; }
    public DbSet<ServiceCentre> ServiceCentres { get; set; }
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
            },
            new IdentityRole<Guid>
            {
                Id = Guid.Parse("d6fbbd28-cd40-4f4e-9af0-2a7af6a00005"),
                Name = "Donor",
                NormalizedName = "DONOR",
                ConcurrencyStamp = "d6fbbd28-cd40-4f4e-9af0-2a7af6a10005"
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
            entity.HasIndex(a => a.AssignedPartnerId);

            entity.HasOne(a => a.Requester)
                .WithMany()
                .HasForeignKey(a => a.RequesterId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne<PartnerOrganization>()
                .WithMany()
                .HasForeignKey(a => a.AssignedPartnerId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.Property(a => a.RowVersion)
                .IsRowVersion();

            entity.Property(a => a.HoursLogged)
                .HasPrecision(18, 2);
        });

        modelBuilder.Entity<PartnerOrganization>().HasData(
            new PartnerOrganization
            {
                Id = Guid.Parse("940b0eb9-2dc3-4ba7-83e4-d70d81000001"),
                Name = "Sri Lanka Red Cross Society",
                OrganizationType = OrganizationType.NGO,
                ContactPerson = "National Disaster Response Desk",
                ContactEmail = "info@redcross.lk",
                ContactPhone = "+94 11 269 1095",
                OperationalArea = "Island-wide",
                Capabilities = "Emergency response, first aid, relief distribution, shelter support",
                IsActive = true,
                CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc)
            },
            new PartnerOrganization
            {
                Id = Guid.Parse("940b0eb9-2dc3-4ba7-83e4-d70d81000002"),
                Name = "Disaster Management Centre",
                OrganizationType = OrganizationType.Government,
                ContactPerson = "Emergency Operations Centre",
                ContactEmail = "eoc@dmc.gov.lk",
                ContactPhone = "+94 11 213 6136",
                OperationalArea = "Island-wide",
                Capabilities = "Disaster coordination, early warning, emergency operations, evacuation support",
                IsActive = true,
                CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc)
            },
            new PartnerOrganization
            {
                Id = Guid.Parse("940b0eb9-2dc3-4ba7-83e4-d70d81000003"),
                Name = "Sarvodaya Shramadana Movement",
                OrganizationType = OrganizationType.NGO,
                ContactPerson = "Relief Coordination Desk",
                ContactEmail = "relief@sarvodaya.org",
                ContactPhone = "+94 11 265 5255",
                OperationalArea = "Island-wide, with district community networks",
                Capabilities = "Community mobilisation, food and non-food relief, local recovery support",
                IsActive = true,
                CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc)
            },
            new PartnerOrganization
            {
                Id = Guid.Parse("940b0eb9-2dc3-4ba7-83e4-d70d81000004"),
                Name = "Sri Lanka Medical Association Relief Coordination",
                OrganizationType = OrganizationType.Medical,
                ContactPerson = "Medical Relief Coordination Desk",
                ContactEmail = "slma@slma.lk",
                ContactPhone = "+94 11 269 3324",
                OperationalArea = "Island-wide",
                Capabilities = "Medical volunteer coordination, clinical advice, emergency health referrals",
                IsActive = true,
                CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc)
            });

        modelBuilder.Entity<NotificationLog>()
            .HasIndex(notification => notification.IdempotencyKey)
            .IsUnique();
        modelBuilder.Entity<NotificationLog>()
            .Property(notification => notification.Channel)
            .HasDefaultValue("Email");
        modelBuilder.Entity<NotificationLog>()
            .Property(notification => notification.Language)
            .HasDefaultValue("en");

        modelBuilder.Entity<AiDecisionAuditLog>()
            .Property(log => log.HumanDecision)
            .HasDefaultValue("Pending");

        modelBuilder.Entity<Donation>()
            .Property(donation => donation.Amount)
            .HasPrecision(18, 2);
        modelBuilder.Entity<Donation>()
            .Property(donation => donation.AllocatedAmount)
            .HasPrecision(18, 2);
        modelBuilder.Entity<Campaign>()
            .Property(campaign => campaign.TargetAmount)
            .HasPrecision(18, 2);
        modelBuilder.Entity<Campaign>()
            .Property(campaign => campaign.RaisedAmount)
            .HasPrecision(18, 2);
        modelBuilder.Entity<Expenditure>()
            .Property(expenditure => expenditure.Amount)
            .HasPrecision(18, 2);
        modelBuilder.Entity<Donation>()
            .Property(donation => donation.ReviewStatus)
            .HasDefaultValue("None");
        modelBuilder.Entity<Donation>()
            .Property(donation => donation.IsFlagged)
            .HasDefaultValue(false);
        modelBuilder.Entity<Expenditure>()
            .Property(expenditure => expenditure.ReviewStatus)
            .HasDefaultValue("None");
        modelBuilder.Entity<Expenditure>()
            .Property(expenditure => expenditure.IsFlagged)
            .HasDefaultValue(false);

        modelBuilder.Entity<Donation>(entity =>
        {
            entity.HasOne(donation => donation.DonorUser)
                .WithMany()
                .HasForeignKey(donation => donation.DonorUserId)
                .OnDelete(DeleteBehavior.SetNull);
            entity.HasOne(donation => donation.Campaign)
                .WithMany()
                .HasForeignKey(donation => donation.CampaignId)
                .OnDelete(DeleteBehavior.SetNull);
        });
        modelBuilder.Entity<Campaign>(entity =>
        {
            entity.HasOne(campaign => campaign.CrisisEvent)
                .WithMany()
                .HasForeignKey(campaign => campaign.CrisisEventId)
                .OnDelete(DeleteBehavior.SetNull);
        });
        modelBuilder.Entity<Expenditure>(entity =>
        {
            entity.HasOne(expenditure => expenditure.Campaign)
                .WithMany()
                .HasForeignKey(expenditure => expenditure.CampaignId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<PublicAlert>().HasData(
            new PublicAlert
            {
                Id = Guid.Parse("f6e3a900-1020-4b7d-9cb2-31e102000001"),
                Title = "Flood warning for low-lying areas near Kelani River",
                Message = "Heavy rainfall may cause river overflow around Kelaniya and Colombo suburbs. Avoid flooded roads and remain alert to local warnings.",
                Severity = PublicAlertSeverity.Warning,
                Region = "Kelani River basin, Colombo District",
                SafetyGuidance = "Move to higher ground if water approaches.\nDo not walk or drive through moving flood water.\nKeep medicines, identity documents, chargers and water in a ready bag.\nListen to Disaster Management Centre instructions.\nIf trapped, call 119 or 911 and share your exact location.",
                IsActive = true,
                CreatedBy = "National coordination seed",
                CreatedAt = new DateTime(2026, 11, 20, 6, 30, 0, DateTimeKind.Utc),
                ExpiresAt = new DateTime(2099, 12, 31, 23, 59, 59, DateTimeKind.Utc)
            },
            new PublicAlert
            {
                Id = Guid.Parse("f6e3a900-1020-4b7d-9cb2-31e102000002"),
                Title = "Landslide advisory for central hill areas",
                Message = "Saturated slopes may be unstable in Badulla and Nuwara Eliya districts. Avoid roads below steep embankments.",
                Severity = PublicAlertSeverity.Critical,
                Region = "Badulla and Nuwara Eliya Districts",
                SafetyGuidance = "Leave the area immediately if you hear cracking earth or see moving debris.\nMove to designated shelters on stable ground.\nDo not return until local authorities declare it safe.\nKeep children and older people away from unstable slopes.",
                IsActive = true,
                CreatedBy = "National coordination seed",
                CreatedAt = new DateTime(2026, 11, 21, 5, 0, 0, DateTimeKind.Utc),
                ExpiresAt = new DateTime(2099, 12, 31, 23, 59, 59, DateTimeKind.Utc)
            });

        modelBuilder.Entity<ServiceCentre>().HasData(
            new ServiceCentre
            {
                Id = Guid.Parse("5c3b5102-1020-4b7d-9cb2-31e102000001"),
                Name = "National Hospital of Sri Lanka Medical Desk",
                CentreType = ServiceCentreType.MedicalClinic,
                Address = "Colombo 10",
                Latitude = 6.9185,
                Longitude = 79.8651,
                OperatingHours = "24 hours",
                ContactNumber = "011-2691111",
                IsOpen = true
            },
            new ServiceCentre
            {
                Id = Guid.Parse("5c3b5102-1020-4b7d-9cb2-31e102000002"),
                Name = "Colombo District Food Distribution Hub",
                CentreType = ServiceCentreType.FoodDistribution,
                Address = "Pettah Relief Centre, Colombo 11",
                Latitude = 6.9344,
                Longitude = 79.8500,
                OperatingHours = "08:00 - 18:00",
                ContactNumber = "011-2432000",
                IsOpen = true
            },
            new ServiceCentre
            {
                Id = Guid.Parse("5c3b5102-1020-4b7d-9cb2-31e102000003"),
                Name = "Kandy Safe Water Point",
                CentreType = ServiceCentreType.WaterPoint,
                Address = "Asgiriya Community Ground, Kandy",
                Latitude = 7.2936,
                Longitude = 80.6410,
                OperatingHours = "07:00 - 20:00",
                ContactNumber = "081-2221234",
                IsOpen = true
            },
            new ServiceCentre
            {
                Id = Guid.Parse("5c3b5102-1020-4b7d-9cb2-31e102000004"),
                Name = "Galle Accessibility and Transport Hub",
                CentreType = ServiceCentreType.AccessibilityHub,
                Address = "Galle Municipal Grounds",
                Latitude = 6.0329,
                Longitude = 80.2168,
                OperatingHours = "08:30 - 17:30",
                ContactNumber = "091-2234567",
                IsOpen = false
            });

        modelBuilder.Entity<ResourceTransaction>(entity =>
        {
            entity.HasKey(transaction => transaction.Id);
            entity.Property(transaction => transaction.TransactionType)
                .HasConversion<string>();
            entity.HasOne(transaction => transaction.InventoryItem)
                .WithMany()
                .HasForeignKey(transaction => transaction.InventoryItemId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Campaign>().HasData(
            new Campaign
            {
                Id = 1,
                Title = "Sri Lanka Flood Relief 2026",
                Description = "Emergency food, clean water, medical supplies and temporary shelter for flood-affected families.",
                TargetAmount = 2500000m,
                RaisedAmount = 750000m,
                StartDate = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc),
                EndDate = new DateTime(2026, 12, 31, 23, 59, 59, DateTimeKind.Utc),
                Status = "Active",
                CreatedBy = "National coordination seed",
                CreatedAt = new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc)
            },
            new Campaign
            {
                Id = 2,
                Title = "Hill Country Landslide Recovery",
                Description = "Shelter materials, logistics support and medical care for communities impacted by landslides.",
                TargetAmount = 1800000m,
                RaisedAmount = 420000m,
                StartDate = new DateTime(2026, 11, 10, 0, 0, 0, DateTimeKind.Utc),
                EndDate = new DateTime(2027, 1, 31, 23, 59, 59, DateTimeKind.Utc),
                Status = "Active",
                CreatedBy = "National coordination seed",
                CreatedAt = new DateTime(2026, 11, 10, 0, 0, 0, DateTimeKind.Utc)
            },
            new Campaign
            {
                Id = 3,
                Title = "Clean Water and Medical Access",
                Description = "Mobile medical outreach and clean water distribution for vulnerable communities.",
                TargetAmount = 1200000m,
                RaisedAmount = 300000m,
                StartDate = new DateTime(2026, 11, 15, 0, 0, 0, DateTimeKind.Utc),
                EndDate = new DateTime(2026, 12, 15, 23, 59, 59, DateTimeKind.Utc),
                Status = "Active",
                CreatedBy = "National coordination seed",
                CreatedAt = new DateTime(2026, 11, 15, 0, 0, 0, DateTimeKind.Utc)
            });
    }
}