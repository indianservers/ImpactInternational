using System.IO.Compression;
using Microsoft.EntityFrameworkCore;
using PdfSharp.Pdf;
using PdfSharp.Pdf.IO;
using static Clubs.Access;
using static Clubs.GovernanceService;

namespace Clubs;

public static partial class IdCardEndpoints
{
    public static IQueryable<Membership> Selection(IdCardService s, Assignment w, IdCardSelection i)
    {
        var selectedBranch = s.A.Tree(w.TenantId, i.OrgId).Select(o => o.Id);
        var authorized = s.A.VisibleIds(w);
        var q = s.Db.Memberships.Where(m =>
            m.TenantId == w.TenantId
            && selectedBranch.Contains(m.ClubId) && authorized.Contains(m.ClubId)
            && (i.CategoryId == null || m.CategoryId == i.CategoryId)
            && (i.JoinedFrom == null || m.JoinedAt >= i.JoinedFrom)
            && (i.JoinedTo == null || m.JoinedAt <= i.JoinedTo)
        );
        if (i.MembershipIds != null || i.MemberNumbers != null)
        {
            var ids = i.MembershipIds ?? [];
            var enteredNumbers = i.MemberNumbers ?? [];
            Check(ids.Length + enteredNumbers.Length <= 10000 && enteredNumbers.All(n => n != null && n.Length <= 50),
                "Enter up to 10,000 membership numbers.");
            var numbers = enteredNumbers.Select(n => n.Trim().ToUpperInvariant()).Distinct().ToArray();
            q = q.Where(m => ids.Contains(m.Id) || numbers.Contains(m.Number.ToUpper()));
        }
        if (i.Search != "")
            q = q.Where(m =>
                EF.Functions.ILike(m.Person.DisplayName, IntelligenceSearch.Pattern(i.Search), "\\")
                || EF.Functions.ILike(m.Number, IntelligenceSearch.Pattern(i.Search), "\\")
            );
        Check(
            i.Country.Length <= 100
                && new[]
                {
                    "",
                    "Active",
                    "Suspended",
                    "Inactive",
                    "Resigned",
                    "Terminated",
                    "Expired",
                    "Deceased",
                }.Contains(i.MemberStatus)
                && new[] { "", "None", "Issued", "Expired", "Revoked", "Pending" }.Contains(
                    i.CardStatus
                ),
            "Invalid membership/card selection filter."
        );
        if (i.Country != "")
            q = q.Where(m => m.Club.Country == i.Country);
        if (i.MemberStatus != "")
            q = q.Where(m => m.Status == i.MemberStatus);
        if (i.PositionId != null)
            q = q.Where(m =>
                Current(s.Db)
                    .Any(p =>
                        p.PersonId == m.PersonId
                        && p.TenantId == m.TenantId
                        && p.OrgId == m.ClubId
                        && p.PositionId == i.PositionId
                    )
            );
        if (i.ExpiryFrom != null || i.ExpiryTo != null)
            q = q.Where(m =>
                s.Db.DigitalCards.Any(c =>
                    c.MembershipId == m.Id
                    && c.RevokedAt == null
                    && c.State == "Issued"
                    && (i.ExpiryFrom == null || c.ExpiryAt >= i.ExpiryFrom)
                    && (i.ExpiryTo == null || c.ExpiryAt <= i.ExpiryTo)
                )
            );
        if (i.CardStatus == "None")
            q = q.Where(m =>
                !s.Db.DigitalCards.Any(c =>
                    c.MembershipId == m.Id
                    && c.RevokedAt == null
                    && (c.State == "Issued" || c.State == "Legacy")
                )
            );
        if (i.CardStatus == "Issued")
            q = q.Where(m =>
                s.Db.DigitalCards.Any(c =>
                    c.MembershipId == m.Id
                    && c.RevokedAt == null
                    && (c.State == "Issued" || c.State == "Legacy")
                    && (c.ExpiryAt == null || c.ExpiryAt > DateTimeOffset.UtcNow)
                )
            );
        if (i.CardStatus == "Expired")
            q = q.Where(m =>
                s.Db.DigitalCards.Any(c =>
                    c.MembershipId == m.Id
                    && c.ExpiryAt <= DateTimeOffset.UtcNow
                    && c.RevokedAt == null
                )
            );
        if (i.CardStatus == "Revoked")
            q = q.Where(m =>
                s.Db.DigitalCards.Any(c => c.MembershipId == m.Id && c.RevokedAt != null)
            );
        if (i.CardStatus == "Pending")
            q = q.Where(m =>
                s.Db.DigitalCards.Any(c =>
                    c.MembershipId == m.Id
                    && new[] { "Draft", "Pending Approval", "Approved", "Generated" }.Contains(
                        c.State
                    )
                    && c.RevokedAt == null
                )
            );
        return q;
    }

