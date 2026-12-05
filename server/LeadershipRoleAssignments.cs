using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using static Clubs.Access;

namespace Clubs;

public static partial class LeadershipCenter
{
    private sealed record AssignmentUnit(Guid Id, Guid? ParentId, string Name, string Level);

    private static async Task<IResult> RoleAssignments(
        HttpContext context, Access access, Guid? orgId, Guid? nationalId, Guid? clubId,
        Guid? positionId, Guid? termId, string? status, string? search, string? level, Guid? roleId,
        int page = 1, string? format = null)
    {
        Check(format is null or "xlsx", "Choose Excel export.");
        Check(search == null || search.Length <= 120, "Search is too long.");
        var scope = await Scoped(access, orgId);
        var workspace = scope.Workspace;
        var db = access.Db;
        var role = await IciPolicy.Role(access, workspace);
        var canExport = scope.Grants.Contains("members.export") || scope.Grants.Contains("governance.reports")
            || IciPolicy.AssociationMemberReaders.Contains(role);
        if (format == "xlsx")
            Check(canExport, "Role assignment export permission required.", 403);

        var units = await (from unit in db.Orgs
            join orgLevel in db.Levels on unit.LevelId equals orgLevel.Id
            where unit.TenantId == workspace.TenantId
            select new AssignmentUnit(unit.Id, unit.ParentId, unit.Name, orgLevel.IsClub ? "Club" : orgLevel.Name))
            .ToDictionaryAsync(unit => unit.Id);
        AssignmentUnit? National(Guid unitId)
        {
            while (units.TryGetValue(unitId, out var unit))
            {
                if (unit.Level == "National")
                    return unit;
                if (unit.ParentId is not Guid parent)
                    break;
                unitId = parent;
            }
            return null;
        }

        var nationalByUnit = scope.Ids.ToDictionary(id => id, National);
        var nationals = nationalByUnit.Values.OfType<AssignmentUnit>().DistinctBy(unit => unit.Id).OrderBy(unit => unit.Name);
        Check(nationalId == null || nationals.Any(unit => unit.Id == nationalId), "National unit is outside your scope.", 404);
        var branch = nationalByUnit.Where(item => nationalId == null || item.Value?.Id == nationalId)
            .Select(item => item.Key).ToHashSet();
        var clubs = branch.Select(id => units[id]).Where(unit => unit.Level == "Club").OrderBy(unit => unit.Name);
        Check(clubId == null || clubs.Any(unit => unit.Id == clubId), "Club is outside the selected scope.", 404);

        var assignmentUnits = clubId is Guid club ? [units[club]] : branch.Select(id => units[id]).ToArray();
        var levels = assignmentUnits.Select(unit => unit.Level).Distinct().OrderBy(name => name).ToArray();
        var assignmentUnitIds = assignmentUnits.Where(unit => string.IsNullOrEmpty(level) || unit.Level == level)
            .Select(unit => unit.Id).ToArray();
        var query = CurrentLeadership.AssignedRoles(db, workspace.TenantId, assignmentUnitIds);
        if (termId != null || status is not (null or "" or "Current" or "Active"))
            query = query.Where(_ => false);
        if (positionId is Guid position)
        {
            var office = await db.OfficerPositions.SingleOrDefaultAsync(p => p.Id == position && p.TenantId == workspace.TenantId);
            Check(office != null, "Office position not found.", 404);
            var officeUnits = scope.Units.Where(unit => unit.LevelId == office!.LevelId).Select(unit => unit.Id).ToArray();
            query = query.Where(row => row.RoleId == office!.GrantRoleId && officeUnits.Contains(row.OrgId));
        }

        var assignments = await query.OrderBy(row => row.Organization).ThenBy(row => row.Title)
            .ThenBy(row => row.Name).ThenBy(row => row.Id).ToListAsync();
        var roles = assignments.Select(row => new { id = row.RoleId, name = row.Title })
            .DistinctBy(row => row.id).OrderBy(row => row.name).ToArray();
        if (roleId is Guid selectedRole)
            assignments = assignments.Where(row => row.RoleId == selectedRole).ToList();
        var personIds = assignments.Where(row => row.PersonId.HasValue).Select(row => row.PersonId!.Value).Distinct().ToArray();
        var now = DateTimeOffset.UtcNow;
        var memberships = (await db.Memberships.AsNoTracking().Where(m => m.TenantId == workspace.TenantId
            && personIds.Contains(m.PersonId) && scope.Ids.Contains(m.ClubId))
            .Select(m => new { m.Id, m.PersonId, m.ClubId, m.Number, m.Status, m.JoinedAt, m.EndsAt })
            .ToListAsync()).ToLookup(m => m.PersonId);
        var rows = assignments.Select(row =>
        {
            var membership = row.PersonId is Guid personId && (scope.Grants.Contains("members.view") || row.UserId == workspace.UserId)
                ? memberships[personId].Where(m => (units[row.OrgId].Level != "Club" || m.ClubId == row.OrgId) && (nationalId == null || branch.Contains(m.ClubId)))
                    .OrderByDescending(m => m.Id == row.MembershipId)
                    .ThenByDescending(m => m.ClubId == row.OrgId)
                    .ThenByDescending(m => m.Status == "Active" && (m.EndsAt == null || m.EndsAt > now))
                    .ThenByDescending(m => m.JoinedAt).ThenBy(m => m.Id).FirstOrDefault()
                : null;
            return new
            {
                row.Id, row.Name, row.Title, row.Portfolio, row.Organization,
                level = units[row.OrgId].Level,
                national = nationalByUnit.GetValueOrDefault(row.OrgId)?.Name,
                membershipId = membership?.Number,
                membershipStatus = membership?.Status,
                membershipClub = membership == null ? null : units[membership.ClubId].Name,
            };
        }).Where(row => string.IsNullOrWhiteSpace(search) ||
            new[] { row.Name, row.Title, row.Portfolio, row.Organization, row.national, row.membershipId, row.membershipClub }
                .Any(value => value?.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase) == true)).ToList();

