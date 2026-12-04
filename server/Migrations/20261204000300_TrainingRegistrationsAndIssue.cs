using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Clubs.Api.Migrations;

[DbContext(typeof(Db))]
[Migration("20261204000300_TrainingRegistrationsAndIssue")]
public sealed class TrainingRegistrationsAndIssue : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            INSERT INTO "Permissions" ("Id") VALUES ('communications.member-announcements') ON CONFLICT DO NOTHING;
            """);
        migrationBuilder.AddColumn<byte[]>("IssuedPdf", "MemberCertifications", type: "bytea", nullable: true);
        migrationBuilder.CreateTable("TrainingRegistrations", table => new
        {
            Id = table.Column<Guid>(type: "uuid", nullable: false),
            TenantId = table.Column<Guid>(type: "uuid", nullable: false),
            PersonId = table.Column<Guid>(type: "uuid", nullable: false),
            ProgramId = table.Column<Guid>(type: "uuid", nullable: false),
            Name = table.Column<string>(type: "text", nullable: false),
            Email = table.Column<string>(type: "text", nullable: false),
            Phone = table.Column<string>(type: "text", nullable: false),
            RegisteredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
        }, constraints: table =>
        {
            table.PrimaryKey("PK_TrainingRegistrations", x => x.Id);
            table.UniqueConstraint("AK_TrainingRegistrations_TenantId_Id", x => new { x.TenantId, x.Id });
            table.ForeignKey("FK_TrainingRegistrations_Associations_TenantId", x => x.TenantId, "Associations", "Id", onDelete: ReferentialAction.Restrict);
            table.ForeignKey("FK_TrainingRegistrations_Persons_PersonId", x => x.PersonId, "Persons", "Id", onDelete: ReferentialAction.Restrict);
            table.ForeignKey("FK_TrainingRegistrations_TrainingPrograms_TenantId_ProgramId",
                x => new { x.TenantId, x.ProgramId }, "TrainingPrograms", new[] { "TenantId", "Id" }, onDelete: ReferentialAction.Restrict);
        });
        migrationBuilder.CreateIndex("IX_TrainingRegistrations_TenantId_PersonId_ProgramId", "TrainingRegistrations", new[] { "TenantId", "PersonId", "ProgramId" }, unique: true);
        migrationBuilder.CreateIndex("IX_TrainingRegistrations_PersonId", "TrainingRegistrations", "PersonId");
        migrationBuilder.CreateIndex("IX_TrainingRegistrations_TenantId_ProgramId", "TrainingRegistrations", new[] { "TenantId", "ProgramId" });
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("TrainingRegistrations");
        migrationBuilder.DropColumn("IssuedPdf", "MemberCertifications");
    }
}
