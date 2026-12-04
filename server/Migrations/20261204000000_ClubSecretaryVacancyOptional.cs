using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261204000000_ClubSecretaryVacancyOptional")]
public sealed class ClubSecretaryVacancyOptional : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        UPDATE "OfficerPositions" p
        SET "Mandatory" = false, "Version" = p."Version" + 1
        FROM "Levels" l
        WHERE p."TenantId" = l."TenantId" AND p."LevelId" = l."Id"
            AND l."IsClub" AND lower(trim(p."Title")) IN ('secretary', 'club secretary') AND p."Mandatory";
        UPDATE "OfficerPositions" p
        SET "MaximumHolders" = null, "Version" = p."Version" + 1
        FROM "Levels" l
        WHERE p."TenantId" = l."TenantId" AND p."LevelId" = l."Id"
            AND l."Name" = 'National' AND p."Title" IN ('National Vice President', 'National Director')
            AND p."MaximumHolders" IS NOT NULL;
        """);

    protected override void Down(MigrationBuilder migrationBuilder) { }
}
