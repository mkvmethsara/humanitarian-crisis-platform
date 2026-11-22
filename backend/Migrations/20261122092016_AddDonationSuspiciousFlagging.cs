using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddDonationSuspiciousFlagging : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "FlagReason",
                table: "Expenditures",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsFlagged",
                table: "Expenditures",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "ReviewNotes",
                table: "Expenditures",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReviewStatus",
                table: "Expenditures",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "None");

            migrationBuilder.AddColumn<DateTime>(
                name: "ReviewedAt",
                table: "Expenditures",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReviewedBy",
                table: "Expenditures",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "FlagReason",
                table: "Donations",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsFlagged",
                table: "Donations",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "ReviewNotes",
                table: "Donations",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReviewStatus",
                table: "Donations",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "None");

            migrationBuilder.AddColumn<DateTime>(
                name: "ReviewedAt",
                table: "Donations",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReviewedBy",
                table: "Donations",
                type: "nvarchar(max)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "FlagReason",
                table: "Expenditures");

            migrationBuilder.DropColumn(
                name: "IsFlagged",
                table: "Expenditures");

            migrationBuilder.DropColumn(
                name: "ReviewNotes",
                table: "Expenditures");

            migrationBuilder.DropColumn(
                name: "ReviewStatus",
                table: "Expenditures");

            migrationBuilder.DropColumn(
                name: "ReviewedAt",
                table: "Expenditures");

            migrationBuilder.DropColumn(
                name: "ReviewedBy",
                table: "Expenditures");

            migrationBuilder.DropColumn(
                name: "FlagReason",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "IsFlagged",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "ReviewNotes",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "ReviewStatus",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "ReviewedAt",
                table: "Donations");

            migrationBuilder.DropColumn(
                name: "ReviewedBy",
                table: "Donations");
        }
    }
}
