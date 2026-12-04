using Microsoft.EntityFrameworkCore;
using static Clubs.Access;
namespace Clubs;

public class PortalParticipant : ITenantRecord
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid PersonId { get; set; }
    public DateTimeOffset JoinedAt { get; set; } = DateTimeOffset.UtcNow;
}
public class TrainingRegistration : ITenantRecord
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid PersonId { get; set; }
    public Guid ProgramId { get; set; }
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string Phone { get; set; } = "";
    public DateTimeOffset RegisteredAt { get; set; } = DateTimeOffset.UtcNow;
}
public record PortalPersonInput(string Name, string Email, string Phone = "");
public record TrainingRegistrationInput(Guid ProgramId, string Name, string Phone);
public record CertificationVerificationInput(long Version);
public partial class Db
{
    public DbSet<PortalParticipant> PortalParticipants => Set<PortalParticipant>();
    public DbSet<TrainingRegistration> TrainingRegistrations => Set<TrainingRegistration>();
    void ConfigurePortalParticipants(ModelBuilder b)
    {
        b.Entity<TrainingRegistration>().HasIndex(r => new { r.TenantId, r.PersonId, r.ProgramId }).IsUnique();
        b.Entity<TrainingRegistration>().HasOne<Person>().WithMany().HasForeignKey(r => r.PersonId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<TrainingRegistration>().HasOne<TrainingProgram>().WithMany()
            .HasForeignKey(r => new { r.TenantId, r.ProgramId }).HasPrincipalKey(p => new { p.TenantId, p.Id }).OnDelete(DeleteBehavior.Restrict);
        b.Entity<PortalParticipant>().HasIndex(p => new { p.TenantId, p.PersonId }).IsUnique();
        b.Entity<PortalParticipant>().HasOne<Person>().WithMany().HasForeignKey(p => p.PersonId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<PortalParticipant>().HasOne<Tenant>().WithMany().HasForeignKey(p => p.TenantId).OnDelete(DeleteBehavior.Restrict);
    }
}
public static class PortalParticipants
{
    public static async Task<Guid> Tenant(Access a)
    {
        var id = await a.Db.Tenants.Where(t => t.Name == ImpactSetup.Name).Select(t => t.Id).SingleAsync();
        Check(a.BoundTenant == null || a.BoundTenant == id, "Portal unavailable on this domain.", 404);
        return id;
    }
    public static async Task<Assignment> Reviewer(Access a, bool issue = false)
    {
        var user = await a.User();
        var w = await a.Workspace("organization.view");
        var role = await IciPolicy.Role(a, w);
        Check(w.TenantId == await Tenant(a) && (user.PlatformAdmin || role == "National President"
            || !issue && IciPolicy.AssociationMemberReaders.Contains(role)), "Certification register access is restricted.", 403);
        return w;
    }
    static async Task<Person> Enroll(Access a, Guid tenant, string name, string email, Guid? userId, string phone = "")
    {
        var normalizedPhone = MembershipService.Normalize(phone, "Phone");
        var person = userId == null ? null : await a.Db.Persons.SingleOrDefaultAsync(p => p.UserId == userId);
        if (person == null)
        {
            var matches = await a.Db.Persons.Where(p => p.Contacts.Any(c => c.Kind == "Email" && c.Value.ToLower() == email)).Take(2).ToListAsync();
            Check(matches.Count < 2, "Multiple profiles use this email. Resolve the duplicate profiles before enrolling.", 409);
            person = matches.SingleOrDefault();
            Check(person == null || person.UserId == null || person.UserId == userId, "Email is already associated with another profile.", 409);
        }
        if (person != null)
            Check(!await a.Db.PersonContacts.AnyAsync(c => c.Kind == "Email" && c.Value.ToLower() == email
                && c.PersonId != person.Id), "This email is associated with multiple profiles. Contact support to reconcile your details.", 409);
        if (normalizedPhone != "")
        {
            var alternatePhone = normalizedPhone.Length == 12 && normalizedPhone.StartsWith("91")
                ? normalizedPhone[2..] : normalizedPhone.Length == 10 ? "91" + normalizedPhone : normalizedPhone;
            // A mobile number can corroborate an email match but cannot claim another account.
            Check(!await a.Db.PersonContacts.AnyAsync(c => (c.Kind == "Mobile" || c.Kind == "Phone")
                && (c.NormalizedValue == normalizedPhone || c.NormalizedValue == alternatePhone) && (person == null || c.PersonId != person.Id)),
                "This mobile number belongs to another profile. Contact support to reconcile your details.", 409);
        }
        if (person == null)
        {
            person = new() { LegalName = name, DisplayName = name, SearchName = name.ToUpperInvariant(), UserId = userId };
            person.Contacts.Add(new() { Kind = "Email", Label = "Personal", Value = email, NormalizedValue = email, Verified = userId != null });
            a.Db.Persons.Add(person);
        }
        else if (userId != null && person.UserId == null) { person.UserId = userId; person.Version++; }
        if (normalizedPhone != "" && !await a.Db.PersonContacts.AnyAsync(c => c.PersonId == person.Id
            && (c.Kind == "Mobile" || c.Kind == "Phone") && c.NormalizedValue == normalizedPhone))
            a.Db.PersonContacts.Add(new() { PersonId = person.Id, Kind = "Phone", Label = "Personal", Value = phone, NormalizedValue = normalizedPhone });
        if (!await a.Db.PortalParticipants.AnyAsync(p => p.TenantId == tenant && p.PersonId == person.Id))
            a.Db.PortalParticipants.Add(new() { TenantId = tenant, PersonId = person.Id });
        return person;
    }
    static bool ValidPhone(string? phone) => phone is { Length: <= 32 } &&
        System.Text.RegularExpressions.Regex.IsMatch(phone.Trim(), @"^\+?[0-9 ()-]+$") &&
        MembershipService.Normalize(phone, "Phone").Length is >= 6 and <= 15;

    public static void MapPortalParticipants(this RouteGroupBuilder api)
    {
        api.MapGet("/portal/me", async (Access a) => {
            var u = await a.User(); var tenant = await Tenant(a);
            var p = await a.Db.Persons.Where(p => p.UserId == u.Id).Select(p => new { p.Id, p.DisplayName }).SingleOrDefaultAsync();
            return Results.Ok(new { person = p, u.Name, u.Email, u.Phone, enrolled = p != null && await a.Db.PortalParticipants.AnyAsync(x => x.TenantId == tenant && x.PersonId == p.Id), clubMember = p != null && await a.Db.Memberships.AnyAsync(m => m.PersonId == p.Id && m.TenantId == tenant && m.Status == "Active") });
        });
        api.MapPost("/portal/enroll", async (Access a) => {
            var u = await a.User(); var tenant = await Tenant(a);
            Check(u.Verified, "Verify your email before claiming certificates.", 403);
            await using var tx = await a.Db.Database.BeginTransactionAsync();
            await a.Db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtext({tenant.ToString()}))");
            var p = await Enroll(a, tenant, u.Name, u.Email, u.Id);
            a.Db.Audits.Add(new() { TenantId = tenant, ActorId = u.Id, Action = "portal.enroll", Resource = p.Id.ToString() });
            await a.Db.SaveChangesAsync(); await tx.CommitAsync(); return Results.Ok(new { p.Id });
        });
        api.MapGet("/portal/registrations", async (Access a) => {
            var u = await a.User();
            var tenant = await Tenant(a);
            return await (from registration in a.Db.TrainingRegistrations
                join person in a.Db.Persons on registration.PersonId equals person.Id
                where registration.TenantId == tenant && person.UserId == u.Id
                select registration.ProgramId).ToListAsync();
        });
        api.MapPost("/portal/registrations", async (TrainingRegistrationInput i, Access a) => {
            var u = await a.User();
            Check(u.Verified, "Verify your email before registering for a program.", 403);
            var tenant = await Tenant(a);
            Check(i.Name?.Trim().Length is >= 2 and <= 150 && ValidPhone(i.Phone), "Enter your name and a valid mobile number.");
            await using var tx = await a.Db.Database.BeginTransactionAsync();
            await a.Db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtext({tenant.ToString()}))");
            Check(await a.Db.TrainingPrograms.AnyAsync(p => p.Id == i.ProgramId && p.TenantId == tenant && p.Active), "Choose an available program.");
            var phone = i.Phone.Trim();
            var p = await Enroll(a, tenant, i.Name.Trim(), u.Email, u.Id, phone);
            if (!await a.Db.TrainingRegistrations.AnyAsync(r => r.TenantId == tenant && r.PersonId == p.Id && r.ProgramId == i.ProgramId))
                a.Db.TrainingRegistrations.Add(new() { TenantId = tenant, PersonId = p.Id, ProgramId = i.ProgramId, Name = i.Name.Trim(), Email = u.Email, Phone = phone });
            await a.Db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });
        api.MapGet("/platform/participants", async (Access a, string? search = null, Guid? programId = null, string kind = "All", int page = 1) => {
            var w = await Reviewer(a); var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var q = a.Db.Persons.Where(p => a.Db.PortalParticipants.Any(x => x.TenantId == w.TenantId && x.PersonId == p.Id) || a.Db.MemberCertifications.Any(c => c.TenantId == w.TenantId && c.PersonId == p.Id));
            if (!string.IsNullOrWhiteSpace(search)) { var term = "%" + search.Trim() + "%"; q = q.Where(p => EF.Functions.ILike(p.DisplayName, term) || p.Contacts.Any(c => (c.Kind == "Email" || c.Kind == "Mobile" || c.Kind == "Phone") && EF.Functions.ILike(c.Value, term))); }
            if (programId != null) q = q.Where(p => a.Db.MemberCertifications.Any(c => c.TenantId == w.TenantId && c.PersonId == p.Id && c.ProgramId == programId) || a.Db.TrainingRegistrations.Any(r => r.TenantId == w.TenantId && r.PersonId == p.Id && r.ProgramId == programId));
            Check(kind is "All" or "Club" or "Independent", "Choose a participant type.");
            if (kind != "All") q = q.Where(p => a.Db.Memberships.Any(m => m.PersonId == p.Id && m.TenantId == w.TenantId && m.Status == "Active") == (kind == "Club"));
            var total = await q.CountAsync(); page = Math.Max(1, page);
            var items = await q.OrderBy(p => p.DisplayName).ThenBy(p => p.Id).Skip((page-1)*30).Take(30).Select(p => new {
                p.Id, name = p.DisplayName, email = p.Contacts.Where(c => c.Kind == "Email").Select(c => c.Value).FirstOrDefault(), hasAccount = p.UserId != null,
                mobile = p.Contacts.Where(c => c.Kind == "Mobile" || c.Kind == "Phone").Select(c => c.Value).FirstOrDefault(),
                registrations = (from r in a.Db.TrainingRegistrations join t in a.Db.TrainingPrograms on r.ProgramId equals t.Id
                    where r.TenantId == w.TenantId && r.PersonId == p.Id
                    select new { program = t.Name, r.Name, r.Email, r.Phone, r.RegisteredAt }).ToArray(),
                clubs = a.Db.Memberships.Where(m => m.PersonId == p.Id && m.TenantId == w.TenantId && m.Status == "Active").Select(m => m.Club.Name).ToArray(),
                certificates = (from c in a.Db.MemberCertifications join t in a.Db.TrainingPrograms on c.ProgramId equals t.Id where c.TenantId == w.TenantId && c.PersonId == p.Id select new { c.Id, program = t.Name, c.CertificateId, c.Batch, c.ValidUntil, c.Version, verified = c.VerifiedAt != null, expired = c.ValidUntil != null && c.ValidUntil < today }).ToArray()
            }).ToListAsync();
            return Results.Ok(new { items, total, page });
        });
        api.MapPost("/platform/participants", async (PortalPersonInput i, Access a) => {
            var w = await Reviewer(a, true); Check(i.Name?.Trim().Length is >= 2 and <= 150 && i.Email?.Length <= 254 && System.Net.Mail.MailAddress.TryCreate(i.Email, out _), "Enter a name and valid email.");
            Check(string.IsNullOrEmpty(i.Phone) || ValidPhone(i.Phone), "Enter a valid mobile number.");
            var email = i.Email!.Trim().ToLowerInvariant(); await using var tx = await a.Mutation(w);
            var uid = await a.Db.Users.Where(u => u.Email == email && u.Verified).Select(u => (Guid?)u.Id).SingleOrDefaultAsync();
            var p = await Enroll(a, w.TenantId, i.Name!.Trim(), email, uid, i.Phone?.Trim() ?? "");
            await a.Log(w, "portal.participant.add", p.Id.ToString()); await tx.CommitAsync(); return Results.Ok(new { p.Id });
        });
        api.MapPost("/platform/participants/certifications/{id:guid}/verify", async (Guid id, CertificationVerificationInput input, Access a) => {
            var w = await Reviewer(a, true); await using var tx = await a.Mutation(w);
            var c = await a.Db.MemberCertifications.SingleOrDefaultAsync(c => c.Id == id && c.TenantId == w.TenantId);
            Check(c != null, "Certificate unavailable.", 404); Check(c.Version == input.Version, "Certificate changed. Refresh before verifying.", 409); c.VerifiedBy = w.UserId; c.VerifiedAt = DateTimeOffset.UtcNow; c.Version++;
            await a.Log(w, "portal.certificate.verify", id.ToString()); await tx.CommitAsync(); return Results.NoContent();
        });
    }
}
