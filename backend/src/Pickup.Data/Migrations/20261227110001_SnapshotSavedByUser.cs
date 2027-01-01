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

            // The copies made so far hold a name and nothing that proves whose it is, so it could never be erased for
            // the right person when an account is deleted. Clear it once here; the copies themselves are not touched.
            migrationBuilder.Sql("""UPDATE team_workspace_snapshots SET "SavedByName" = '' WHERE "SavedByUserId" IS NULL;""");

            // The same for team data whose last editor has already deleted the account: the id is gone, the name stayed.
            migrationBuilder.Sql("""UPDATE team_workspaces SET "UpdatedByName" = '' WHERE "UpdatedByUserId" IS NULL;""");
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
