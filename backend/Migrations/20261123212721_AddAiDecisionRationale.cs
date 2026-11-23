using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddAiDecisionRationale : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Rationale",
                table: "AiDecisionAuditLogs",
                type: "nvarchar(max)",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Rationale",
                table: "AiDecisionAuditLogs");
        }
    }
}