    static async Task<IdCardJob> Job(Guid id, IdCardService s)
    {
        var w = await s.Workspace("cards.bulk");
        return await s.Db.IdCardJobs.SingleOrDefaultAsync(j =>
                j.Id == id && j.TenantId == w.TenantId && s.A.VisibleIds(w).Contains(j.OrgId)
            ) ?? throw new ApiError(404, "Generation job unavailable.");
    }

    static void MapJobs(RouteGroupBuilder api)
    {
        api.MapPost("/sharing-jobs", async (IdCardSelection selection, IdCardService s, bool reuseIssued = false) =>
        {
            var w = await s.Workspace("cards.bulk");
            await s.Governance.Scope(w, selection.OrgId);
            var canPrepare = (await s.A.Grants(w)).Contains("cards.issue");
            reuseIssued |= !canPrepare;
            Check(selection.Search.Length <= 100, "Search too long.");
            var now = DateTimeOffset.UtcNow;
            await using var tx = await s.A.Mutation(w);
            Check(!await s.Db.IdCardJobs.AnyAsync(j => j.TenantId == w.TenantId && j.CreatorId == w.UserId
                && j.Format == "SharingPdf" && (j.Status == "Queued" || j.Status == "Running")),
                "A bulk PDF is already being generated. Open its progress in Recent jobs.", 409);
            var template = (await s.Policy(w.TenantId)).DefaultTemplateVersionId;
            Check(template.HasValue, "Set a published default ID card template in ID Cards Settings before generating a bulk PDF.", 409);
            var memberships = await Selection(s, w, selection)
                .Where(m => m.Status == "Active" && (m.EndsAt == null || m.EndsAt > now))
                .OrderBy(m => m.Club.Name).ThenBy(m => m.ClubId).ThenBy(m => m.Number).ThenBy(m => m.Id)
                .Select(m => new { m.Id, m.Number }).Take(1001).ToListAsync();
            Check(memberships.Count is > 0 and <= 1000, "Select 1–1,000 active members for a PDF.");
            var ids = memberships.Select(m => m.Id).ToHashSet();
            var numbers = memberships.Select(m => m.Number).ToHashSet(StringComparer.OrdinalIgnoreCase);
            Check((selection.MembershipIds ?? []).All(ids.Contains)
                && (selection.MemberNumbers ?? []).All(n => numbers.Contains(n.Trim())),
                "One or more selected memberships were unavailable. Check the numbers, region or club, and filters.", 409);
            var job = new IdCardJob
            {
                TenantId = w.TenantId, OrgId = selection.OrgId, CreatorId = w.UserId,
                TemplateVersionId = template!.Value, Format = "SharingPdf",
                Status = "Queued", ReuseIssued = reuseIssued, Total = memberships.Count,
            };
            s.Db.IdCardJobs.Add(job);
            s.Db.IdCardJobItems.AddRange(memberships.Select((m, ordinal) => new IdCardJobItem
            {
                TenantId = w.TenantId, JobId = job.Id, MembershipId = m.Id, Ordinal = ordinal,
            }));
            s.Audit(w.TenantId, job.OrgId, w.UserId, "bulk.share-queue", job.Id, job.Total.ToString());
            await s.Db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Accepted(value: job);
        });
        api.MapPost("/sharing-pdf", async (IdCardSelection selection, IdCardService s, bool individual = false, bool reuseIssued = false) =>
        {
            var w = await s.Workspace("cards.bulk");
            await s.Governance.Scope(w, selection.OrgId);
            Check(selection.Search.Length <= 100, "Search too long.");
            var prepare = !reuseIssued && (await s.A.Grants(w)).Contains("cards.issue");
            var now = DateTimeOffset.UtcNow;
            var memberships = await Selection(s, w, selection)
                .Where(m => m.Status == "Active" && (m.EndsAt == null || m.EndsAt > now))
                .Include(m => m.Person).Include(m => m.Club).Include(m => m.Category)
                .OrderBy(m => m.Club.Name).ThenBy(m => m.ClubId).ThenBy(m => m.Number).ThenBy(m => m.Id)
                .Take(1001).ToListAsync();
            Check(memberships.Count is > 0 and <= 1000, "Select 1–1,000 active members for a PDF.");
            Check(!individual || memberships.Count == 1, "Select a single membership number for an individual card.");
            var matchedIds = memberships.Select(m => m.Id).ToHashSet();
            var matchedNumbers = memberships.Select(m => m.Number).ToHashSet(StringComparer.OrdinalIgnoreCase);
            Check((selection.MembershipIds ?? []).All(matchedIds.Contains)
                && (selection.MemberNumbers ?? []).All(n => matchedNumbers.Contains(n.Trim())),
                "One or more selected memberships were unavailable. Check the numbers, region or club, and filters.", 409);
            var selectedIds = matchedIds.ToList();
            await using var transaction = prepare ? await s.A.Mutation(w) : null;
            if (prepare)
            {
                var withHistory = (await s.Db.DigitalCards.Where(c => c.TenantId == w.TenantId
                    && selectedIds.Contains(c.MembershipId)).Select(c => c.MembershipId)
                    .Distinct().ToListAsync()).ToHashSet();
                foreach (var member in memberships.Where(m => !withHistory.Contains(m.Id)).OrderBy(m => m.Id))
                    await s.EnsureStandardCard(member);
            }
            var current = await s.Db.DigitalCards.AsNoTracking()
                .Where(c => c.TenantId == w.TenantId && selectedIds.Contains(c.MembershipId)
                    && c.RevokedAt == null && (c.ExpiryAt == null || c.ExpiryAt > now)
                    && (c.State == "Legacy" && c.TemplateVersionId == null
                        || c.State == "Issued" && c.TemplateVersionId != null && c.Files != "{}"))
                .ToDictionaryAsync(c => c.MembershipId);
            Check(current.Count == memberships.Count,
                "Some selected members have no current downloadable card. Review expired or revoked cards, or narrow the selection.", 409);
            foreach (var card in current.Values.Where(card => card.State == "Issued"))
            {
                var file = Unpack<IdCardFiles>(card.Files).Pdf;
                Check(file != "" && File.Exists(s.Storage.PathFor(file)), "An issued PDF is missing. Contact your administrator.", 409);
            }
            if (transaction != null) await transaction.CommitAsync();
            using var pdf = new PdfDocument();
            var standard = await s.StandardDesign(w.TenantId);
            foreach (var club in memberships.GroupBy(m => m.ClubId))
            {
                var startingPage = pdf.PageCount;
                var standardCards = new List<IdCardSnapshot>();
                foreach (var member in club)
                {
                    var card = current[member.Id];
                    if (card.State == "Legacy")
                        standardCards.Add(await s.StandardCardSnapshot(member, card));
                    else
                    {
                        var file = Unpack<IdCardFiles>(card.Files).Pdf;
                        Check(file != "" && File.Exists(s.Storage.PathFor(file)), "An issued PDF is missing. Contact your administrator.", 409);
                        using var source = PdfReader.Open(s.Storage.PathFor(file), PdfDocumentOpenMode.Import);
                        foreach (var page in source.Pages) pdf.AddPage(page);
                    }
                }
                if (standardCards.Count > 0)
                {
                    using var pages = new MemoryStream();
                    if (individual)
                        s.Renderer.Pdf(pages, standard, standardCards.Single());
                    else
                        s.Renderer.Print(pages, standard, standardCards,
                            new IdCardPrintLayout(Sides: standard.Design.DoubleSided ? "Duplex" : "Front", CropMarks: false));
                    pages.Position = 0;
                    using var source = PdfReader.Open(pages, PdfDocumentOpenMode.Import);
                    foreach (var page in source.Pages) pdf.AddPage(page);
                }
                pdf.Outlines.Add(club.First().Club.Name, pdf.Pages[startingPage]);
            }
            using var output = new MemoryStream();
            pdf.Save(output, false);
            s.Audit(w.TenantId, selection.OrgId, w.UserId, "bulk.share-pdf", selection.OrgId, memberships.Count.ToString());
            await s.Db.SaveChangesAsync();
            return Results.File(output.ToArray(), "application/pdf", "membership-cards.pdf");
        });
        api.MapPost(
            "/bulk-preview",
            async (IdCardSelection i, IdCardService s) =>
            {
                var w = await s.Workspace("cards.bulk");
                await s.Governance.Scope(w, i.OrgId);
                Check(i.Search.Length <= 100, "Search too long.");
                var q = Selection(s, w, i);
                var now = DateTimeOffset.UtcNow;
                return new
                {
                    total = await q.CountAsync(),
                    eligible = await q.CountAsync(m =>
                        m.Status == "Active" && (m.EndsAt == null || m.EndsAt > now)
                    ),
                    missingPhotos = await q.CountAsync(m => m.Person.Photo == null),
                    missingIds = await q.CountAsync(m => m.Number == ""),
                    expired = await q.CountAsync(m => m.EndsAt <= now || m.Status != "Active"),
                    alreadyIssued = await q.CountAsync(m =>
                        s.Db.DigitalCards.Any(c =>
                            c.MembershipId == m.Id
                            && c.RevokedAt == null
                            && (
                                c.State == "Issued" || c.State == "Generated" || c.State == "Legacy"
                            )
                        )
                    ),
                    limit = 10000,
                    policy = "Ineligible memberships are excluded. Every generated official card requires independent job approval. Missing required data fails that item.",
                };
            }
        );
        api.MapPost(
            "/bulk-jobs",
            async (IdCardJobInput i, IdCardService s) =>
            {
                var w = await s.Workspace("cards.bulk");
                Check(
                    i.ReuseIssued || (await s.A.Grants(w)).Contains("cards.issue"),
                    "Issuance permission required.",
                    403
                );
                await s.Governance.Scope(w, i.Selection.OrgId);
                Check(
                    i.Selection.Search.Length <= 100
                        && new[]
                        {
                            "Zip",
                            "Pdf",
                            "Print",
                            "FrontImages",
                            "BackImages",
                            "Pairs",
                        }.Contains(i.Format),
                    "Invalid selection/output."
                );
                var v = await s.Version(i.TemplateVersionId, w);
                var d = Unpack<IdCardPublished>(v.Layout).Design;
                var print = i.Print ?? new();
                IdCardDesign.Positions(d, print, false);
                IdCardDesign.Positions(d, print, true);
                if (i.Format == "BackImages")
                    Check(d.DoubleSided, "Template has no back side.");
                var q = Selection(s, w, i.Selection)
                    .Where(m =>
                        m.Status == "Active"
                        && (m.EndsAt == null || m.EndsAt > DateTimeOffset.UtcNow)
                    );
                Check(!(i.ReuseIssued&&i.Selection.Reissue),"Choose existing-card export or replacement issuance, not both.");
                if(i.ReuseIssued)q=q.Where(m=>s.Db.DigitalCards.Any(c=>c.MembershipId==m.Id&&c.TemplateVersionId==v.Id&&c.State=="Issued"&&c.RevokedAt==null&&c.ExpiryAt>DateTimeOffset.UtcNow));
                if (!i.Selection.Reissue && !i.ReuseIssued)
                    q = q.Where(m =>
                        !s.Db.DigitalCards.Any(c =>
                            c.MembershipId == m.Id
                            && c.RevokedAt == null
                            && (
                                c.State == "Issued" || c.State == "Generated" || c.State == "Legacy"
                            )
                        )
                    );
                var ids = await q.OrderBy(m => m.ClubId)
                    .ThenBy(m => m.Number)
                    .ThenBy(m => m.Id)
                    .Select(m => m.Id)
                    .Take(10001)
                    .ToListAsync();
                Check(
                    ids.Count is > 0 and <= 10000,
                    "Select 1–10,000 eligible memberships. Existing cards require explicit replacement."
                );
                Check(
                    i.Format is not ("Pdf" or "Print") || ids.Count <= 1000,
                    "Single PDF outputs are bounded to 1,000 cards; use ZIP/images for larger jobs."
                );
                await using var tx = await s.A.Mutation(w);
                var job = new IdCardJob
                {
                    TenantId = w.TenantId,
                    OrgId = i.Selection.OrgId,
                    CreatorId = w.UserId,
                    TemplateVersionId = v.Id,
                    Format = i.Format,
                    PrintLayout = Pack(print),
                    Reissue = i.Selection.Reissue,
                    ReuseIssued = i.ReuseIssued,
                    Total = ids.Count,
                };
                s.Db.IdCardJobs.Add(job);
                s.Db.IdCardJobItems.AddRange(
                    ids.Select(
                        (id, n) =>
                            new IdCardJobItem
                            {
                                TenantId = w.TenantId,
                                JobId = job.Id,
                                MembershipId = id,
                                Ordinal = n,
                            }
                    )
                );
                var r = await s.Governance.Request(
                    w,
                    job.OrgId,
                    "IdCardBatch",
                    "Generate " + ids.Count + " official membership cards",
                    Pack(
                        new IdCardReview(
                            job.Id,
                            Hash(
                                job.TemplateVersionId
                                    + ":"
                                    + job.Total
                                    + ":"
                                    + job.PrintLayout
                                    + ":"
                                    + job.Format
                                    + ":"
                                    + job.Reissue
                                    + (job.ReuseIssued?":Existing":"")
                            )
                        )
                    )
                );
                job.RequestId = r.Id;
                await s.Governance.Submit(r, w);
                s.Audit(
                    w.TenantId,
                    job.OrgId,
                    w.UserId,
                    "bulk.submit",
                    job.Id,
                    ids.Count.ToString()
                );
                await s.Db.SaveChangesAsync();
                await tx.CommitAsync();
                return new { job, request = r };
            }
        );
        api.MapGet(
            "/bulk-jobs",
            async (IdCardService s) =>
            {
                var w = await s.Workspace("cards.bulk");
                return await s
                    .Db.IdCardJobs.Where(j =>
                        j.TenantId == w.TenantId && s.A.VisibleIds(w).Contains(j.OrgId)
                    )
                    .OrderByDescending(j => j.CreatedAt)
                    .Take(100)
                    .ToListAsync();
            }
        );
        api.MapGet(
            "/bulk-jobs/{id:guid}",
            async (Guid id, IdCardService s, int after = -1) =>
            {
                var j = await Job(id, s);
                var items = await s
                    .Db.IdCardJobItems.Where(i => i.JobId == id && i.Ordinal > after)
                    .OrderBy(i => i.Ordinal)
                    .Take(100)
                    .ToListAsync();
                return new
                {
                    job = j,
                    items,
                    next = items.Count == 100 ? items[^1].Ordinal : (int?)null,
                };
            }
        );
        api.MapPost(
            "/bulk-jobs/{id:guid}/cancel",
            async (Guid id, IdCardService s) =>
            {
                var w = await s.Workspace("cards.bulk");
                var j = await Job(id, s);
                await using var tx = await s.A.Mutation(w);
                await s.Db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(511109)");
                await s.Db.Entry(j).ReloadAsync();
                Check(
                    j.Status is "Queued" or "Running" or "Pending Approval",
                    "Job already terminal.",
                    409
                );
                j.CancelRequested = true;
                j.Status = "Cancelled";
                j.Version++;
                s.Audit(w.TenantId, j.OrgId, w.UserId, "bulk.cancel", id);
                await s.Db.SaveChangesAsync();
                await tx.CommitAsync();
                return j;
            }
        );
        api.MapPost(
            "/bulk-jobs/{id:guid}/retry",
            async (Guid id, IdCardService s) =>
            {
                var w = await s.Workspace("cards.bulk");
                var j = await Job(id, s);
                Check(
                    j.Status is "Completed with errors" or "Failed"
                        && j.ExpiresAt > DateTimeOffset.UtcNow,
                    "Only failed, unexpired jobs may be retried.",
                    409
                );
                await using var tx = await s.A.Mutation(w);
                await s.Db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(511109)");
                await s
                    .Db.IdCardJobItems.Where(i => i.JobId == id && i.Status == "Failed")
                    .ExecuteUpdateAsync(u =>
                        u.SetProperty(i => i.Status, "Pending").SetProperty(i => i.Error, "")
                    );
                j.Status = "Queued";
                j.Failed = 0;
                j.Error = "";
                j.OutputKey = "";
                j.Version++;
                s.Audit(w.TenantId, j.OrgId, w.UserId, "bulk.retry", id);
                await s.Db.SaveChangesAsync();
                await tx.CommitAsync();
                return j;
            }
        );
        api.MapGet(
            "/bulk-jobs/{id:guid}/download",
            async (Guid id, IdCardService s) =>
            {
                var w = await s.Workspace("cards.bulk");
                var j = await Job(id, s);
                Check(
                    j.Status is "Completed" or "Completed with errors"
                        && j.ExpiresAt > DateTimeOffset.UtcNow
                        && j.OutputKey != "",
                    "Output unavailable or expired.",
                    409
                );
                var ids = s.A.VisibleIds(w);
                var invalid = await (
                    from i in s.Db.IdCardJobItems
                    join m in s.Db.Memberships on i.MembershipId equals m.Id
                    join c in s.Db.DigitalCards on i.CardId equals c.Id
                    where
                        i.JobId == id
                        && i.Status == "Succeeded"
                        && (
                            !ids.Contains(m.ClubId)
                            || m.Status != "Active"
                            || m.EndsAt <= DateTimeOffset.UtcNow
                            || c.RevokedAt != null
                            || (c.State != "Issued" && !(j.Format == "SharingPdf" && c.State == "Legacy"))
                            || c.ExpiryAt <= DateTimeOffset.UtcNow
                        )
                    select i.Id
                ).AnyAsync();
                Check(
                    !invalid,
                    "Output contains cards no longer current or within scope; create a fresh authorized job.",
                    409
                );
                Check(File.Exists(s.Storage.PathFor(j.OutputKey)), "Download file is unavailable. Generate a fresh PDF.", 409);
                s.Audit(w.TenantId, j.OrgId, w.UserId, "bulk.download", id, j.Success.ToString());
                await s.Db.SaveChangesAsync();
                return Results.File(
                    s.Storage.PathFor(j.OutputKey),
                    j.Format is "Pdf" or "Print" or "SharingPdf" ? "application/pdf" : "application/zip",
                    "id-cards-" + j.Id + (j.Format is "Pdf" or "Print" or "SharingPdf" ? ".pdf" : ".zip"),
                    enableRangeProcessing: true
                );
            }
        );
    }

