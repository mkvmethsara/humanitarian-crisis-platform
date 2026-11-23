using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddOperationalZoneMapFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<double>(
                name: "CenterLatitude",
                table: "CrisisEvents",
                type: "float",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "CenterLongitude",
                table: "CrisisEvents",
                type: "float",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "RadiusKm",
                table: "CrisisEvents",
                type: "float",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CenterLatitude",
                table: "CrisisEvents");

            migrationBuilder.DropColumn(
                name: "CenterLongitude",
                table: "CrisisEvents");

            migrationBuilder.DropColumn(
                name: "RadiusKm",
                table: "CrisisEvents");
        }
    }
}