        context.Response.Headers.CacheControl = "private, no-store";
        if (format == "xlsx")
        {
            Check(rows.Count <= 10000, "Narrow the filters to export up to 10,000 assignments.");
            using var book = new XLWorkbook();
            var sheet = book.AddWorksheet("ICI role assignments");
            string[] headers = ["Name", "Membership ID", "Membership status", "Membership club", "Role", "Portfolio", "Organization", "Level", "National unit"];
            for (var column = 0; column < headers.Length; column++)
                sheet.Cell(1, column + 1).Value = headers[column];
            for (var rowIndex = 0; rowIndex < rows.Count; rowIndex++)
            {
                var row = rows[rowIndex];
                string?[] values = [row.Name, row.membershipId, row.membershipStatus, row.membershipClub, row.Title, row.Portfolio, row.Organization, row.level, row.national];
                for (var column = 0; column < values.Length; column++)
                    sheet.Cell(rowIndex + 2, column + 1).Value = values[column] ?? "";
            }
            sheet.Row(1).Style.Font.Bold = true;
            sheet.SheetView.FreezeRows(1);
            sheet.Columns(1, headers.Length).AdjustToContents(8, 45);
            using var output = new MemoryStream();
            book.SaveAs(output);
            await access.Log(workspace, "leadership.role-assignments.export", (clubId ?? nationalId ?? orgId ?? workspace.OrgId).ToString(), rows.Count.ToString());
            await db.SaveChangesAsync();
            return Results.File(output.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "impact-ici-role-assignments.xlsx");
        }

        page = Math.Clamp(page, 1, Math.Max(1, (rows.Count + 19) / 20));
        return Results.Ok(new { total = rows.Count, page, canExport, items = rows.Skip((page - 1) * 20).Take(20), nationals, clubs, levels, roles });
    }
}
