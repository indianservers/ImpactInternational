using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261205000000_WhatsAppMembershipCampaign")]
public sealed class WhatsAppMembershipCampaign : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>("RegionName", "CommunicationRecipients", type: "text", nullable: true);
        migrationBuilder.AddColumn<string>("MembershipStatus", "CommunicationRecipients", type: "text", nullable: true);
        migrationBuilder.AddColumn<bool>("UsesNamedParameters", "CommunicationTemplates", type: "boolean", nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn("RegionName", "CommunicationRecipients");
        migrationBuilder.DropColumn("MembershipStatus", "CommunicationRecipients");
        migrationBuilder.DropColumn("UsesNamedParameters", "CommunicationTemplates");
    }
}
