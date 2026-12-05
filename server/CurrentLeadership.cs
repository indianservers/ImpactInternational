using Microsoft.EntityFrameworkCore;

namespace Clubs;

internal static class CurrentLeadership
{
    internal sealed class Holder
    {
        public Guid Id { get; init; }
        public Guid OrgId { get; init; }
        public Guid RoleId { get; init; }
        public Guid UserId { get; init; }
        public Guid? PersonId { get; init; }
        public Guid? MembershipId { get; init; }
        public required string Name { get; init; }
        public required string Title { get; init; }
        public required string Organization { get; init; }
        public required string Portfolio { get; init; }
    }

    internal static IQueryable<Holder> AssignedRoles(Db db, Guid tenantId, IEnumerable<Guid> organizationIds)
    {
        var ids = organizationIds.ToArray();
        var roles = IciPolicy.Roles.Select(role => role.Name).Concat(DelegatedPositions.ClubRoles).Distinct().ToArray();
        var appointments = GovernanceService.Current(db);
        var now = DateTimeOffset.UtcNow;

        return from assignment in db.Assignments.AsNoTracking()
               join role in db.Roles on assignment.RoleId equals role.Id
               join org in db.Orgs on assignment.OrgId equals org.Id
               join user in db.Users on assignment.UserId equals user.Id
               where assignment.TenantId == tenantId && ids.Contains(assignment.OrgId)
                   && org.Status == "Active" && assignment.AppointmentId == null && roles.Contains(role.Name)
                   && (assignment.MembershipId == null || db.Memberships.Any(m =>
                       m.Id == assignment.MembershipId && m.TenantId == tenantId && m.Status == "Active"
                       && (m.EndsAt == null || m.EndsAt > now) && m.Club.Status == "Active"))
               let person = db.Persons.Where(p => p.UserId == assignment.UserId)
                   .Select(p => (Guid?)p.Id).FirstOrDefault()
               where !appointments.Any(a => a.TenantId == tenantId && a.OrgId == assignment.OrgId
                   && a.GrantRoleId == assignment.RoleId && a.PersonId == person)
               select new Holder
               {
                   Id = assignment.Id,
                   OrgId = assignment.OrgId,
                   RoleId = assignment.RoleId,
                   UserId = assignment.UserId,
                   PersonId = person,
                   MembershipId = assignment.MembershipId,
                   Name = user.Name,
                   Title = role.Name,
                   Organization = org.Name,
                   Portfolio = assignment.IciPortfolio,
               };
    }
}
