using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class SnapshotSavedByUser : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "SavedByUserId",
                table: "team_workspace_snapshots",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_team_workspace_snapshots_SavedByUserId",
                table: "team_workspace_snapshots",
                column: "SavedByUserId");

            migrationBuilder.AddForeignKey(
                name: "FK_team_workspace_snapshots_users_SavedByUserId",
                table: "team_workspace_snapshots",
                column: "SavedByUserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_team_workspace_snapshots_users_SavedByUserId",
                table: "team_workspace_snapshots");

            migrationBuilder.DropIndex(
                name: "IX_team_workspace_snapshots_SavedByUserId",
                table: "team_workspace_snapshots");

            migrationBuilder.DropColumn(
                name: "SavedByUserId",
                table: "team_workspace_snapshots");
        }
    }
}
