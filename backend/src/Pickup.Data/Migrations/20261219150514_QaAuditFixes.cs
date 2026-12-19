using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class QaAuditFixes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // night_rsvp_links gets a concurrency token from Postgres' own xmin system column: nothing to add.

            migrationBuilder.CreateTable(
                name: "member_removals",
                columns: table => new
                {
                    OrganizationId = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    RemovedByUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    RemovedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_member_removals", x => new { x.OrganizationId, x.UserId });
                    table.ForeignKey(
                        name: "FK_member_removals_organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "organizations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_member_removals_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_memberships_OrganizationId_PlayerRef",
                table: "memberships",
                columns: new[] { "OrganizationId", "PlayerRef" },
                unique: true,
                filter: "\"PlayerApproved\" AND \"PlayerRef\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_member_removals_UserId",
                table: "member_removals",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "member_removals");

            migrationBuilder.DropIndex(
                name: "IX_memberships_OrganizationId_PlayerRef",
                table: "memberships");
        }
    }
}
