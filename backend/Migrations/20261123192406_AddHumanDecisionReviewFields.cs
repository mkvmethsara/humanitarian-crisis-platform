using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddHumanDecisionReviewFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "DecidedAt",
                table: "AiDecisionAuditLogs",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DecidedBy",
                table: "AiDecisionAuditLogs",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DecisionNotes",
                table: "AiDecisionAuditLogs",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "FinalDecisionValue",
                table: "AiDecisionAuditLogs",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "HumanDecision",
                table: "AiDecisionAuditLogs",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "Pending");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DecidedAt",
                table: "AiDecisionAuditLogs");

            migrationBuilder.DropColumn(
                name: "DecidedBy",
                table: "AiDecisionAuditLogs");

            migrationBuilder.DropColumn(
                name: "DecisionNotes",
                table: "AiDecisionAuditLogs");

            migrationBuilder.DropColumn(
                name: "FinalDecisionValue",
                table: "AiDecisionAuditLogs");

            migrationBuilder.DropColumn(
                name: "HumanDecision",
                table: "AiDecisionAuditLogs");
        }
    }
}
