using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddVolunteerSkillVerificationAvailability : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AvailableDays",
                table: "Volunteers",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AvailableShift",
                table: "Volunteers",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Certifications",
                table: "Volunteers",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsVerified",
                table: "Volunteers",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "VerifiedAt",
                table: "Volunteers",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "VerifiedBy",
                table: "Volunteers",
                type: "nvarchar(max)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AvailableDays",
                table: "Volunteers");

            migrationBuilder.DropColumn(
                name: "AvailableShift",
                table: "Volunteers");

            migrationBuilder.DropColumn(
                name: "Certifications",
                table: "Volunteers");

            migrationBuilder.DropColumn(
                name: "IsVerified",
                table: "Volunteers");

            migrationBuilder.DropColumn(
                name: "VerifiedAt",
                table: "Volunteers");

            migrationBuilder.DropColumn(
                name: "VerifiedBy",
                table: "Volunteers");
        }
    }
}
