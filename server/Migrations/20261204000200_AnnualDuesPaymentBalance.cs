using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261204000200_AnnualDuesPaymentBalance")]
public sealed class AnnualDuesPaymentBalance : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.AddColumn<decimal>("AssessedAmount", "AnnualDuesPayments", type: "numeric", nullable: true);

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.DropColumn("AssessedAmount", "AnnualDuesPayments");
}
