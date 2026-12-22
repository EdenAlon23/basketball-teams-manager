using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class MirrorPlayersAndClubs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_clubs_OrganizationId_Name",
                table: "clubs");

            migrationBuilder.AlterColumn<string>(
                name: "Nickname",
                table: "players",
                type: "character varying(60)",
                maxLength: 60,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(30)",
                oldMaxLength: 30);

            migrationBuilder.AddColumn<string>(
                name: "AppRef",
                table: "players",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "RemovedAt",
                table: "players",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AppRef",
                table: "clubs",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "RemovedAt",
                table: "clubs",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_players_OrganizationId_AppRef",
                table: "players",
                columns: new[] { "OrganizationId", "AppRef" },
                unique: true,
                filter: "\"AppRef\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_clubs_OrganizationId_AppRef",
                table: "clubs",
                columns: new[] { "OrganizationId", "AppRef" },
                unique: true,
                filter: "\"AppRef\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_clubs_OrganizationId_Name",
                table: "clubs",
                columns: new[] { "OrganizationId", "Name" },
                unique: true,
                filter: "\"RemovedAt\" IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_players_OrganizationId_AppRef",
                table: "players");

            migrationBuilder.DropIndex(
                name: "IX_clubs_OrganizationId_AppRef",
                table: "clubs");

            migrationBuilder.DropIndex(
                name: "IX_clubs_OrganizationId_Name",
                table: "clubs");

            migrationBuilder.DropColumn(
                name: "AppRef",
                table: "players");

            migrationBuilder.DropColumn(
                name: "RemovedAt",
                table: "players");

            migrationBuilder.DropColumn(
                name: "AppRef",
                table: "clubs");

            migrationBuilder.DropColumn(
                name: "RemovedAt",
                table: "clubs");

            migrationBuilder.AlterColumn<string>(
                name: "Nickname",
                table: "players",
                type: "character varying(30)",
                maxLength: 30,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(60)",
                oldMaxLength: 60);

            migrationBuilder.CreateIndex(
                name: "IX_clubs_OrganizationId_Name",
                table: "clubs",
                columns: new[] { "OrganizationId", "Name" },
                unique: true);
        }
    }
}