    static void MapPrint(RouteGroupBuilder api)
    {
        api.MapGet(
            "/print-presets",
            async (IdCardService s) =>
            {
                var w = await s.Workspace("members.cards");
                return await s
                    .Db.IdCardPrintPresets.Where(p =>
                        p.TenantId == w.TenantId && s.A.VisibleIds(w).Contains(p.OrgId)
                    )
                    .OrderBy(p => p.Name)
                    .Take(100)
                    .ToListAsync();
            }
        );
        api.MapPost(
            "/print-presets",
            async (IdCardPresetInput i, IdCardService s) =>
            {
                var w = await s.Workspace("cards.design");
                await s.Governance.Scope(w, i.OrgId);
                IdCardDesign.Positions(IdCardDesign.Default(), i.Layout, false);
                IdCardDesign.Positions(IdCardDesign.Default(), i.Layout, true);
                Check(i.Name.Length is > 0 and <= 120, "Invalid preset name.");
                var p = new IdCardPrintPreset
                {
                    TenantId = w.TenantId,
                    OrgId = i.OrgId,
                    Name = i.Name,
                    Layout = Pack(i.Layout),
                };
                s.Db.IdCardPrintPresets.Add(p);
                s.Audit(w.TenantId, i.OrgId, w.UserId, "print.preset", p.Id);
                await s.Db.SaveChangesAsync();
                return p;
            }
        );
        api.MapPost(
            "/print-preview",
            async (IdCardPresetInput i, IdCardService s) =>
            {
                var w = await s.Workspace("cards.design");
                await s.Governance.Scope(w, i.OrgId);
                var d = (await s.StandardDesign(w.TenantId)).Design;
                return new
                {
                    front = IdCardDesign.Positions(d, i.Layout, false),
                    back = IdCardDesign.Positions(d, i.Layout, true),
                    card = d,
                    preset = i.Layout,
                };
            }
        );
    }

