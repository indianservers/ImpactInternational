using System.IO.Compression;
using System.Text;
using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualBasic.FileIO;
using static Clubs.Access;

namespace Clubs;

public record TabularData(string[] Headers, List<string[]> Rows);

public record ImportMapping(Dictionary<string, string> Fields);

public record ImportResolution(
    Guid RowId,
    bool CreateSeparate = false,
    Guid? ExistingPersonId = null,
    bool Skip = false
);

public record ResolveImport(ImportResolution[] Rows);

public record ExportInput(
    string Format = "csv",
    string[]? Columns = null,
    Guid[]? SelectedIds = null,
    string? Search = null,
    string? Statuses = null,
    Guid? ClubId = null,
    Guid? CategoryId = null,
    string? City = null,
    string? Profession = null,
    string? Industry = null,
    string? Expertise = null,
    string? Office = null,
    Guid? RegionId = null, Guid? DistrictId = null, Guid? ZoneId = null, string? MembershipType = null, DateOnly? JoinedFrom = null, DateOnly? JoinedTo = null, DateOnly? RenewalFrom = null, DateOnly? RenewalTo = null, string Sort = "number", Guid? NationalId=null,string? Country=null,string? State=null
);

public static class MembershipImport
{
    public static readonly string[] Fields =
    [
        "name",
        "email",
        "phone",
        "city",
        "country",
        "clubCode",
        "categoryCode",
        "joinedAt",
        "profession",
        "industry",
        "benevolentFund",
    ];

