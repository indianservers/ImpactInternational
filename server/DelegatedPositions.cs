using Microsoft.EntityFrameworkCore;
using static Clubs.Access;

namespace Clubs;

public record DelegatedPositionInput(string Role, string Portfolio, Guid? MembershipId, Guid? CurrentAssignmentId, string Slot = "");

public static class DelegatedPositions
{
    internal static readonly string[] ClubRoles = ["Club President", "Club Secretary", "Club Treasurer", "Club Manager", ..IciPolicy.ClubSupportingRoles];
    private static readonly string[] RegionRoles = ["Regional President", "Regional Director", ..IciPolicy.RegionalSupportingRoles];
    private static readonly string[] NationalRoles = [
        "National President", "National Vice President", "National Secretary", "National Treasurer",
        "National Director", "National Coordinator", ..IciPolicy.NationalAdvisoryRoles, ..IciPolicy.NationalTeamRoles,
    ];

    private static bool MultipleHolders(string role) =>
        role is "National Vice President" or "National Director" or "National Coordinator" ||
        (IciPolicy.SupportingRole(role) && !IciPolicy.NationalTeamRoles.Contains(role)) ||
        IciPolicy.MultipleNationalTeamHolders(role);

    private static string[] Portfolios(string role) =>
        IciPolicy.Roles.FirstOrDefault(definition => definition.Name == role)?.Portfolios ?? [];

    private sealed record Scope(Assignment Assignment, string[] Levels, bool Administrator)
    {
        public string[] RolesFor(string level) => level switch
        {
            "National" when Administrator => NationalRoles,
            "Region" => Administrator ? RegionRoles : ["Regional President"],
            "Club" => ClubRoles,
            _ => [],
        };
    }

    public static bool IsClubRole(string role) => ClubRoles.Contains(role);

    public static bool CanManage(string role, bool administrator) =>
        administrator || role is "National President" or "Regional President";

    private static async Task<Scope> Workspace(Access access)
    {
        var assignment = await access.Workspace("ici.view");
        var role = await IciPolicy.Role(access, assignment);
        var administrator = await IciPolicy.Administrator(access, assignment);
        Check(CanManage(role, administrator), "Only authorized administrators and presidents can manage positions.", 403);
        return new Scope(assignment,
            administrator ? ["National", "Region", "Club"] : role == "National President" ? ["Region"] : ["Club"],
            administrator);
    }

    private static IQueryable<Org> Units(Access access, Scope scope)
    {
        var assignment = scope.Assignment;
        var branch = scope.Administrator ? access.Visible(assignment) : access.Tree(assignment.TenantId, assignment.OrgId);
        return branch.Where(o => o.Status == "Active" && access.Db.Levels.Any(l => l.Id == o.LevelId && scope.Levels.Contains(l.Name)));
    }

    private static IQueryable<Membership> Candidates(Access access, Assignment assignment, Org unit, bool includeDescendants)
    {
        var subtree = access.Tree(assignment.TenantId, unit.Id).Select(o => o.Id);
        var now = DateTimeOffset.UtcNow;
        return access.Db.Memberships.Where(m => m.TenantId == assignment.TenantId && m.Status == "Active" && m.Club.Status == "Active"
            && (m.EndsAt == null || m.EndsAt > now)
            && (includeDescendants ? subtree.Contains(m.ClubId) : m.ClubId == unit.Id)
            && m.Person.UserId != assignment.UserId);
    }

