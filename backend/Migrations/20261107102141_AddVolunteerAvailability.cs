using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddVolunteerAvailability : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsAvailable",
                table: "Users",
                type: "bit",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "IsAvailable",
                table: "Users");
        }
    }
}
