using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261205000300_WhatsAppConsentPhone")]
public sealed class WhatsAppConsentPhone : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>("WhatsAppConsentPhoneHash", "CommunicationPreferences", type: "text", nullable: true);
        migrationBuilder.AddColumn<Guid>("WhatsAppConsentTenantId", "CommunicationPreferences", type: "uuid", nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn("WhatsAppConsentPhoneHash", "CommunicationPreferences");
        migrationBuilder.DropColumn("WhatsAppConsentTenantId", "CommunicationPreferences");
    }
}
