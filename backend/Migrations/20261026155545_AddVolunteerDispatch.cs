using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HumanitarianPlatform.API.Migrations
{
    /// <inheritdoc />
    public partial class AddVolunteerDispatch : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "VolunteerId",
                table: "AssistanceRequests",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_AssistanceRequests_VolunteerId",
                table: "AssistanceRequests",
                column: "VolunteerId");

            migrationBuilder.AddForeignKey(
                name: "FK_AssistanceRequests_Users_VolunteerId",
                table: "AssistanceRequests",
                column: "VolunteerId",
                principalTable: "Users",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_AssistanceRequests_Users_VolunteerId",
                table: "AssistanceRequests");

            migrationBuilder.DropIndex(
                name: "IX_AssistanceRequests_VolunteerId",
                table: "AssistanceRequests");

            migrationBuilder.DropColumn(
                name: "VolunteerId",
                table: "AssistanceRequests");
        }
    }
}
