using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Pickup.Data.Migrations
{
    /// <inheritdoc />
    public partial class PrivacyConsentAndAccountDeletion : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_invitations_users_CreatedByUserId",
                table: "invitations");

            migrationBuilder.DropForeignKey(
                name: "FK_night_rsvp_links_users_CreatedByUserId",
                table: "night_rsvp_links");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "GuardianConsentAt",
                table: "users",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsMinor",
                table: "users",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "PrivacyConsentAt",
                table: "users",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PrivacyPolicyVersion",
                table: "users",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "ProfileIsPublic",
                table: "users",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AlterColumn<Guid>(
                name: "CreatedByUserId",
                table: "night_rsvp_links",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AlterColumn<Guid>(
                name: "CreatedByUserId",
                table: "invitations",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AddForeignKey(
                name: "FK_invitations_users_CreatedByUserId",
                table: "invitations",
                column: "CreatedByUserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            migrationBuilder.AddForeignKey(
                name: "FK_night_rsvp_links_users_CreatedByUserId",
                table: "night_rsvp_links",
                column: "CreatedByUserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_invitations_users_CreatedByUserId",
                table: "invitations");

            migrationBuilder.DropForeignKey(
                name: "FK_night_rsvp_links_users_CreatedByUserId",
                table: "night_rsvp_links");

            migrationBuilder.DropColumn(
                name: "GuardianConsentAt",
                table: "users");

            migrationBuilder.DropColumn(
                name: "IsMinor",
                table: "users");

            migrationBuilder.DropColumn(
                name: "PrivacyConsentAt",
                table: "users");

            migrationBuilder.DropColumn(
                name: "PrivacyPolicyVersion",
                table: "users");

            migrationBuilder.DropColumn(
                name: "ProfileIsPublic",
                table: "users");

            migrationBuilder.AlterColumn<Guid>(
                name: "CreatedByUserId",
                table: "night_rsvp_links",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"),
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AlterColumn<Guid>(
                name: "CreatedByUserId",
                table: "invitations",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"),
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AddForeignKey(
                name: "FK_invitations_users_CreatedByUserId",
                table: "invitations",
                column: "CreatedByUserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_night_rsvp_links_users_CreatedByUserId",
                table: "night_rsvp_links",
                column: "CreatedByUserId",
                principalTable: "users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }
    }
}
