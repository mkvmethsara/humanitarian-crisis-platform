using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddVolunteerTaskActivity : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "AcceptedAt",
                table: "AssistanceRequests",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AssignmentStatus",
                table: "AssistanceRequests",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CompletedAt",
                table: "AssistanceRequests",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CompletionNotes",
                table: "AssistanceRequests",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "HoursLogged",
                table: "AssistanceRequests",
                type: "decimal(18,2)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AcceptedAt",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "AssignmentStatus",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "CompletedAt",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "CompletionNotes",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "HoursLogged",
                table: "AssistanceRequests");
        }
    }
}
