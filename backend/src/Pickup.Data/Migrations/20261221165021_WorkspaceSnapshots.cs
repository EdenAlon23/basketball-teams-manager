using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class WorkspaceSnapshots : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "UpdatedByName",
                table: "team_workspaces",
                type: "character varying(200)",
                maxLength: 200,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<Guid>(
                name: "UpdatedByUserId",
                table: "team_workspaces",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "team_workspace_snapshots",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OrganizationId = table.Column<Guid>(type: "uuid", nullable: false),
                    Version = table.Column<long>(type: "bigint", nullable: false),
                    Data = table.Column<string>(type: "jsonb", nullable: false),
                    SizeBytes = table.Column<int>(type: "integer", nullable: false),
                    SavedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    SavedByName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    TakenAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_team_workspace_snapshots", x => x.Id);
                    table.ForeignKey(
                        name: "FK_team_workspace_snapshots_organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "organizations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_team_workspaces_UpdatedByUserId",
                table: "team_workspaces",
                column: "UpdatedByUserId");

            migrationBuilder.CreateIndex(
                name: "IX_team_workspace_snapshots_OrganizationId_TakenAt",
                table: "team_workspace_snapshots",
                columns: new[] { "OrganizationId", "TakenAt" });

            migrationBuilder.AddForeignKey(
                name: "FK_team_workspaces_users_UpdatedByUserId",
                table: "team_workspaces",
                column: "UpdatedByUserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_team_workspaces_users_UpdatedByUserId",
                table: "team_workspaces");

            migrationBuilder.DropTable(
                name: "team_workspace_snapshots");

            migrationBuilder.DropIndex(
                name: "IX_team_workspaces_UpdatedByUserId",
                table: "team_workspaces");

            migrationBuilder.DropColumn(
                name: "UpdatedByName",
                table: "team_workspaces");

            migrationBuilder.DropColumn(
                name: "UpdatedByUserId",
                table: "team_workspaces");
        }
    }
}
