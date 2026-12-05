using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261205000100_WhatsAppMembershipImageHeader")]
public sealed class WhatsAppMembershipImageHeader : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.AddColumn<bool>("UsesImageHeader", "CommunicationTemplates", type: "boolean", nullable: true);

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.DropColumn("UsesImageHeader", "CommunicationTemplates");
}
