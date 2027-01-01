using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class KeepCodeCountOnDelete : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_sign_in_attempts_users_UserId",
                table: "sign_in_attempts");

            migrationBuilder.AddForeignKey(
                name: "FK_sign_in_attempts_users_UserId",
                table: "sign_in_attempts",
                column: "UserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_sign_in_attempts_users_UserId",
                table: "sign_in_attempts");

            migrationBuilder.AddForeignKey(
                name: "FK_sign_in_attempts_users_UserId",
                table: "sign_in_attempts",
                column: "UserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
