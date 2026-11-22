using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddDonorCampaignsAndExpenditures : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "AllocatedAmount",
                table: "Donations",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AllocatedTargetName",
                table: "Donations",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AllocatedTargetType",
                table: "Donations",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "CampaignId",
                table: "Donations",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Category",
                table: "Donations",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<Guid>(
                name: "DonorUserId",
                table: "Donations",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "Campaigns",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    Title = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Description = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CrisisEventId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    TargetAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    RaisedAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    StartDate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    EndDate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CreatedBy = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Campaigns", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Campaigns_CrisisEvents_CrisisEventId",
                        column: x => x.CrisisEventId,
                        principalTable: "CrisisEvents",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "Expenditures",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    CampaignId = table.Column<int>(type: "int", nullable: false),
                    Category = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Amount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Description = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    RecipientOrVendor = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    RecordedBy = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    SpentAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Expenditures", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Expenditures_Campaigns_CampaignId",
                        column: x => x.CampaignId,
                        principalTable: "Campaigns",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.InsertData(
                table: "Campaigns",
                columns: new[] { "Id", "CreatedAt", "CreatedBy", "CrisisEventId", "Description", "EndDate", "RaisedAmount", "StartDate", "Status", "TargetAmount", "Title" },
                values: new object[,]
                {
                    { 1, new DateTime(2026, 11, 1, 0, 0, 0, 0, DateTimeKind.Utc), "National coordination seed", null, "Emergency food, clean water, medical supplies and temporary shelter for flood-affected families.", new DateTime(2026, 12, 31, 23, 59, 59, 0, DateTimeKind.Utc), 750000m, new DateTime(2026, 11, 1, 0, 0, 0, 0, DateTimeKind.Utc), "Active", 2500000m, "Sri Lanka Flood Relief 2026" },
                    { 2, new DateTime(2026, 11, 10, 0, 0, 0, 0, DateTimeKind.Utc), "National coordination seed", null, "Shelter materials, logistics support and medical care for communities impacted by landslides.", new DateTime(2027, 1, 31, 23, 59, 59, 0, DateTimeKind.Utc), 420000m, new DateTime(2026, 11, 10, 0, 0, 0, 0, DateTimeKind.Utc), "Active", 1800000m, "Hill Country Landslide Recovery" },
                    { 3, new DateTime(2026, 11, 15, 0, 0, 0, 0, DateTimeKind.Utc), "National coordination seed", null, "Mobile medical outreach and clean water distribution for vulnerable communities.", new DateTime(2026, 12, 15, 23, 59, 59, 0, DateTimeKind.Utc), 300000m, new DateTime(2026, 11, 15, 0, 0, 0, 0, DateTimeKind.Utc), "Active", 1200000m, "Clean Water and Medical Access" }
                });

            migrationBuilder.InsertData(
                table: "Roles",
                columns: new[] { "Id", "ConcurrencyStamp", "Name", "NormalizedName" },
                values: new object[] { new Guid("d6fbbd28-cd40-4f4e-9af0-2a7af6a00005"), "d6fbbd28-cd40-4f4e-9af0-2a7af6a10005", "Donor", "DONOR" });

            migrationBuilder.CreateIndex(
                name: "IX_Donations_CampaignId",
                table: "Donations",
                column: "CampaignId");

            migrationBuilder.CreateIndex(
                name: "IX_Donations_DonorUserId",
                table: "Donations",
                column: "DonorUserId");

            migrationBuilder.CreateIndex(
                name: "IX_Campaigns_CrisisEventId",
                table: "Campaigns",
                column: "CrisisEventId");

            migrationBuilder.CreateIndex(
                name: "IX_Expenditures_CampaignId",
                table: "Expenditures",
                column: "CampaignId");

            migrationBuilder.AddForeignKey(
                name: "FK_Donations_Campaigns_CampaignId",
                table: "Donations",
                column: "CampaignId",
                principalTable: "Campaigns",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_Donations_Users_DonorUserId",
                table: "Donations",
                column: "DonorUserId",
                principalTable: "Users",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Donations_Campaigns_CampaignId",
                table: "Donations");

            migrationBuilder.DropForeignKey(
                name: "FK_Donations_Users_DonorUserId",
                table: "Donations");

            migrationBuilder.DropTable(
                name: "Expenditures");

            migrationBuilder.DropTable(
                name: "Campaigns");

            migrationBuilder.DropIndex(
                name: "IX_Donations_CampaignId",
                table: "Donations");

            migrationBuilder.DropIndex(
                name: "IX_Donations_DonorUserId",
                table: "Donations");

            migrationBuilder.DeleteData(
                table: "Roles",
                keyColumn: "Id",
                keyValue: new Guid("d6fbbd28-cd40-4f4e-9af0-2a7af6a00005"));

            migrationBuilder.DropColumn(
                name: "AllocatedAmount",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "AllocatedTargetName",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "AllocatedTargetType",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "CampaignId",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "Category",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "DonorUserId",
                table: "Donations");
        }
    }
}
