using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddPartnerOrganizationCoordination : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "AssignedPartnerId",
                table: "AssistanceRequests",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "PartnerOrganizations",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    OrganizationType = table.Column<int>(type: "int", nullable: false),
                    ContactPerson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ContactEmail = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ContactPhone = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    OperationalArea = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Capabilities = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    IsActive = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PartnerOrganizations", x => x.Id);
                });

            migrationBuilder.InsertData(
                table: "PartnerOrganizations",
                columns: new[] { "Id", "Capabilities", "ContactEmail", "ContactPerson", "ContactPhone", "CreatedAt", "IsActive", "Name", "OperationalArea", "OrganizationType" },
                values: new object[,]
                {
                    { new Guid("940b0eb9-2dc3-4ba7-83e4-d70d81000001"), "Emergency response, first aid, relief distribution, shelter support", "info@redcross.lk", "National Disaster Response Desk", "+94 11 269 1095", new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), true, "Sri Lanka Red Cross Society", "Island-wide", 0 },
                    { new Guid("940b0eb9-2dc3-4ba7-83e4-d70d81000002"), "Disaster coordination, early warning, emergency operations, evacuation support", "eoc@dmc.gov.lk", "Emergency Operations Centre", "+94 11 213 6136", new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), true, "Disaster Management Centre", "Island-wide", 1 },
                    { new Guid("940b0eb9-2dc3-4ba7-83e4-d70d81000003"), "Community mobilisation, food and non-food relief, local recovery support", "relief@sarvodaya.org", "Relief Coordination Desk", "+94 11 265 5255", new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), true, "Sarvodaya Shramadana Movement", "Island-wide, with district community networks", 0 },
                    { new Guid("940b0eb9-2dc3-4ba7-83e4-d70d81000004"), "Medical volunteer coordination, clinical advice, emergency health referrals", "slma@slma.lk", "Medical Relief Coordination Desk", "+94 11 269 3324", new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), true, "Sri Lanka Medical Association Relief Coordination", "Island-wide", 2 }
                });

            migrationBuilder.CreateIndex(
                name: "IX_AssistanceRequests_AssignedPartnerId",
                table: "AssistanceRequests",
                column: "AssignedPartnerId");

            migrationBuilder.AddForeignKey(
                name: "FK_AssistanceRequests_PartnerOrganizations_AssignedPartnerId",
                table: "AssistanceRequests",
                column: "AssignedPartnerId",
                principalTable: "PartnerOrganizations",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_AssistanceRequests_PartnerOrganizations_AssignedPartnerId",
                table: "AssistanceRequests");

            migrationBuilder.DropTable(
                name: "PartnerOrganizations");

            migrationBuilder.DropIndex(
                name: "IX_AssistanceRequests_AssignedPartnerId",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "AssignedPartnerId",
                table: "AssistanceRequests");
        }
    }
}