    public static TabularData Parse(
        byte[] payload,
        string fileName,
        int maxRows = 10000,
        bool preview = false
    )
    {
        Check(payload.Length is > 0 and <= 10485760, "Import files must be 10 MB or smaller.");
        var rows = new List<string[]>();
        string[] headers;
        if (fileName.EndsWith(".csv", StringComparison.OrdinalIgnoreCase))
        {
            using var stream = new MemoryStream(payload);
            using var parser = new TextFieldParser(stream, Encoding.UTF8, true)
            {
                TextFieldType = FieldType.Delimited,
                HasFieldsEnclosedInQuotes = true,
                TrimWhiteSpace = true,
            };
            parser.SetDelimiters(",");
            headers = parser.ReadFields() ?? [];
            while (!parser.EndOfData)
            {
                var fields = parser.ReadFields() ?? [];
                if (fields.All(string.IsNullOrWhiteSpace))
                    continue;
                Check(
                    fields.Length <= headers.Length,
                    "A CSV row has more columns than its header."
                );
                rows.Add(
                    fields.Concat(Enumerable.Repeat("", headers.Length - fields.Length)).ToArray()
                );
                if (rows.Count > maxRows)
                {
                    Check(preview, "Limit each import job to 10,000 rows.");
                    rows.RemoveAt(rows.Count - 1);
                    break;
                }
            }
        }
        else
        {
            Check(
                fileName.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase),
                "Only CSV and .xlsx workbooks are supported."
            );
            using (var zip = new ZipArchive(new MemoryStream(payload), ZipArchiveMode.Read))
            {
                Check(
                    zip.Entries.Count <= 2000
                        && zip.Entries.Sum(x => x.Length) <= 52428800
                        && !zip.Entries.Any(x =>
                            x.FullName.EndsWith(
                                "vbaProject.bin",
                                StringComparison.OrdinalIgnoreCase
                            )
                        ),
                    "The workbook is too large or contains macros."
                );
            }
            using var workbook = new XLWorkbook(new MemoryStream(payload));
            var sheet = workbook.Worksheets.First();
            var used = sheet.RangeUsed();
            Check(used != null, "Workbook is empty.");
            Check(used.ColumnCount() <= 30, "Limit imports to 30 columns.");
            headers = Enumerable
                .Range(1, used.ColumnCount())
                .Select(i => Cell(sheet.Cell(used.FirstRow().RowNumber(), i)))
                .ToArray();
            foreach (var row in used.RowsUsed().Skip(1))
            {
                rows.Add(
                    Enumerable.Range(1, headers.Length).Select(i => Cell(row.Cell(i))).ToArray()
                );
                if (rows.Count > maxRows)
                {
                    Check(preview, "Limit each import job to 10,000 rows.");
                    rows.RemoveAt(rows.Count - 1);
                    break;
                }
            }
        }
        headers = headers.Select(x => x.Trim()).ToArray();
        Check(
            headers.Length is > 0 and <= 30
                && headers.All(x => x.Length is > 0 and <= 100)
                && headers.Distinct(StringComparer.OrdinalIgnoreCase).Count() == headers.Length,
            "Use 1–30 unique, nonempty column headings."
        );
        Check(
            rows.All(r => r.All(v => v.Length <= 2000)),
            "Cell values cannot exceed 2,000 characters."
        );
        return new(headers, rows);
    }

    private static string Cell(IXLCell cell)
    {
        Check(!cell.HasFormula, "Formula cells are not accepted. Upload values only.");
        return cell.DataType == XLDataType.DateTime
            ? cell.GetDateTime().ToString("yyyy-MM-dd")
            : cell.GetString();
    }

    public static Dictionary<string, string> Values(
        string[] headers,
        string[] row,
        Dictionary<string, string> mapping
    ) =>
        mapping.ToDictionary(
            k => k.Key,
            k =>
            {
                var index = Array.IndexOf(headers, k.Value);
                return index >= 0 && index < row.Length ? row[index].Trim() : "";
            }
        );

    internal static bool? BenevolentFund(Dictionary<string, string> values) =>
        values.GetValueOrDefault("benevolentFund", "").Trim().ToLowerInvariant() switch
        {
            "" => null,
            "yes" or "y" or "true" or "1" => true,
            "no" or "n" or "false" or "0" => false,
            _ => throw new ApiError(400, "Benevolent Fund must be Yes, No, or blank."),
        };

    public static PersonInput Person(Dictionary<string, string> v) =>
        new(
            v.GetValueOrDefault("name", ""),
            v.GetValueOrDefault("name", ""),
            Profession: v.GetValueOrDefault("profession", ""),
            Industry: v.GetValueOrDefault("industry", ""),
            Contacts: new[]
            {
                new ContactInput("Email", "Personal", v.GetValueOrDefault("email", "")),
                new ContactInput("Phone", "Personal", v.GetValueOrDefault("phone", "")),
            }
                .Where(x => x.Value != "")
                .ToArray(),
            Addresses:
            [
                new(
                    v.GetValueOrDefault("country", ""),
                    "",
                    v.GetValueOrDefault("city", ""),
                    "",
                    ""
                ),
            ]
        );

    public static void MapMemberImports(this RouteGroupBuilder api)
    {
        api.MapBulkImportTools();
        api.MapPost(
                "/membership/imports",
                async (
                    IFormFile file,
                    [Microsoft.AspNetCore.Mvc.FromForm] Guid? clubId,
                    [Microsoft.AspNetCore.Mvc.FromForm] Guid categoryId,
                    [Microsoft.AspNetCore.Mvc.FromForm] string requestKey,
                    MembershipService s
                ) =>
                {
                    var w = await s.Access.Workspace("members.import");
                    Check(
                        requestKey.Length is >= 8 and <= 100,
                        "An import idempotency key is required."
                    );
                    var scopeOrgId = clubId ?? w.OrgId;
                    Check(
                        await s.Access.Visible(w).AnyAsync(x => x.Id == scopeOrgId),
                        "Club outside scope.",
                        403
                    );
                    if (clubId.HasValue)
                        await s.Club(scopeOrgId, w.TenantId);
                    else
                        Check(!await s.Access.Visible(w).AnyAsync(x => x.Id == scopeOrgId
                            && s.Db.Levels.Any(l => l.Id == x.LevelId && l.IsClub)),
                            "Choose a default club when importing from a club workspace.");
                    await s.Category(categoryId, w.TenantId);
                    Check(file.Length is > 0 and <= 10485760, "File must be 10 MB or smaller.");
                    using var ms = new MemoryStream();
                    await file.CopyToAsync(ms);
                    var payload = ms.ToArray();
                    var hash = Convert.ToHexString(
                        System.Security.Cryptography.SHA256.HashData(payload)
                    );
                    await using var tx = await s.Access.Mutation(w);
                    var previous = await s.Db.MemberImportJobs.SingleOrDefaultAsync(x =>
                        x.TenantId == w.TenantId
                        && x.CreatorId == w.UserId
                        && x.RequestKey == requestKey
                    );
                    if (previous != null)
                    {
                        Check(
                            previous.Hash == hash
                                && previous.ClubId == scopeOrgId
                                && previous.CategoryId == categoryId,
                            "This idempotency key belongs to another import.",
                            409
                        );
                        return Results.Ok(new { previous.Id, previous.Status });
                    }
                    TabularData preview;
                    try
                    {
                        preview = Parse(payload, file.FileName, 50, true);
                    }
                    catch (ApiError)
                    {
                        throw;
                    }
                    catch
                    {
                        throw new ApiError(
                            400,
                            "The file could not be read as safe CSV or Excel data."
                        );
                    }
                    var job = new MemberImportJob
                    {
                        TenantId = w.TenantId,
                        ScopeAssignmentId = w.Id,
                        CreatorId = w.UserId,
                        ClubId = scopeOrgId,
                        CategoryId = categoryId,
                        FileName = Path.GetFileName(file.FileName),
                        Payload = payload,
                        Hash = hash,
                        RequestKey = requestKey,
                        Headers = JsonSerializer.Serialize(preview.Headers),
                    };
                    s.Db.MemberImportJobs.Add(job);
                    await s.Access.Log(w, "member.import.upload", job.Id.ToString(), JsonSerializer.Serialize(new { job.FileName, job.Hash, job.ClubId, job.CategoryId }));
                    await tx.CommitAsync();
                    return Results.Ok(
                        new
                        {
                            job.Id,
                            job.Status,
                            preview.Headers,
                            preview.Rows,
                        }
                    );
                }
            )
            .DisableAntiforgery();
        api.MapGet(
            "/membership/imports",
            async (MembershipService s) =>
            {
                var w = await s.Access.Workspace("members.import");
                return await s
                    .Db.MemberImportJobs.Where(x =>
                        x.TenantId == w.TenantId && s.Access.Visible(w).Any(o => o.Id == x.ClubId)
                    )
                    .OrderByDescending(x => x.CreatedAt)
                    .Select(x => new
                    {
                        x.Id,
                        x.FileName,
                        x.Status,
                        x.TotalRows,
                        x.ProcessedRows,
                        x.ImportedRows,
                        x.Error,
                        x.CreatedAt,
                        x.CompletedAt,
                    })
                    .Take(100)
                    .ToListAsync();
            }
        );
        api.MapGet(
            "/membership/imports/{id:guid}",
            async (Guid id, MembershipService s, int page = 1) =>
            {
                var (w, job) = await Job(id, s);
                var grants = await s.Access.Grants(w);
                Check(
                    job.CreatorId == w.UserId || grants.Contains("members.contacts.view"),
                    "Only the uploader or a contact-authorized officer can inspect imported personal data.",
                    403
                );
                return new
                {
                    job.Id,
                    job.FileName,
                    job.Status,
                    job.Headers,
                    job.Mapping,
                    job.TotalRows,
                    skippedRows = await s.Db.MemberImportRows.CountAsync(r => r.JobId == id && r.Status == "Skipped"),
                    job.Hash,
                    creator = await s.Db.Users.Where(u => u.Id == job.CreatorId).Select(u => u.Name).FirstOrDefaultAsync(),
                    job.ProcessedRows,
                    job.ImportedRows,
                    job.Error,
                    job.CreatedAt,
                    job.CompletedAt,
                    totalErrors = await s.Db.MemberImportRows.CountAsync(x =>
                        x.JobId == id && x.Status == "Invalid"
                    ),
                    totalReview = await s.Db.MemberImportRows.CountAsync(x =>
                        x.JobId == id && x.Status == "NeedsReview"
                    ),
                    rows = await s
                        .Db.MemberImportRows.Where(x => x.JobId == id)
                        .OrderBy(x => x.RowNumber)
                        .Skip((Math.Max(1, page) - 1) * 50)
                        .Take(50)
                        .ToListAsync(),
                };
            }
        );
        api.MapGet("/membership/imports/{id:guid}/accounts", async (Guid id, MembershipService service, string? status, int page = 1) =>
        {
            var (workspace, _) = await AccountImportJob(id, service);
            var db = service.Db;
            var now = DateTimeOffset.UtcNow;
            var accounts = db.Database.SqlQuery<ImportedAccountState>($"""
                SELECT m."Id" AS "MembershipId", CASE
                    WHEN p."UserId" IS NOT NULL THEN 'Linked'
                    WHEN emails.total = 0 THEN 'MissingEmail'
                    WHEN chosen.email IS NULL OR EXISTS (
                        SELECT 1 FROM "PersonContacts" other
                        WHERE other."PersonId" <> p."Id" AND other."Kind" = 'Email' AND other."NormalizedValue" = chosen.email
                    ) THEN 'ConflictingEmail'
                    WHEN EXISTS (SELECT 1 FROM "Users" u WHERE u."Email" = chosen.email) THEN 'ExistingAccount'
                    ELSE 'ReadyToLink'
                END AS "State"
                FROM "MemberImportRows" r
                JOIN "Memberships" m ON m."ImportRowId" = r."Id"
                JOIN "Persons" p ON p."Id" = m."PersonId"
                CROSS JOIN LATERAL (
                    SELECT count(DISTINCT c."NormalizedValue") AS total, min(c."NormalizedValue") AS any_email,
                        count(DISTINCT c."NormalizedValue") FILTER (WHERE lower(c."Label") LIKE 'primary%') AS primary_count,
                        min(c."NormalizedValue") FILTER (WHERE lower(c."Label") LIKE 'primary%') AS primary_email
                    FROM "PersonContacts" c
                    WHERE c."PersonId" = p."Id" AND c."Kind" = 'Email'
                        AND c."NormalizedValue" ~ '^[^[:space:]<>@]+@[^[:space:]<>@]+$'
                ) emails
                CROSS JOIN LATERAL (
                    SELECT CASE WHEN emails.total = 1 THEN emails.any_email
                        WHEN emails.primary_count = 1 THEN emails.primary_email END AS email
                ) chosen
                WHERE r."JobId" = {id}
                """);
            var results = from member in service.Scoped(workspace)
                          join row in db.MemberImportRows on member.ImportRowId equals row.Id
                          join account in accounts on member.Id equals account.MembershipId
                          where row.JobId == id
                          select new
                          {
                              row.RowNumber, membershipId = member.Id, member.Number,
                              name = member.Person.DisplayName, club = member.Club.Name, state = account.State,
                              eligible = account.State == "Linked" && member.Status == "Active" && member.Club.Status == "Active"
                                  && (member.EndsAt == null || member.EndsAt > now),
                          };
            var summary = await results.GroupBy(r => r.state).Select(g => new { state = g.Key, count = g.Count() }).ToListAsync();
            if (status == "issues") results = results.Where(r => r.state != "Linked");
            const int size = 50;
            page = Math.Clamp(page, 1, 10000);
            return new { summary, total = await results.CountAsync(), page, size,
                items = await results.OrderBy(r => r.RowNumber).Skip((page - 1) * size).Take(size).ToListAsync() };
        });
        api.MapPost("/membership/imports/{id:guid}/accounts/recheck", async (Guid id, MembershipService service) =>
        {
            var (workspace, _) = await AccountImportJob(id, service);
            await using var tx = await service.Access.Mutation(workspace);
            var people = await (from member in service.Scoped(workspace)
                                join row in service.Db.MemberImportRows on member.ImportRowId equals row.Id
                                where row.JobId == id && member.Person.UserId == null
                                select member.PersonId).Distinct().ToArrayAsync();
            await MemberAccounts.Provision(service.Db, people);
            await service.Access.Log(workspace, "member.import.accounts.rechecked", id.ToString());
            await service.Db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });
        api.MapPost(
            "/membership/imports/{id:guid}/mapping",
            async (Guid id, ImportMapping r, MembershipService s) =>
            {
                await using var tx = await s.Access.Mutation(await s.Access.Workspace("members.import"));
                var (w, job) = await Job(id, s);
                Check(
                    job.Status == "Uploaded",
                    "Mapping cannot change after validation starts.",
                    409
                );
                var headers = JsonSerializer.Deserialize<string[]>(job.Headers)!;
                Check(
                    r.Fields.ContainsKey("name")
                        && r.Fields.Keys.All(Fields.Contains)
                        && r.Fields.Values.All(headers.Contains),
                    "Map a name column and supported existing headings."
                );
                job.Mapping = JsonSerializer.Serialize(r.Fields);
                job.Status = "Validating";
                await s.Access.Log(w, "member.import.mapping", id.ToString(), job.Mapping);
                await tx.CommitAsync();
                return Results.Accepted(value: new { job.Id, job.Status });
            }
        );
        api.MapPost(
            "/membership/imports/{id:guid}/resolve",
            async (Guid id, ResolveImport r, MembershipService s) =>
            {
                await using var tx = await s.Access.Mutation(await s.Access.Workspace("members.import"));
                var (w, job) = await Job(id, s);
                Check(
                    job.Status == "NeedsReview",
                    "This import is not awaiting duplicate review.",
                    409
                );
                Check(r.Rows.Length is > 0 and <= 200, "Resolve 1–200 rows per request.");
                foreach (var decision in r.Rows)
                {
                    var row = await s.Db.MemberImportRows.SingleOrDefaultAsync(x =>
                        x.Id == decision.RowId && x.JobId == id
                    );
                    Check(
                        row != null && row.Status == "NeedsReview",
                        "Choose a row awaiting review."
                    );
                    Check(
                        (decision.Skip ? 1 : 0) + (decision.CreateSeparate ? 1 : 0) + (decision.ExistingPersonId != null ? 1 : 0) == 1,
                        "Choose exactly one: skip this row, create a separate person, or use an existing authorized person."
                    );
                    if (decision.ExistingPersonId != null)
                        Check(
                            await s.Scoped(w)
                                .AnyAsync(x => x.PersonId == decision.ExistingPersonId),
                            "Existing person outside scope.",
                            403
                        );
                    if (decision.ExistingPersonId != null)
                    {
                        var values = JsonSerializer.Deserialize<Dictionary<string, string>>(row.Data)!;
                        Check(!await s.Db.Memberships.AnyAsync(m => m.TenantId == w.TenantId && m.PersonId == decision.ExistingPersonId
                            && m.ClubId == Guid.Parse(values["clubId"]) && m.CategoryId == Guid.Parse(values["categoryId"])
                            && new[] { "Active", "Inactive", "Suspended", "Expired" }.Contains(m.Status)),
                            "This person already has this membership. Skip the duplicate row instead.", 409);
                    }
                    s.Db.Audits.Add(new Audit { TenantId = w.TenantId, OrgId = w.OrgId, ActorId = w.UserId,
                        Action = "member.import.row.reviewed", Resource = id.ToString(),
                        Changes = JsonSerializer.Serialize(new { row.RowNumber, decision.Skip, decision.CreateSeparate, decision.ExistingPersonId }) });
                    row.CreateSeparate = decision.CreateSeparate;
                    row.ExistingPersonId = decision.ExistingPersonId;
                    row.Status = decision.Skip ? "Skipped" : "Valid";
                    row.Error = "";
                }
                await s.Db.SaveChangesAsync();
                if (
                    !await s.Db.MemberImportRows.AnyAsync(x => x.JobId == id && x.Status != "Valid" && x.Status != "Skipped")
                )
                    job.Status = "Ready";
                await s.Access.Log(w, "member.import.duplicates.reviewed", id.ToString());
                await tx.CommitAsync();
                return Results.Ok(new { job.Id, job.Status });
            }
        );
        api.MapPost(
            "/membership/imports/{id:guid}/commit",
            async (Guid id, MembershipService s) =>
            {
                await using var tx = await s.Access.Mutation(await s.Access.Workspace("members.import"));
                var (w, job) = await Job(id, s);
                if (job.Status == "Completed")
                    return Results.Ok(
                        new
                        {
                            job.Id,
                            job.Status,
                            job.ImportedRows,
                        }
                    );
                Check(
                    job.Status == "Ready"
                        && !await s.Db.MemberImportRows.AnyAsync(x =>
                            x.JobId == id && x.Status != "Valid" && x.Status != "Skipped"
                        ),
                    "Every row must be valid and duplicate-reviewed before import.",
                    409
                );
                job.Status = "Queued";
                await s.Access.Log(w, "member.import.commit.request", id.ToString());
                await tx.CommitAsync();
                return Results.Accepted(value: new { job.Id, job.Status });
            }
        );
        api.MapPost(
            "/membership/imports/{id:guid}/cancel",
            async (Guid id, MembershipService s) =>
            {
                await using var tx = await s.Access.Mutation(await s.Access.Workspace("members.import"));
                var (w, job) = await Job(id, s);
                Check(
                    new[]
                    {
                        "Uploaded",
                        "Validating",
                        "NeedsReview",
                        "Ready",
                        "Queued",
                        "Failed",
                    }.Contains(job.Status),
                    "The final atomic commit has started, or this job is already complete.",
                    409
                );
                job.Status = "Cancelled";
                job.Payload = [];
                await s.Access.Log(w, "member.import.cancelled", id.ToString());
                await tx.CommitAsync();
                return Results.NoContent();
            }
        );
        api.MapPost(
            "/membership/imports/{id:guid}/retry",
            async (Guid id, MembershipService s) =>
            {
                await using var tx = await s.Access.Mutation(await s.Access.Workspace("members.import"));
                var (w, job) = await Job(id, s);
                Check(
                    job.Status == "Failed" && job.Payload.Length > 0 && job.ImportedRows == 0,
                    "Only a failed, uncommitted import with retained input can be retried.",
                    409
                );
                await s.Db.MemberImportRows.Where(x => x.JobId == id).ExecuteDeleteAsync();
                job.Status = "Validating";
                if (job.CreatorId == w.UserId)
                    job.ScopeAssignmentId = w.Id;
                job.ProcessedRows = 0;
                job.Error = "";
                job.LeaseId = null;
                job.LeaseUntil = null;
                await s.Access.Log(w, "member.import.retry", id.ToString());
                await tx.CommitAsync();
                return Results.Accepted(value: new { job.Id, job.Status });
            }
        );
        api.MapPost("/membership/export", Export);
    }

    private static async Task<(Assignment, MemberImportJob)> AccountImportJob(Guid id, MembershipService service)
    {
        var (workspace, job) = await Job(id, service);
        Check(job.Status == "Completed", "Account results are available after the import completes.", 409);
        Check(job.CreatorId == workspace.UserId || (await service.Access.Grants(workspace)).Contains("members.contacts.view"),
            "Only the uploader or a contact-authorized officer can inspect import accounts.", 403);
        return (workspace, job);
    }

    private sealed record ImportedAccountState(Guid MembershipId, string State);
    public static async Task<(Assignment, MemberImportJob)> Job(Guid id, MembershipService s)
    {
        var w = await s.Access.Workspace("members.import");
        var job = await s.Db.MemberImportJobs.SingleOrDefaultAsync(x =>
            x.Id == id && x.TenantId == w.TenantId && s.Access.Visible(w).Any(o => o.Id == x.ClubId)
        );
        Check(job != null, "Import outside authorized scope.", 404);
        return (w, job);
    }

    private static async Task<IResult> Export(ExportInput r, MembershipService s)
    {
        var w = await s.Access.Workspace("members.export");
        Check(r.Format is "csv" or "xlsx", "Choose CSV or Excel export.");
        var allowed = new[]
        {
            "number",
            "name",
            "club",
            "region",   "offices", "updatedAt", "renewalStatus",
            "category",
            "status",
            "city",
            "country",
            "joinedAt",
            "endsAt",
            "email",
            "phone",
            "profession",
            "industry",
        };
        var columns = (r.Columns ?? allowed.Take(9).ToArray()).Distinct().ToArray();
        Check(
            columns.Length > 0 && columns.All(allowed.Contains),
            "Choose permitted export columns."
        );
        Check(
            r.SelectedIds == null || r.SelectedIds.Length <= 10000,
            "Limit one export to 10,000 selected memberships."
        );
        var q = MembershipEndpoints.Filter(
            s,
            s.Scoped(w),
            r.Search,
            r.Statuses,
            r.ClubId,
            r.CategoryId,
            r.City,
            r.Profession,
            r.Industry,
            r.Expertise,
            r.Office, w
        );
        q = await RegionalDirectory.Filter(s, w, q, r.RegionId);
        q = await MembershipPresentation.Filter(s,w,q,r.DistrictId,r.ZoneId,r.MembershipType,r.JoinedFrom,r.JoinedTo,r.RenewalFrom,r.RenewalTo,r.NationalId,r.Country,r.State);
        if (r.SelectedIds != null)
            q = q.Where(x => r.SelectedIds.Contains(x.Id));
        Check(await q.CountAsync() <= 10000, "Narrow the filters to 10,000 memberships or fewer.");
        var grants = await s.Access.Grants(w);
        var rows = await s.Rows(
                MembershipPresentation.Sort(q,r.Sort).ThenBy(x=>x.Id),
                true,
                grants.Contains("members.contacts.view"),
                true,
                w.UserId
            )
            .ToListAsync();
        var places=await RegionalDirectory.Places(s,w.TenantId,rows.Select(r=>r.ClubId).Distinct().ToArray());
        var people=rows.Select(r=>r.PersonId).Distinct().ToArray();
        var offices=await GovernanceService.Current(s.Db).Where(o=>o.TenantId==w.TenantId&&people.Contains(o.PersonId)&&s.Access.Visible(w).Any(v=>v.Id==o.OrgId)).Select(o=>new{o.PersonId,o.PositionTitle}).ToListAsync();
        var data = rows.Select(x => new Dictionary<string, string>
            {
                { "number", x.Number },
                { "name", x.Name },
                { "club", x.Club },
                { "region",places[x.ClubId].Region },
                { "offices",string.Join(", ",offices.Where(o=>o.PersonId==x.PersonId).Select(o=>o.PositionTitle).Distinct()) },
                { "updatedAt",x.UpdatedAt.ToString("yyyy-MM-dd") }, { "renewalStatus",x.RenewalStatus },
                { "category", x.Category },
                { "status", x.Status },
                { "city", x.City },
                { "country", x.Country },
                { "joinedAt", x.JoinedAt.ToString("yyyy-MM-dd") },
                { "endsAt", x.EndsAt?.ToString("yyyy-MM-dd") ?? "" },
                { "email", x.Email ?? "" },
                { "phone", x.Phone ?? "" },
                { "profession", x.Profession ?? "" },
                { "industry", x.Industry ?? "" },
            })
            .ToList();
        await s.Access.Log(w, "member.export", rows.Count.ToString(), string.Join(',', columns));
        if (r.Format == "csv")
        {
            string Quote(string value) => "\"" + Safe(value).Replace("\"", "\"\"") + "\"";
            var text =
                string.Join(',', columns.Select(Quote))
                + "\r\n"
                + string.Join(
                    "\r\n",
                    data.Select(row => string.Join(',', columns.Select(c => Quote(row[c]))))
                );
            return Results.File(
                Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(text)).ToArray(),
                "text/csv",
                "members.csv"
            );
        }
        using var workbook = new XLWorkbook();
        var sheet = workbook.AddWorksheet("Members");
        for (int i = 0; i < columns.Length; i++)
            sheet.Cell(1, i + 1).Value = columns[i];
        for (int row = 0; row < data.Count; row++)
        for (int col = 0; col < columns.Length; col++)
            sheet.Cell(row + 2, col + 1).Value = Safe(data[row][columns[col]]);
        sheet.SheetView.FreezeRows(1);
        sheet.Range(1, 1, Math.Max(1, data.Count + 1), columns.Length).SetAutoFilter();
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return Results.File(
            stream.ToArray(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "members.xlsx"
        );
    }

    public static string Safe(string text) =>
        text.TrimStart().StartsWith('=')
        || text.TrimStart().StartsWith('+')
        || text.TrimStart().StartsWith('-')
        || text.TrimStart().StartsWith('@')
        || text.StartsWith('\t')
        || text.StartsWith('\r')
            ? "'" + text
            : text;
}