    public static void MapDelegatedPositions(this RouteGroupBuilder root)
    {
        var api = root.MapGroup("/ici/delegated-positions");
        api.MapGet("/units", async (Access access) =>
        {
            var scope = await Workspace(access);
            return await Units(access, scope).OrderBy(o => o.Name)
                .Select(o => new { o.Id, o.Name, o.Code, o.ParentId, Level = access.Db.Levels.Where(l => l.Id == o.LevelId).Select(l => l.Name).First() })
                .ToListAsync();
        });

        api.MapGet("/{orgId:guid}", async (Guid orgId, Access access) =>
        {
            var scope = await Workspace(access);
            var (unit, level) = await Unit(access, scope, orgId);
            var allowedRoles = scope.RolesFor(level);
            var holders = await (from holder in access.Db.Assignments
                                 join role in access.Db.Roles on holder.RoleId equals role.Id
                                 join user in access.Db.Users on holder.UserId equals user.Id
                                 where holder.TenantId == scope.Assignment.TenantId && holder.OrgId == unit.Id
                                     && allowedRoles.Contains(role.Name)
                                 orderby user.Name
                                 select new { holder.Id, Role = role.Name, Portfolio = holder.IciPortfolio, Slot = holder.IciSlot, user.Name }).ToListAsync();
            return new
            {
                roles = allowedRoles,
                portfolios = allowedRoles.Contains("Regional Director") ? IciPolicy.ActivityPortfolios : [],
                rolePortfolios = allowedRoles.ToDictionary(role => role, Portfolios),
                multipleRoles = allowedRoles.Where(MultipleHolders).ToArray(),
                vicePresidentSlots = allowedRoles.Contains("National Vice President") ? IciPolicy.NationalVicePresidentSlots : [],
                holders,
            };
        });

        api.MapGet("/{orgId:guid}/members", async (Guid orgId, string? search, Access access, int page = 1) =>
        {
            var scope = await Workspace(access);
            var (unit, level) = await Unit(access, scope, orgId);
            var members = Candidates(access, scope.Assignment, unit, level != "Club");
            if (!string.IsNullOrWhiteSpace(search))
            {
                Check(search.Length <= 100, "Search by a name or membership number up to 100 characters.");
                var term = search.Trim().ToLowerInvariant();
                members = members.Where(m => m.Person.SearchName.Contains(term) || m.Number.ToLower().Contains(term));
            }
            const int size = 50;
            page = Math.Clamp(page, 1, 10000);
            return new
            {
                total = await members.CountAsync(), page, size,
                items = await members.OrderBy(m => m.Person.DisplayName).ThenBy(m => m.Id)
                    .Skip((page - 1) * size).Take(size)
                    .Select(m => new { m.Id, m.Number, Name = m.Person.DisplayName, Club = m.Club.Name, AccountLinked = m.Person.UserId != null })
                    .ToListAsync(),
            };
        });

        api.MapPut("/{orgId:guid}", async (Guid orgId, DelegatedPositionInput input, Access access) =>
        {
            var scope = await Workspace(access);
            var assignment = scope.Assignment;
            await using var transaction = await access.Mutation(assignment);
            Check(await access.Db.Assignments.AnyAsync(a => a.Id == assignment.Id) && await access.Effective(assignment),
                "This workspace no longer has assignment authority.", 403);
            var (unit, level) = await Unit(access, scope, orgId);
            Check(scope.RolesFor(level).Contains(input.Role), "Choose a position for this unit.", 403);
            var portfolios = Portfolios(input.Role);
            Check(portfolios.Length == 0 ? input.Portfolio == "" : portfolios.Contains(input.Portfolio),
                "Choose a valid portfolio for this position.");
            var role = await access.Db.Roles.SingleOrDefaultAsync(r => r.TenantId == assignment.TenantId && r.Name == input.Role)
                ?? throw new ApiError(409, "This role has not been configured for the association.");
            var occupants = access.Db.Assignments.Where(a => a.TenantId == assignment.TenantId && a.OrgId == unit.Id
                && a.RoleId == role.Id && a.IciPortfolio == input.Portfolio && a.IciSlot == input.Slot);
            var multiple = MultipleHolders(input.Role) && !(input.Role == "National Director" && input.Portfolio == "National pro");
            Assignment? current;
            if (multiple)
            {
                Check(!input.MembershipId.HasValue || !input.CurrentAssignmentId.HasValue,
                    "Add a new holder or remove an existing holder separately.");
                current = input.CurrentAssignmentId.HasValue
                    ? await occupants.SingleOrDefaultAsync(a => a.Id == input.CurrentAssignmentId) : null;
            }
            else
            {
                var matches = await occupants.Take(2).ToListAsync();
                Check(matches.Count < 2, "Multiple holders exist for this position. Resolve the duplicate assignments in administration.", 409);
                current = matches.SingleOrDefault();
            }
            Check(current?.Id == input.CurrentAssignmentId, "The position changed. Refresh and try again.", 409);

            Membership? member = null;
            if (input.MembershipId.HasValue)
            {
                member = await Candidates(access, scope.Assignment, unit, level != "Club").Include(m => m.Person).SingleOrDefaultAsync(m => m.Id == input.MembershipId);
                Check(member != null, "Choose an active member in this unit.", 404);
                if (member!.Person.UserId == null)
                {
                    await MemberAccounts.Provision(access.Db, [member.PersonId]);
                    await access.Db.Entry(member.Person).ReloadAsync();
                }
                Check(member.Person.UserId != null, "Add a unique email to this member�s profile so their sign-in account can be linked.", 409);
                if (current?.UserId == member!.Person.UserId)
                    return Results.NoContent();
            }

            if (current != null)
            {
                await IciWorkflow.RemoveAssignment(access, assignment, current, role.Name);
                await access.Db.SaveChangesAsync();
            }
            if (member != null)
            {
                var email = await access.Db.Users.Where(u => u.Id == member.Person.UserId).Select(u => u.Email).SingleAsync();
                var regions = input.Role == "National Secretary"
                    ? await access.Tree(assignment.TenantId, unit.Id)
                        .Where(o => o.Status == "Active" && access.Db.Levels.Any(l => l.Id == o.LevelId && l.Name == "Region"))
                        .Select(o => o.Id).ToArrayAsync()
                    : [];
                await IciWorkflow.InstallAssignment(access, assignment,
                    new(email, role.Id, unit.Id, input.Portfolio, input.Slot, RegionIds: regions), member.Id);
            }
            await access.Db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Results.NoContent();
        });
    }

    private static async Task<(Org Unit, string Level)> Unit(Access access, Scope scope, Guid id)
    {
        var unit = await Units(access, scope).SingleOrDefaultAsync(o => o.Id == id);
        Check(unit != null, "Unit is outside your authority.", 404);
        var level = await access.Db.Levels.Where(l => l.Id == unit!.LevelId).Select(l => l.Name).SingleAsync();
        return (unit!, level);
    }
}
