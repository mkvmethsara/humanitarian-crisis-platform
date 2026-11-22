using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddPublicAlertsAndServiceCentres : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PublicAlerts",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Title = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Message = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Severity = table.Column<int>(type: "int", nullable: false),
                    Region = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SafetyGuidance = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    IsActive = table.Column<bool>(type: "bit", nullable: false),
                    CreatedBy = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PublicAlerts", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "ServiceCentres",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CentreType = table.Column<int>(type: "int", nullable: false),
                    Address = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Latitude = table.Column<double>(type: "float", nullable: false),
                    Longitude = table.Column<double>(type: "float", nullable: false),
                    OperatingHours = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ContactNumber = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    IsOpen = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ServiceCentres", x => x.Id);
                });

            migrationBuilder.InsertData(
                table: "PublicAlerts",
                columns: new[] { "Id", "CreatedAt", "CreatedBy", "ExpiresAt", "IsActive", "Message", "Region", "SafetyGuidance", "Severity", "Title" },
                values: new object[,]
                {
                    { new Guid("f6e3a900-1020-4b7d-9cb2-31e102000001"), new DateTime(2026, 11, 20, 6, 30, 0, 0, DateTimeKind.Utc), "National coordination seed", new DateTime(2099, 12, 31, 23, 59, 59, 0, DateTimeKind.Utc), true, "Heavy rainfall may cause river overflow around Kelaniya and Colombo suburbs. Avoid flooded roads and remain alert to local warnings.", "Kelani River basin, Colombo District", "Move to higher ground if water approaches.\nDo not walk or drive through moving flood water.\nKeep medicines, identity documents, chargers and water in a ready bag.\nListen to Disaster Management Centre instructions.\nIf trapped, call 119 or 911 and share your exact location.", 1, "Flood warning for low-lying areas near Kelani River" },
                    { new Guid("f6e3a900-1020-4b7d-9cb2-31e102000002"), new DateTime(2026, 11, 21, 5, 0, 0, 0, DateTimeKind.Utc), "National coordination seed", new DateTime(2099, 12, 31, 23, 59, 59, 0, DateTimeKind.Utc), true, "Saturated slopes may be unstable in Badulla and Nuwara Eliya districts. Avoid roads below steep embankments.", "Badulla and Nuwara Eliya Districts", "Leave the area immediately if you hear cracking earth or see moving debris.\nMove to designated shelters on stable ground.\nDo not return until local authorities declare it safe.\nKeep children and older people away from unstable slopes.", 2, "Landslide advisory for central hill areas" }
                });

            migrationBuilder.InsertData(
                table: "ServiceCentres",
                columns: new[] { "Id", "Address", "CentreType", "ContactNumber", "IsOpen", "Latitude", "Longitude", "Name", "OperatingHours" },
                values: new object[,]
                {
                    { new Guid("5c3b5102-1020-4b7d-9cb2-31e102000001"), "Colombo 10", 0, "011-2691111", true, 6.9184999999999999, 79.865099999999998, "National Hospital of Sri Lanka Medical Desk", "24 hours" },
                    { new Guid("5c3b5102-1020-4b7d-9cb2-31e102000002"), "Pettah Relief Centre, Colombo 11", 1, "011-2432000", true, 6.9344000000000001, 79.849999999999994, "Colombo District Food Distribution Hub", "08:00 - 18:00" },
                    { new Guid("5c3b5102-1020-4b7d-9cb2-31e102000003"), "Asgiriya Community Ground, Kandy", 2, "081-2221234", true, 7.2935999999999996, 80.641000000000005, "Kandy Safe Water Point", "07:00 - 20:00" },
                    { new Guid("5c3b5102-1020-4b7d-9cb2-31e102000004"), "Galle Municipal Grounds", 3, "091-2234567", false, 6.0328999999999997, 80.216800000000006, "Galle Accessibility and Transport Hub", "08:30 - 17:30" }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PublicAlerts");

            migrationBuilder.DropTable(
                name: "ServiceCentres");
        }
    }
}
