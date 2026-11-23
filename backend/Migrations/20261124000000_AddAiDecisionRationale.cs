using HumanitarianPlatform.API.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations;

[DbContext(typeof(ApplicationDbContext))]
[Migration("20261124000000_AddAiDecisionRationale")]
public partial class AddAiDecisionRationale : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "Rationale",
            table: "AiDecisionAuditLogs",
            type: "nvarchar(max)",
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(
            name: "Rationale",
            table: "AiDecisionAuditLogs");
    }
}
