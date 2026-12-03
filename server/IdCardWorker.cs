using System.IO.Compression;
using Microsoft.EntityFrameworkCore;
using static Clubs.GovernanceService;

namespace Clubs;

public class IdCardWorker(IServiceScopeFactory scopes, ILogger<IdCardWorker> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            var worked = false;
            try
            {
                using var scope = scopes.CreateScope();
                var s = scope.ServiceProvider.GetRequiredService<IdCardService>();
                var db = s.Db;
                await using var tx = await db.Database.BeginTransactionAsync(stop);
                var acquired = await db
                    .Database.SqlQuery<bool>(
                        $"SELECT pg_try_advisory_xact_lock(511109) AS \"Value\""
                    )
                    .SingleAsync(stop);
                if (!acquired)
                {
                    await tx.RollbackAsync(stop);
                    await Task.Delay(200, stop);
                    continue;
                }
                var expired = await db
                    .IdCardJobs.Where(j => j.ExpiresAt < DateTimeOffset.UtcNow && j.OutputKey != "")
                    .OrderBy(j => j.ExpiresAt)
                    .Take(10)
                    .ToListAsync(stop);
                foreach (var j in expired)
                {
                    var path = s.Storage.PathFor(j.OutputKey);
                    if (File.Exists(path))
                        File.Delete(path);
                    j.OutputKey = "";
                }
                var job = await db
                    .IdCardJobs.Where(j => j.Status == "Queued" || j.Status == "Running")
                    .OrderBy(j => j.CreatedAt)
                    .FirstOrDefaultAsync(stop);
                if (job != null)
                {
                    worked = true;
                    Assignment? actor = null;
                    foreach (
                        var w in await db
                            .Assignments.Where(w =>
                                w.TenantId == job.TenantId && w.UserId == job.CreatorId
                            )
                            .ToListAsync(stop)
                    )
                        if (await s.A.Effective(w))
                        {
                            var grants = await s.A.Grants(w);
                            if (
                                grants.Contains("cards.bulk")
                                && (job.ReuseIssued||grants.Contains("cards.issue"))
                                && await s.A.VisibleIds(w).ContainsAsync(job.OrgId)
                            )
                            {
                                actor = w;
                                break;
                            }
                        }
                    if (
                        actor == null
                        || job.CancelRequested
                        || job.ExpiresAt < DateTimeOffset.UtcNow
                    )
                    {
                        job.Status = "Cancelled";
                        job.CancelRequested = true;
                        job.Error =
                            "Creator authority expired, scope changed, cancellation requested or job expired.";
                    }
                    else
                    {
                        job.Status = "Running";
                        var item = await db
                            .IdCardJobItems.Where(i => i.JobId == job.Id && i.Status == "Pending")
                            .OrderBy(i => i.Ordinal)
                            .FirstOrDefaultAsync(stop);
                        if (item == null)
                        {
                            try
                            {
                                if (job.Format == "SharingPdf")
                                    await PackageSharing(s, job, stop);
                                else
                                    Package(s, job);
                                job.Status = job.Failed > 0 ? "Completed with errors" : "Completed";
                            }
                            catch (Exception ex) when (ex is not OperationCanceledException)
                            {
                                job.Status = "Failed";
                                job.Error =
                                    ex is ApiError error ? error.Message : "Packaging failed. Check private storage and retry.";
                                log.LogWarning(ex, "Card job packaging failed {JobId}", job.Id);
                            }
                        }
                        else
                        {
                            await tx.CreateSavepointAsync("card_item", stop);
                            try
                            {
                                DigitalCard card;
                                if (job.Format == "SharingPdf")
                                {
                                    var member = await s.Load(item.MembershipId, actor);
                                    IdCardService.Eligible(member);
                                    if (!job.ReuseIssued)
                                        await s.EnsureStandardCard(member);
                                    var now = DateTimeOffset.UtcNow;
                                    card = await db.DigitalCards.SingleOrDefaultAsync(c => c.TenantId == job.TenantId
                                        && c.MembershipId == member.Id && c.RevokedAt == null
                                        && (c.ExpiryAt == null || c.ExpiryAt > now)
                                        && (c.State == "Legacy" && c.TemplateVersionId == null
                                            || c.State == "Issued" && c.TemplateVersionId != null && c.Files != "{}"), stop)
                                        ?? throw new ApiError(409, "No current downloadable card for this member.");
                                    item.CardId = card.Id;
                                }
                                else if (job.ReuseIssued)
                                {
                                    var member = await s.Load(item.MembershipId, actor);
                                    if(member.Status != "Active" || member.EndsAt <= DateTimeOffset.UtcNow) throw new ApiError(409,"Membership no longer eligible.");
                                    card = await db.DigitalCards.SingleOrDefaultAsync(c=>c.TenantId==job.TenantId && c.MembershipId==item.MembershipId && c.TemplateVersionId==job.TemplateVersionId && c.State=="Issued" && c.RevokedAt==null && c.ExpiryAt>DateTimeOffset.UtcNow,stop) ?? throw new ApiError(409,"Issued card no longer available.");
                                    item.CardId=card.Id;
                                }
                                else if (item.CardId != null)
                                {
                                    card = await db.DigitalCards.SingleAsync(
                                        c => c.Id == item.CardId,
                                        stop
                                    );
                                }
                                else
                                {
                                    var old = job.Reissue
                                        ? await db
                                            .DigitalCards.Where(c =>
                                                c.MembershipId == item.MembershipId
                                                && c.RevokedAt == null
                                                && (
                                                    c.State == "Legacy"
                                                    || c.State == "Issued"
                                                    || c.State == "Generated"
                                                )
                                            )
                                            .Select(c => (Guid?)c.Id)
                                            .SingleOrDefaultAsync(stop)
                                        : null;
                                    card = await s.Draft(
                                        new(
                                            item.MembershipId,
                                            job.TemplateVersionId,
                                            ReplacesId: old,
                                            Reason: "Independently approved bulk job " + job.Id
                                        ),
                                        actor
                                    );
                                    item.CardId = card.Id;
                                    card.State = "Approved";
                                    card.RequestId = job.RequestId;
                                    await db.SaveChangesAsync(stop);
                                }
                                if (card.State == "Approved")
                                    await s.Generate(card, actor);
                                if (card.State == "Generated")
                                    await s.Issue(card, actor);
                                if (card.State != "Issued" && !(job.Format == "SharingPdf" && card.State == "Legacy"))
                                    throw new ApiError(
                                        409,
                                        "Item is no longer eligible for issuance."
                                    );
                                item.Status = "Succeeded";
                                item.Error = "";
                                job.Success++;
                                await db.SaveChangesAsync(stop);
                            }
                            catch (Exception ex) when (ex is not OperationCanceledException)
                            {
                                await tx.RollbackToSavepointAsync("card_item", stop);
                                db.ChangeTracker.Clear();
                                job = await db.IdCardJobs.SingleAsync(j => j.Id == job.Id, stop);
                                item = await db.IdCardJobItems.SingleAsync(
                                    i => i.Id == item.Id,
                                    stop
                                );
                                item.Status = "Failed";
                                item.Error = ex is ApiError error
                                    ? error.Message
                                    : "Rendering failed. Check source fields/assets and retry.";
                                job.Failed++;
                                log.LogWarning(
                                    "Card job item failed {JobId} {Ordinal}",
                                    job.Id,
                                    item.Ordinal
                                );
                            }
                        }
                    }
                    job.Version++;
                    job.UpdatedAt = DateTimeOffset.UtcNow;
                }
                await db.SaveChangesAsync(stop);
                await tx.CommitAsync(stop);
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                log.LogWarning(ex, "ID card queue pass failed");
            }
            await Task.Delay(worked ? 10 : 500, stop);
        }
    }

    static async Task PackageSharing(IdCardService s, IdCardJob job, CancellationToken stop)
    {
        if (job.Success == 0)
            throw new ApiError(409, "No selected members have a current downloadable card. Check the failed items.");
        var version = await s.Db.IdCardTemplateVersions.AsNoTracking()
            .SingleAsync(v => v.Id == job.TemplateVersionId && v.TenantId == job.TenantId, stop);
        var template = Unpack<IdCardPublished>(version.Layout);
        var rows = await (from item in s.Db.IdCardJobItems.AsNoTracking()
                          join member in s.Db.Memberships on item.MembershipId equals member.Id
                          join card in s.Db.DigitalCards on item.CardId equals card.Id
                          where item.JobId == job.Id && item.Status == "Succeeded"
                          orderby member.Club.Name, member.ClubId, item.Ordinal
                          select new { member.ClubId, MemberId = member.Id, CardId = card.Id, card.State, card.Snapshot })
                          .ToListAsync(stop);
        var key = Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(s.Storage.Root);
        var path = s.Storage.PathFor(key);
        try
        {
            using var output = File.Create(path);
            // Enumerate one sheet of snapshots at a time and write PDF pages directly to private storage.
            IEnumerable<IdCardSnapshot> Snapshots(IEnumerable<(Guid MemberId, Guid CardId, string State, string Snapshot)> cards)
            {
                foreach (var card in cards)
                {
                    stop.ThrowIfCancellationRequested();
                    if (card.State == "Issued" && card.Snapshot != "{}")
                    {
                        yield return Unpack<IdCardSnapshot>(card.Snapshot);
                        continue;
                    }
                    var member = s.Db.Memberships.AsNoTracking().Include(m => m.Person).Include(m => m.Club)
                        .Include(m => m.Category).Single(m => m.Id == card.MemberId);
                    var stored = s.Db.DigitalCards.AsNoTracking().Single(c => c.Id == card.CardId);
                    yield return s.StandardCardSnapshot(member, stored).GetAwaiter().GetResult();
                }
            }
            var groups = rows.GroupBy(row => row.ClubId)
                .Select(group => Snapshots(group.Select(row => (row.MemberId, row.CardId, row.State, row.Snapshot))));
            s.Renderer.PrintGroups(output, template, groups,
                new IdCardPrintLayout(Sides: template.Design.DoubleSided ? "Duplex" : "Front", CropMarks: false),
                streamOutput: true);
            job.OutputKey = key;
        }
        catch
        {
            File.Delete(path);
            throw;
        }
    }

    static void Package(IdCardService s, IdCardJob job)
    {
        var version = s
            .Db.IdCardTemplateVersions.AsNoTracking()
            .Single(v => v.Id == job.TemplateVersionId);
        var template = Unpack<IdCardPublished>(version.Layout);
        var items = (from item in s.Db.IdCardJobItems.AsNoTracking()
                     join member in s.Db.Memberships on item.MembershipId equals member.Id
                     where item.JobId == job.Id && item.Status == "Succeeded"
                     orderby member.Club.Name, member.ClubId, item.Ordinal
                     select new { item.CardId, member.ClubId }).ToArray();
        var key = Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(s.Storage.Root);
        using var output = File.Create(s.Storage.PathFor(key));
        if (job.Format is "Pdf" or "Print")
        {
            IEnumerable<IdCardSnapshot> Snapshots(IEnumerable<Guid?> ids)
            {
                foreach (var id in ids)
                {
                    var json = s
                        .Db.DigitalCards.AsNoTracking()
                        .Where(c => c.Id == id)
                        .Select(c => c.Snapshot)
                        .Single();
                    yield return Unpack<IdCardSnapshot>(json);
                }
            }
            var preset =
                job.Format == "Print"
                    ? Unpack<IdCardPrintLayout>(job.PrintLayout)
                    : new IdCardPrintLayout(
                        template.Design.Width,
                        template.Design.Height,
                        0,
                        0,
                        0,
                        template.Design.DoubleSided ? "Both" : "Front",
                        CropMarks: false
                    );
            s.Renderer.PrintGroups(output, template, items.GroupBy(i => i.ClubId).Select(g => Snapshots(g.Select(i => i.CardId))), preset);
        }
        else
        {
            using var zip = new ZipArchive(output, ZipArchiveMode.Create, true);
            foreach (var id in items.Select(i => i.CardId))
            {
                var c = s.Db.DigitalCards.AsNoTracking().Single(c => c.Id == id);
                var files = Unpack<IdCardFiles>(c.Files);
                if (job.Format == "Zip")
                    Add(files.Pdf, c.Serial + ".pdf");
                if (job.Format is "Zip" or "FrontImages" or "Pairs")
                    Add(files.Front, c.Serial + "-front.png");
                if (job.Format is "Zip" or "BackImages" or "Pairs" && files.Back != "")
                    Add(files.Back, c.Serial + "-back.png");
            }
            var errors = zip.CreateEntry("generation-report.csv");
            using var writer = new StreamWriter(errors.Open());
            writer.WriteLine("Ordinal,Status,Error");
            foreach (
                var row in s
                    .Db.IdCardJobItems.AsNoTracking()
                    .Where(i => i.JobId == job.Id)
                    .OrderBy(i => i.Ordinal)
                    .Select(i => new
                    {
                        i.Ordinal,
                        i.Status,
                        i.Error,
                    })
                    .AsEnumerable()
            )
                writer.WriteLine(
                    row.Ordinal + "," + row.Status + ",\"" + row.Error.Replace("\"", "\"\"") + "\""
                );
            void Add(string storageKey, string name)
            {
                if (storageKey == "")
                    return;
                var entry = zip.CreateEntry(name, CompressionLevel.Fastest);
                using var source = File.OpenRead(s.Storage.PathFor(storageKey));
                using var destination = entry.Open();
                source.CopyTo(destination);
            }
        }
        job.OutputKey = key;
    }
}
