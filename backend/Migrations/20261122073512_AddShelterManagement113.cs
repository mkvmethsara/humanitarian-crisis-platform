using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddShelterManagement113 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Facilities",
                table: "Shelters",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "HasMedicalSupport",
                table: "Shelters",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "IsActive",
                table: "Shelters",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "IsFamilyFriendly",
                table: "Shelters",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "IsWheelchairAccessible",
                table: "Shelters",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "ServiceAvailability",
                table: "Shelters",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateTable(
                name: "ShelterAllocations",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    ShelterId = table.Column<int>(type: "int", nullable: false),
                    AssistanceRequestId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    HouseholdName = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    PeopleCount = table.Column<int>(type: "int", nullable: false),
                    SpecialNeeds = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    AllocatedBy = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    AllocatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    CheckedOutAt = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ShelterAllocations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ShelterAllocations_AssistanceRequests_AssistanceRequestId",
                        column: x => x.AssistanceRequestId,
                        principalTable: "AssistanceRequests",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_ShelterAllocations_Shelters_ShelterId",
                        column: x => x.ShelterId,
                        principalTable: "Shelters",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ShelterSupplyRequests",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    ShelterId = table.Column<int>(type: "int", nullable: false),
                    ResourceCategory = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    QuantityNeeded = table.Column<int>(type: "int", nullable: false),
                    Urgency = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Notes = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    RequestedBy = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ShelterSupplyRequests", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ShelterSupplyRequests_Shelters_ShelterId",
                        column: x => x.ShelterId,
                        principalTable: "Shelters",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ShelterAllocations_AssistanceRequestId",
                table: "ShelterAllocations",
                column: "AssistanceRequestId");

            migrationBuilder.CreateIndex(
                name: "IX_ShelterAllocations_ShelterId",
                table: "ShelterAllocations",
                column: "ShelterId");

            migrationBuilder.CreateIndex(
                name: "IX_ShelterSupplyRequests_ShelterId",
                table: "ShelterSupplyRequests",
                column: "ShelterId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ShelterAllocations");

            migrationBuilder.DropTable(
                name: "ShelterSupplyRequests");

            migrationBuilder.DropColumn(
                name: "Facilities",
                table: "Shelters");

            migrationBuilder.DropColumn(
                name: "HasMedicalSupport",
                table: "Shelters");

            migrationBuilder.DropColumn(
                name: "IsActive",
                table: "Shelters");

            migrationBuilder.DropColumn(
                name: "IsFamilyFriendly",
                table: "Shelters");

            migrationBuilder.DropColumn(
                name: "IsWheelchairAccessible",
                table: "Shelters");

            migrationBuilder.DropColumn(
                name: "ServiceAvailability",
                table: "Shelters");
        }
    }
}
