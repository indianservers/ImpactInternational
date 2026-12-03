using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261203000000_RepairIciMembershipNumbers")]
public sealed class RepairIciMembershipNumbers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql(RepairSql);

    // Membership numbers may have been used externally and must not be reassigned on rollback.
    protected override void Down(MigrationBuilder migrationBuilder) { }

    public const string RepairSql = """
        ALTER SEQUENCE membership_numbers CACHE 1;
        LOCK TABLE "Memberships" IN SHARE ROW EXCLUSIVE MODE;
        DO $$
        DECLARE
            first_number bigint;
            last_number bigint;
            repair_count bigint;
        BEGIN
            SELECT greatest(
                coalesce((SELECT max(substr("Number", 5)::integer) FROM "Memberships"
                    WHERE "Number" ~ '^ICI-[0-9]{4}$'), 0),
                (SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END FROM membership_numbers)
            ) + 1 INTO first_number;

            SELECT count(*) INTO repair_count
            FROM "Memberships" m JOIN "Associations" a ON a."Id" = m."TenantId"
            WHERE a."Name" = 'Impact International'
              AND (m."Number" !~ '^ICI-[0-9]{4}$' OR m."Number" = 'ICI-0000');

            last_number := first_number + repair_count - 1;
            IF last_number > 9999 THEN
                RAISE EXCEPTION 'The four-digit ICI membership number range is exhausted';
            END IF;

            WITH repair AS (
                SELECT m."Id", first_number + row_number() OVER (ORDER BY m."JoinedAt", m."Number", m."Id") - 1 AS number
                FROM "Memberships" m JOIN "Associations" a ON a."Id" = m."TenantId"
                WHERE a."Name" = 'Impact International'
                  AND (m."Number" !~ '^ICI-[0-9]{4}$' OR m."Number" = 'ICI-0000')
            )
            UPDATE "Memberships" m
            SET "Number" = 'ICI-' || lpad(repair.number::text, 4, '0'),
                "UpdatedAt" = now(), "Version" = m."Version" + 1
            FROM repair WHERE repair."Id" = m."Id";

            EXECUTE format('ALTER SEQUENCE membership_numbers RESTART WITH %s', last_number + 1);
        END $$;
        """;
}