    static void MapVerification(WebApplication app)
    {
        app.MapGet(
                "/api/v1/public/id-cards/verify/{token}",
                async (string token, Db db) =>
                {
                    Check(token.Length == 64, "Invalid verification token.");
                    var c = await db
                        .DigitalCards.AsNoTracking()
                        .SingleOrDefaultAsync(c => c.TokenHash == Hash(token));
                    if (c == null)
                    {
                        db.DigitalCardVerifications.Add(new() { Valid = false });
                        await db.SaveChangesAsync();
                        return Results.Ok(new { valid = false, status = "Unrecognized" });
                    }
                    var m = await db
                        .Memberships.Include(m => m.Person)
                            .ThenInclude(p => p.Privacy)
                        .Include(m => m.Club)
                        .SingleAsync(m => m.Id == c.MembershipId && m.TenantId == c.TenantId);
                    var valid =
                        c.State == "Issued"
                        && c.RevokedAt == null
                        && c.ExpiryAt > DateTimeOffset.UtcNow
                        && m.Status == "Active"
                        && (m.EndsAt == null || m.EndsAt > DateTimeOffset.UtcNow)
                        && m.Club.Status == "Active";
                    db.DigitalCardVerifications.Add(new() { CardId = c.Id, Valid = valid });
                    await db.SaveChangesAsync();
                    return Results.Ok(
                        new
                        {
                            valid,
                            status = IdCardService.Status(c),
                            serial = c.Serial,
                            name = m.Person.Privacy.CardNameVisible && c.Snapshot != "{}"
                                ? Unpack<IdCardSnapshot>(c.Snapshot)
                                    .Values.GetValueOrDefault("member.full_name")
                                : "Verified member",
                            club = m.Club.Name,
                            association = await db
                                .Tenants.Where(t => t.Id == c.TenantId)
                                .Select(t => t.Name)
                                .SingleAsync(),
                            expiresAt = c.ExpiryAt,
                        }
                    );
                }
            )
            .RequireRateLimiting("cards");
    }
}
