using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddAiRequestClassificationAndAnomalyFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AnomalyReason",
                table: "AssistanceRequests",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "Confidence",
                table: "AssistanceRequests",
                type: "float",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<bool>(
                name: "IsSuspicious",
                table: "AssistanceRequests",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "PredictedCategory",
                table: "AssistanceRequests",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "PriorityScore",
                table: "AssistanceRequests",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "Rationale",
                table: "AssistanceRequests",
                type: "nvarchar(max)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AnomalyReason",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "Confidence",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "IsSuspicious",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "PredictedCategory",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "PriorityScore",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "Rationale",
                table: "AssistanceRequests");
        }
    }
}
