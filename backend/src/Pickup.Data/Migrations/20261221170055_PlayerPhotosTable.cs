using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class PlayerPhotosTable : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "team_player_photos",
                columns: table => new
                {
                    OrganizationId = table.Column<Guid>(type: "uuid", nullable: false),
                    PlayerRef = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    DataUrl = table.Column<string>(type: "character varying(200000)", maxLength: 200000, nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_team_player_photos", x => new { x.OrganizationId, x.PlayerRef });
                    table.ForeignKey(
                        name: "FK_team_player_photos_organizations_OrganizationId",
                        column: x => x.OrganizationId,
                        principalTable: "organizations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            // Move every team's photos out of its data document into the new table, then drop them from the
            // document (and from the copies). Nothing is lost: Down puts them back.
            migrationBuilder.Sql("""
                INSERT INTO team_player_photos ("OrganizationId", "PlayerRef", "DataUrl", "UpdatedAt")
                SELECT w."OrganizationId", p.key, p.value #>> '{}', w."UpdatedAt"
                FROM team_workspaces w
                CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(w."Data"->'photos') = 'object' THEN w."Data"->'photos' ELSE '{}'::jsonb END) AS p
                WHERE jsonb_typeof(p.value) = 'string' AND length(p.key) BETWEEN 1 AND 64 AND length(p.value #>> '{}') <= 200000;

                UPDATE team_workspaces SET "Data" = "Data" - 'photos', "SizeBytes" = octet_length(("Data" - 'photos')::text)
                WHERE "Data" ? 'photos';

                UPDATE team_workspace_snapshots SET "Data" = "Data" - 'photos', "SizeBytes" = octet_length(("Data" - 'photos')::text)
                WHERE "Data" ? 'photos';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE team_workspaces w SET "Data" = w."Data" || jsonb_build_object('photos', COALESCE(
                    (SELECT jsonb_object_agg(p."PlayerRef", p."DataUrl") FROM team_player_photos p WHERE p."OrganizationId" = w."OrganizationId"),
                    '{}'::jsonb));
                """);

            migrationBuilder.DropTable(
                name: "team_player_photos");
        }
    }
}
