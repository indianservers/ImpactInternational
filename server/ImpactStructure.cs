using Microsoft.EntityFrameworkCore;
using static Clubs.Access;

namespace Clubs;

public static class ImpactStructure
{
    public record RenameUnit(string Name, long Version);
    public static readonly string[] Kinds = ["National", "Region", "Club"];
    const string GuideKey = "impact.setup.completed";

    public static async Task Configure(Db db)
    {
        var tenant = await db.Tenants.SingleOrDefaultAsync(t => t.Name == ImpactSetup.Name);
        if (tenant == null) return;
        var root = await db.Orgs.SingleAsync(o => o.TenantId == tenant.Id && o.ParentId == null);
        var levels = await db.Levels.Where(l => l.TenantId == tenant.Id).ToListAsync();
        var parent = root.LevelId;
        foreach (var kind in Kinds)
        {
            var level = levels.SingleOrDefault(l => l.Name == kind);
            if (level == null)
            {
                level = new Level { TenantId = tenant.Id, Name = kind };
                db.Levels.Add(level);
            }
            level.ParentLevelId = parent;
            level.IsClub = kind == "Club";
            parent = level.Id;
        }
        if (!await db.TrainingPrograms.AnyAsync(p => p.TenantId == tenant.Id))
            foreach (var name in new[] { "Train the Trainer", "Digital Marketing", "AI" })
                db.TrainingPrograms.Add(new TrainingProgram { TenantId = tenant.Id, Name = name });
        var programNames = await db.TrainingPrograms.Where(p => p.TenantId == tenant.Id).Select(p => p.Name).ToListAsync();
        foreach (var name in new[] { "Young Minds", "Effective Public Speaking", "Train the Trainers" })
        {
            var aliases = TrainingCertifications.ProgramAliases(name);
            if (!programNames.Any(p => aliases.Contains(p, StringComparer.OrdinalIgnoreCase))
                && !db.TrainingPrograms.Local.Any(p => p.TenantId == tenant.Id && aliases.Contains(p.Name, StringComparer.OrdinalIgnoreCase)))
                db.TrainingPrograms.Add(new TrainingProgram { TenantId = tenant.Id, Name = name });
        }
        foreach (var name in ActivityPolicy.Types)
            if (!await db.EventTypes.AnyAsync(t => t.TenantId == tenant.Id && t.Name == name))
                db.EventTypes.Add(new EventType { TenantId = tenant.Id, Name = name });
        await db.SaveChangesAsync();
    }

    public static void MapImpactStructure(this RouteGroupBuilder api)
    {
        api.MapPatch("/organizations/{id:guid}/name", async (Guid id, RenameUnit input, Access a) =>
        {
            var w = await a.Workspace("organization.view");
            var name = input.Name?.Trim();
            Check(name?.Length is >= 2 and <= 200, "Enter a name from 2 to 200 characters.");
            await using var tx = await a.Mutation(w);
            var unit = await a.Visible(w).SingleOrDefaultAsync(o => o.Id == id && o.ParentId != null)
                ?? throw new ApiError(404, "Organization not found in your scope.");
            var level = await a.Db.Levels.Where(l => l.Id == unit.LevelId).Select(l => l.Name).SingleAsync();
            Check(Kinds.Contains(level), "Choose a national unit, region, or club.");
            var platform = (await a.User()).PlatformAdmin;
            var role = await IciPolicy.Role(a, w);
            var canRename = platform || (await a.Grants(w)).Contains("organization.update")
                || role == "National President"
                || role == "Regional President" && (unit.Id == w.OrgId || level == "Club")
                || role == "Club President" && unit.Id == w.OrgId && level == "Club";
            Check(canRename, "You do not have permission to rename this organization.", 403);
            if (!platform && level == "Club")
                Check(!await a.Db.ClubHealthConfigurations.AnyAsync(x => x.TenantId == w.TenantId && x.RequireClubChangeApproval),
                    "Submit club changes through governance approval.", 409);
            Check(unit.Version == input.Version, "Record changed. Refresh and try again.", 409);
            if (unit.Name != name)
            {
                var before = unit.Name;
                unit.Name = name!;
                unit.Version++;
                unit.UpdatedAt = DateTimeOffset.UtcNow;
                await a.Log(w, "organization.rename", unit.Id.ToString(), System.Text.Json.JsonSerializer.Serialize(new { before, after = unit.Name }));
                await a.Db.SaveChangesAsync();
            }
            await tx.CommitAsync();
            return Results.Ok(new { unit.Id, unit.Name, unit.Version });
        });
        api.MapGet("/structure", async (Access a) =>
        {
            var w = await a.Workspace("organization.view");
            var root = await a.Db.Orgs.SingleAsync(o => o.TenantId == w.TenantId && o.ParentId == null);
            var levels = await a.Db.Levels.Where(l => l.TenantId == w.TenantId && (Kinds.Contains(l.Name) || l.Id == root.LevelId)).ToListAsync();
            var visible = a.Visible(w);
            var units = await visible.Where(o => o.Status != "Archived").GroupBy(o => o.LevelId)
                .Select(g => new { LevelId = g.Key, Count = g.Count() }).ToListAsync();
            var counts = Kinds.ToDictionary(kind => kind, kind => units.Where(c => levels.Any(l => l.Id == c.LevelId && l.Name == kind)).Sum(c => c.Count));
            var completed = await a.Db.TenantSettings.AnyAsync(s => s.TenantId == w.TenantId && s.Key == GuideKey && s.Value == "true");
            return new { root, levels, counts, setupReady = counts.Values.All(c => c > 0), setupCompleted = completed };
        });
        api.MapPost("/setup-guide/complete", async (Access a) =>
        {
            var w = await a.TenantWorkspace("settings.manage");
            await using var tx = await a.Mutation(w);
            foreach (var kind in Kinds)
                Check(await a.Db.Orgs.AnyAsync(o => o.TenantId == w.TenantId && o.Status != "Archived" && a.Db.Levels.Any(l => l.Id == o.LevelId && l.Name == kind)), "Create your first national unit, region, and club before completing setup.");
            var row = await a.Db.TenantSettings.SingleOrDefaultAsync(s => s.TenantId == w.TenantId && s.Key == GuideKey);
            if (row == null) { row = new TenantSetting { TenantId = w.TenantId, Key = GuideKey }; a.Db.TenantSettings.Add(row); }
            row.Value = "true";
            await a.Db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });
    }
}
