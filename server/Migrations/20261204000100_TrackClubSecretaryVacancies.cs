using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261204000100_TrackClubSecretaryVacancies")]
public sealed class TrackClubSecretaryVacancies : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        WITH offices AS (
            SELECT DISTINCT ON (p."TenantId", p."LevelId") p."Id", p."TenantId"
            FROM "OfficerPositions" p
            JOIN "Levels" l ON l."Id" = p."LevelId" AND l."TenantId" = p."TenantId"
            WHERE l."IsClub" AND p."Active" AND lower(trim(p."Title")) IN ('club secretary', 'secretary')
            ORDER BY p."TenantId", p."LevelId", (lower(trim(p."Title")) = 'club secretary') DESC, p."Id"
        )
        UPDATE "OfficerPositions" p
        SET "Mandatory" = true, "GrantRoleId" = coalesce(p."GrantRoleId", r."Id"),
            "Version" = p."Version" + 1
        FROM offices o
        LEFT JOIN "Roles" r ON r."TenantId" = o."TenantId" AND r."Name" = 'Club Secretary'
        WHERE p."Id" = o."Id" AND (NOT p."Mandatory" OR (p."GrantRoleId" IS NULL AND r."Id" IS NOT NULL));
        """);

    protected override void Down(MigrationBuilder migrationBuilder) { }
}
