using System.Globalization;
using Microsoft.EntityFrameworkCore;
using static Clubs.Access;

namespace Clubs;

public class AnnualDuesSettings
{
    public Guid TenantId { get; set; }
    public int ExpiryMonth { get; set; } = 3;
    public int ExpiryDay { get; set; } = 31;
    public decimal FirstHalfFee { get; set; } = 500;
    public decimal SecondHalfFee { get; set; } = 250;
    public long Version { get; set; }
}

public class AnnualDuesPayment
{
    public Guid MembershipId { get; set; }
    public int CycleYear { get; set; }
    public decimal Amount { get; set; }
    public decimal? AssessedAmount { get; set; }
    public DateOnly PaidOn { get; set; }
}

public partial class Db
{
    public DbSet<AnnualDuesSettings> AnnualDuesSettings => Set<AnnualDuesSettings>();
    public DbSet<AnnualDuesPayment> AnnualDuesPayments => Set<AnnualDuesPayment>();

    private static void ConfigureAnnualDues(ModelBuilder model)
    {
        model.Entity<AnnualDuesSettings>().HasKey(x => x.TenantId);
        model.Entity<AnnualDuesSettings>().HasOne<Tenant>().WithOne().HasForeignKey<AnnualDuesSettings>(x => x.TenantId);
        model.Entity<AnnualDuesPayment>().HasKey(x => new { x.MembershipId, x.CycleYear });
        model.Entity<AnnualDuesPayment>().HasOne<Membership>().WithMany().HasForeignKey(x => x.MembershipId);
    }
}

public record AnnualDuesSettingsInput(int ExpiryMonth, int ExpiryDay, decimal FirstHalfFee, decimal SecondHalfFee, long Version);
public record AnnualDuesPaymentInput(bool? Paid, DateOnly? PaidOn = null, int? CycleYear = null, decimal? PresetAmount = null, decimal? ExpectedCollected = null, string? Method = null, string? Reference = null);
public record DuesQuickAmounts(decimal First, decimal Second);
public record DuesBulkMember(Guid Id, decimal ExpectedCollected);
public record DuesBulkPayment(DuesBulkMember[] Members, decimal PresetAmount, DateOnly PaidOn, int CycleYear, string Method, string? Reference = null);
public record AnnualDuesActivationInput(long Version);

public static class AnnualDues
{
    private static readonly TimeZoneInfo India = TimeZoneInfo.FindSystemTimeZoneById("Asia/Kolkata");
    private static readonly string[] CurrentStatuses = ["Active", "Inactive", "Suspended", "Expired"];
    private const string QuickAmountsKey = "annual-dues.quick-amounts";
    private static DuesQuickAmounts QuickAmounts(TenantSetting? row) =>
        row == null ? new(250m, 500m) : GovernanceService.Unpack<DuesQuickAmounts>(row.Value);
    private static Task<TenantSetting?> QuickAmountsRow(Db db, Guid tenant) =>
        db.TenantSettings.SingleOrDefaultAsync(s => s.TenantId == tenant && s.Key == QuickAmountsKey);

    public static Task<bool> Applies(Db db, Guid tenant) =>
        db.Tenants.AnyAsync(t => t.Id == tenant && t.Name == ImpactSetup.Name);

    public static DateOnly Today => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, India).DateTime);

    public static Task<AnnualDuesSettings?> StoredSettings(Db db, Guid tenant) =>
        db.AnnualDuesSettings.SingleOrDefaultAsync(x => x.TenantId == tenant);

    public static async Task<AnnualDuesSettings> Settings(Db db, Guid tenant) =>
        await StoredSettings(db, tenant) ?? new AnnualDuesSettings { TenantId = tenant };

    public static DateOnly CycleEnd(AnnualDuesSettings settings, DateOnly date)
    {
        var end = new DateOnly(date.Year, settings.ExpiryMonth, settings.ExpiryDay);
        return end < date ? end.AddYears(1) : end;
    }

    public static DateOnly SecondHalfStarts(DateOnly end) => end.AddYears(-1).AddDays(1).AddMonths(6);

    // Store the end of the selected calendar day in India.
    public static DateTimeOffset EndsAt(DateOnly end) =>
        new(TimeZoneInfo.ConvertTimeToUtc(end.AddDays(1).ToDateTime(TimeOnly.MinValue).AddMilliseconds(-1), India));

    public static async Task<DateTimeOffset?> InitialExpiry(Db db, Guid tenant, DateTimeOffset joined, int? validityMonths)
    {
        if (await Applies(db, tenant))
            return EndsAt(CycleEnd(await Settings(db, tenant), Today));
        return validityMonths.HasValue ? joined.AddMonths(validityMonths.Value) : null;
    }

    private static bool CanWrite(bool platformAdmin, string role) =>
        platformAdmin || role is "Regional President" or "Club President";

    private static async Task<Assignment> Workspace(Access access)
    {
        var workspace = await access.Workspace(DuesCenter.View);
        Check(await Applies(access.Db, workspace.TenantId), "Annual membership dues are unavailable in this association.", 404);
        return workspace;
    }

    private static IQueryable<Membership> Members(Access access, Assignment workspace)
    {
        var orgs = IciPolicy.FinanceUnits(access, workspace).Select(o => o.Id);
        return access.Db.Memberships.Where(m => m.TenantId == workspace.TenantId && orgs.Contains(m.ClubId));
    }

    public static void MapAnnualDues(this RouteGroupBuilder root)
    {
        var api = root.MapGroup("/finance/annual-dues");
        api.MapGet("/settings", async (Access access) =>
        {
            var workspace = await Workspace(access);
            var settings = await Settings(access.Db, workspace.TenantId);
            var today = Today;
            var end = CycleEnd(settings, today);
            var secondHalf = SecondHalfStarts(end);
            var administrator = (await access.User()).PlatformAdmin;
            var role = await IciPolicy.Role(access, workspace);
            var earliest = await Members(access, workspace).MinAsync(m => (DateTimeOffset?)m.JoinedAt);
            var firstReportYear = earliest.HasValue
                ? Math.Max(1901, Math.Min(end.Year - 1, CycleEnd(settings, DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(earliest.Value, India).DateTime)).Year))
                : end.Year;
            var visible = IciPolicy.FinanceUnits(access, workspace);
            var organizations = await access.Db.Orgs.Where(o => o.TenantId == workspace.TenantId
                    && (visible.Any(v => v.Id == o.Id) || visible.Any(v => v.Id == workspace.OrgId && v.ParentId == o.Id)))
                .Where(o => access.Db.Levels.Any(l => l.Id == o.LevelId && (l.Name == "Region" || l.Name == "Club")))
                .OrderBy(o => o.Name)
                .Select(o => new { o.Id, o.Name, o.ParentId, type = access.Db.Levels.Where(l => l.Id == o.LevelId).Select(l => l.Name).First() })
                .ToListAsync();
            return new
            {
                settings.ExpiryMonth, settings.ExpiryDay, settings.FirstHalfFee, settings.SecondHalfFee, settings.Version,
                expiryDate = end, today, firstReportYear, secondHalfStarts = secondHalf, currentFee = today < secondHalf ? settings.FirstHalfFee : settings.SecondHalfFee,
                canConfigure = administrator, canConfigureQuickAmounts = administrator || role == "National President",
                quickAmounts = QuickAmounts(await QuickAmountsRow(access.Db, workspace.TenantId)),
                canWrite = CanWrite(administrator, role) || role == "National Treasurer",
                canActivate = CanWrite(administrator, role), organizations,
            };
        });

        api.MapPut("/quick-amounts", async (DuesQuickAmounts input, Access access) =>
        {
            var w = await Workspace(access);
            Check((await access.User()).PlatformAdmin || await IciPolicy.Role(access, w) == "National President",
                "Only the Platform Admin or National President can change quick payment amounts.", 403);
            Check(input.First is > 0 and <= 10000000 && input.Second is > 0 and <= 10000000
                && input.First != input.Second && decimal.Round(input.First, 2) == input.First && decimal.Round(input.Second, 2) == input.Second,
                "Enter two different positive INR amounts with up to two decimal places.");
            await using var tx = await access.Mutation(w);
            var row = await QuickAmountsRow(access.Db, w.TenantId);
            var before = QuickAmounts(row);
            if (row == null)
            {
                row = new TenantSetting { TenantId = w.TenantId, Key = QuickAmountsKey };
                access.Db.TenantSettings.Add(row);
            }
            row.Value = GovernanceService.Pack(input);
            await access.Log(w, "annual-dues.quick-amounts", w.TenantId.ToString(), GovernanceService.Pack(new { before, after = input }));
            await tx.CommitAsync();
            return Results.NoContent();
        });

        api.MapPut("/settings", async (AnnualDuesSettingsInput input, Access access) =>
        {
            var workspace = await Workspace(access);
            Check((await access.User()).PlatformAdmin, "Only platform administrators can change dues settings.", 403);
            Check(input.ExpiryMonth is >= 1 and <= 12 && input.ExpiryDay >= 1
                && input.ExpiryDay <= DateTime.DaysInMonth(2025, input.ExpiryMonth), "Enter a valid annual expiry month and day.");
            Check(input.FirstHalfFee is >= 0 and <= 10000000 && input.SecondHalfFee is >= 0 and <= 10000000
                && decimal.Round(input.FirstHalfFee, 2) == input.FirstHalfFee
                && decimal.Round(input.SecondHalfFee, 2) == input.SecondHalfFee, "Enter valid INR amounts with up to two decimal places.");

            await using var transaction = await access.Mutation(workspace);
            var db = access.Db;
            var settings = await Settings(db, workspace.TenantId);
            Check(settings.Version == input.Version, "Dues settings changed. Refresh and try again.", 409);
            if (settings.Version == 0) db.AnnualDuesSettings.Add(settings);
            var today = Today;
            var oldEnd = CycleEnd(settings, today);
            settings.ExpiryMonth = input.ExpiryMonth;
            settings.ExpiryDay = input.ExpiryDay;
            settings.FirstHalfFee = input.FirstHalfFee;
            settings.SecondHalfFee = input.SecondHalfFee;
            settings.Version++;
            var newEnd = CycleEnd(settings, today);
            if (oldEnd != newEnd)
            {
                if (oldEnd.Year != newEnd.Year)
                {
                    var payments = db.AnnualDuesPayments.Where(p => p.CycleYear == oldEnd.Year
                        && db.Memberships.Any(m => m.Id == p.MembershipId && m.TenantId == workspace.TenantId));
                    Check(!await db.AnnualDuesPayments.AnyAsync(p => p.CycleYear == newEnd.Year
                        && payments.Any(current => current.MembershipId == p.MembershipId)),
                        "This change would overlap two cycles with recorded payments.", 409);
                    await payments.ExecuteUpdateAsync(update => update.SetProperty(p => p.CycleYear, newEnd.Year));
                }
                var end = EndsAt(newEnd);
                await db.Memberships.Where(m => m.TenantId == workspace.TenantId
                    && (m.Status == "Active" || m.Status == "Inactive" || m.Status == "Suspended"))
                    .ExecuteUpdateAsync(update => update.SetProperty(m => m.EndsAt, end)
                        .SetProperty(m => m.UpdatedAt, DateTimeOffset.UtcNow).SetProperty(m => m.Version, m => m.Version + 1));
            }
            await access.Log(workspace, "annual-dues.settings", workspace.TenantId.ToString(), System.Text.Json.JsonSerializer.Serialize(input));
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Results.NoContent();
        });

        api.MapGet("/members", Report);
        api.MapPut("/members/{id:guid}/payment", async (Guid id, AnnualDuesPaymentInput input, Access access) =>
        {
            Check(input.Paid.HasValue, "Choose Paid or Unpaid.");
            var w = await Workspace(access);
            var members = await PaymentMembers(access, w, input.Paid == true);
            await using var tx = await access.Mutation(w);
            var member = await members.SingleOrDefaultAsync(m => m.Id == id)
                ?? throw new ApiError(404, "Membership outside your scope.");
            await RecordPayment(access, w, member, input, await Settings(access.Db, w.TenantId));
            await tx.CommitAsync();
            return Results.NoContent();
        });

        api.MapPost("/bulk-payment", async (DuesBulkPayment input, Access access) =>
        {
            Check(input.Members is { Length: > 0 and <= 500 } && input.Members.All(m => m != null && m.Id != Guid.Empty && m.ExpectedCollected >= 0)
                && input.Members.Select(m => m.Id).Distinct().Count() == input.Members.Length, "Select 1 to 500 different memberships.");
            Check(input.PresetAmount > 0, "Choose a payment shortcut.");
            var w = await Workspace(access);
            var members = await PaymentMembers(access, w, true);
            var ids = input.Members.Select(m => m.Id).ToArray();
            await using var tx = await access.Mutation(w);
            var scoped = await members.Where(m => ids.Contains(m.Id)).ToDictionaryAsync(m => m.Id);
            Check(scoped.Count == ids.Length, "One or more memberships are outside your scope.", 404);
            var settings = await Settings(access.Db, w.TenantId);
            foreach (var selected in input.Members)
            {
                var member = scoped[selected.Id];
                try
                {
                    await RecordPayment(access, w, member,
                        new(true, input.PaidOn, input.CycleYear, input.PresetAmount, selected.ExpectedCollected, input.Method, input.Reference), settings);
                }
                catch (ApiError error)
                {
                    throw new ApiError(error.Status, $"No payments were saved. {member.Number}: {error.Message}");
                }
            }
            await tx.CommitAsync();
            return Results.NoContent();
        });

        api.MapPost("/members/{id:guid}/activate", async (Guid id, AnnualDuesActivationInput input, MembershipService service) =>
        {
            var access = service.Access;
            var workspace = await Workspace(access);
            Check(CanWrite((await access.User()).PlatformAdmin, await IciPolicy.Role(access, workspace)), "Activation requires a president or platform administrator.", 403);
            await using var transaction = await access.Mutation(workspace);
            await service.Lock(id);
            var member = await Members(access, workspace).Include(m => m.Person).SingleOrDefaultAsync(m => m.Id == id);
            Check(member != null, "Membership outside your scope.", 404);
            Check(member!.Version == input.Version, "Membership changed. Refresh and try again.", 409);
            Check(CurrentStatuses.Contains(member.Status), "This membership cannot be activated.", 409);
            var end = EndsAt(CycleEnd(await Settings(service.Db, workspace.TenantId), Today));
            if (member.Status != "Active")
            {
                member.EndsAt = end;
                await service.ChangeStatus(member, "Active", "Membership activated for annual dues cycle", workspace.UserId);
            }
            else if (member.EndsAt != end)
            {
                member.EndsAt = end;
                member.Version++;
                member.UpdatedAt = DateTimeOffset.UtcNow;
                service.History(member, member.Status, member.Status, "Membership activated for annual dues cycle", workspace.UserId, DateTimeOffset.UtcNow);
            }
            await service.Db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Results.NoContent();
        });
    }

    private static async Task<IQueryable<Membership>> PaymentMembers(Access access, Assignment w, bool recording)
    {
        var role = await IciPolicy.Role(access, w);
        var platform = (await access.User()).PlatformAdmin;
        Check(CanWrite(platform, role) || role == "National Treasurer" && recording,
            "You do not have permission for this payment action.", 403);
        var members = Members(access, w);
        return role == "National Treasurer" && !platform
            ? members.Where(m => access.Tree(w.TenantId, w.OrgId).Any(o => o.Id == m.ClubId))
            : members;
    }

    private static async Task RecordPayment(Access access, Assignment workspace, Membership membership, AnnualDuesPaymentInput input, AnnualDuesSettings settings)
    {
        var id = membership.Id;
        var today = Today;
        var currentEnd = CycleEnd(settings, today);
        var end = ReportEnd(settings, currentEnd, input.CycleYear);
        var start = end.AddYears(-1).AddDays(1);
        var paidOn = input.PaidOn ?? today;
        if (input.Paid == true)
            Check(paidOn >= start && paidOn <= end && paidOn <= today,
                "Enter the actual payment date within the selected membership year.");
        var cutoff = EndsAt(end);
        Check(membership.JoinedAt <= cutoff, "This membership did not exist in the selected year.", 409);
        var statusAtEnd = end == currentEnd ? membership.Status : await access.Db.MembershipHistory
            .Where(h => h.MembershipId == id && h.EffectiveAt <= cutoff)
            .OrderByDescending(h => h.EffectiveAt).ThenByDescending(h => h.RecordedAt).ThenByDescending(h => h.Id)
            .Select(h => h.NewStatus).FirstOrDefaultAsync() ?? membership.Status;
        var payment = await access.Db.AnnualDuesPayments.FindAsync(id, end.Year);
        if (input.Paid == true && input.PresetAmount is decimal preset)
        {
            Check(input.Method is "Cash" or "UPI" or "Bank transfer" or "Cheque" or "Other"
                && (input.Reference?.Length ?? 0) <= 160, "Choose a payment method and enter a reference of up to 160 characters.");
            var quick = QuickAmounts(await QuickAmountsRow(access.Db, workspace.TenantId));
            Check(preset == quick.First || preset == quick.Second, "Payment shortcuts changed. Refresh and try again.", 409);
            Check(CurrentStatuses.Contains(statusAtEnd), "Membership was closed in the selected year.", 409);
            var collected = payment?.Amount ?? 0;
            Check(input.ExpectedCollected == collected, "A payment was already recorded or the balance changed. Refresh before retrying.", 409);
            var assessed = payment == null
                ? (paidOn < SecondHalfStarts(end) ? settings.FirstHalfFee : settings.SecondHalfFee)
                : payment.AssessedAmount ?? collected;
            Check(preset <= assessed - collected, $"This payment exceeds the remaining balance of INR {assessed - collected:0.00}.", 409);
            if (payment == null)
            {
                payment = new AnnualDuesPayment { MembershipId = id, CycleYear = end.Year, AssessedAmount = assessed };
                access.Db.AnnualDuesPayments.Add(payment);
            }
            payment.Amount = collected + preset;
            payment.PaidOn = paidOn;
            await access.Log(workspace, "annual-dues.payment.recorded", id.ToString(),
                GovernanceService.Pack(new { paidOn, cycleYear = end.Year, amount = preset, collected = payment.Amount, assessed,
                    method = input.Method, reference = input.Reference?.Trim() }));
        }
        else if (input.Paid == true && payment == null)
        {
            Check(CurrentStatuses.Contains(statusAtEnd), "Membership was closed in the selected year.", 409);
            var amount = paidOn < SecondHalfStarts(end) ? settings.FirstHalfFee : settings.SecondHalfFee;
            access.Db.AnnualDuesPayments.Add(new AnnualDuesPayment { MembershipId = id, CycleYear = end.Year, Amount = amount, PaidOn = paidOn });
            await access.Log(workspace, "annual-dues.paid", id.ToString(), $"{paidOn:yyyy-MM-dd} · INR {amount}");
        }
        if (input.Paid == false && payment != null)
        {
            access.Db.AnnualDuesPayments.Remove(payment);
            await access.Log(workspace, "annual-dues.unpaid", id.ToString(), $"{payment.PaidOn:yyyy-MM-dd} · INR {payment.Amount}");
        }
    }

    private static DateOnly ReportEnd(AnnualDuesSettings settings, DateOnly currentEnd, int? year)
    {
        if (!year.HasValue) return currentEnd;
        Check(year >= 1901 && year <= currentEnd.Year, "Choose a valid membership year.");
        return new DateOnly(year.Value, settings.ExpiryMonth, settings.ExpiryDay);
    }

    private static async Task<IResult> Report(Access access, Guid? regionId, Guid? clubId, string? status,
        string? search, int? cycleYear, string? format, string? view, int page = 1)
    {
        var workspace = await Workspace(access);
        var db = access.Db;
        var settings = await Settings(db, workspace.TenantId);
        var currentEnd = CycleEnd(settings, Today);
        var end = ReportEnd(settings, currentEnd, cycleYear);
        var historical = end != currentEnd;
        var cutoff = EndsAt(end);
        var valuationDate = historical ? end : Today;
        var pendingFee = valuationDate < SecondHalfStarts(end) ? settings.FirstHalfFee : settings.SecondHalfFee;
        Check(view is null or "member" or "club" or "region", "Choose a member, club, or region report.");
        Check(status is null or "paid" or "unpaid", "Choose Paid or Unpaid.");
        page = Math.Clamp(page, 1, 10000);
        var members = Members(access, workspace);
        if (regionId.HasValue)
        {
            var region = access.Tree(workspace.TenantId, regionId.Value);
            var visible = IciPolicy.FinanceUnits(access, workspace);
            Check(await db.Orgs.AnyAsync(o => o.TenantId == workspace.TenantId && o.Id == regionId
                && db.Levels.Any(l => l.Id == o.LevelId && l.Name == "Region")
                && (visible.Any(v => v.Id == o.Id) || region.Any(v => v.Id == workspace.OrgId))),
                "Region outside your scope.", 404);
            members = members.Where(m => region.Any(o => o.Id == m.ClubId));
        }
        if (clubId.HasValue)
        {
            Check(await IciPolicy.FinanceUnits(access, workspace).AnyAsync(o => o.Id == clubId && db.Levels.Any(l => l.Id == o.LevelId && l.IsClub)), "Club outside your scope.", 404);
            members = members.Where(m => m.ClubId == clubId);
        }
        var rows = from member in members
                   join payment in db.AnnualDuesPayments.Where(p => p.CycleYear == end.Year) on member.Id equals payment.MembershipId into payments
                   from payment in payments.DefaultIfEmpty()
                   let statusAtEnd = historical
                       ? db.MembershipHistory.Where(h => h.MembershipId == member.Id && h.EffectiveAt <= cutoff)
                           .OrderByDescending(h => h.EffectiveAt).ThenByDescending(h => h.RecordedAt).ThenByDescending(h => h.Id)
                           .Select(h => h.NewStatus).FirstOrDefault() ?? member.Status
                       : member.Status
                   where payment != null || (member.JoinedAt <= cutoff && CurrentStatuses.Contains(statusAtEnd))
                   select new
                   {
                       member.Id, member.Number, member.ClubId, club = member.Club.Name, regionId = member.Club.ParentId,
                       name = member.Person.DisplayName, membershipStatus = statusAtEnd, member.Version,
                       member.EndsAt, paid = payment != null && (payment.AssessedAmount == null || payment.Amount >= payment.AssessedAmount),
                       amount = payment == null ? 0 : payment.Amount,
                       outstanding = payment == null ? pendingFee : payment.AssessedAmount == null ? 0 : payment.AssessedAmount.Value - payment.Amount,
                       paidOn = payment == null ? (DateOnly?)null : payment.PaidOn,
                   };
        var totals = await rows.GroupBy(_ => 1).Select(g => new
        {
            paid = g.Count(x => x.paid), unpaid = g.Count(x => !x.paid), collected = g.Sum(x => x.amount), outstanding = g.Sum(x => x.outstanding),
        }).SingleOrDefaultAsync();
        if (view is "club" or "region")
        {
            var byRegion = view == "region";
            var term = string.IsNullOrWhiteSpace(search) ? null : "%" + search.Trim() + "%";
            var aggregates = rows.GroupBy(row => byRegion ? row.regionId : (Guid?)row.ClubId)
                .Select(g => new { id = g.Key, members = g.Count(), paid = g.Count(x => x.paid),
                    unpaid = g.Count(x => !x.paid), collected = g.Sum(x => x.amount), outstanding = g.Sum(x => x.outstanding) });
            var grouped = from aggregate in aggregates
                          join organization in db.Orgs.Where(o => o.TenantId == workspace.TenantId) on aggregate.id equals (Guid?)organization.Id into organizations
                          from organization in organizations.DefaultIfEmpty()
                          select new
                          {
                              aggregate.id, aggregate.members, aggregate.paid, aggregate.unpaid, aggregate.collected, aggregate.outstanding,
                              name = organization == null ? "Unassigned region" : organization.Name,
                          };
            if (term != null) grouped = grouped.Where(g => EF.Functions.ILike(g.name, term));
            if (status == "paid") grouped = grouped.Where(g => g.paid > 0);
            if (status == "unpaid") grouped = grouped.Where(g => g.unpaid > 0);
            var orderedGroups = grouped.OrderByDescending(g => g.unpaid).ThenBy(g => g.name).ThenBy(g => g.id);
            if (format == "csv")
            {
                var exported = await orderedGroups.ToListAsync();
                return BulkImportEndpoints.Csv(["Year ending", byRegion ? "Region" : "Club", "Members", "Paid", "Unpaid", "Collected (INR)", "Estimated pending (INR)"],
                    exported.Select(g => new[] { end.ToString("yyyy-MM-dd"), g.name, g.members.ToString(), g.paid.ToString(),
                        g.unpaid.ToString(), g.collected.ToString("0.00", CultureInfo.InvariantCulture),
                        g.outstanding.ToString("0.00", CultureInfo.InvariantCulture) }),
                    $"dues-{view}-{end.Year}.csv");
            }
            return Results.Ok(new
            {
                cycleYear = end.Year, cycleStart = end.AddYears(-1).AddDays(1), cycleEnd = end, secondHalfStarts = SecondHalfStarts(end), historical, pendingFee, totals,
                total = await grouped.CountAsync(), page,
                groups = await orderedGroups.Skip((page - 1) * 50).Take(50).ToListAsync(),
            });
        }
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = "%" + search.Trim() + "%";
            rows = rows.Where(x => EF.Functions.ILike(x.name, term) || EF.Functions.ILike(x.Number, term));
        }
        if (status != null) rows = rows.Where(x => x.paid == (status == "paid"));
        var ordered = rows.OrderBy(x => x.name).ThenBy(x => x.Id);
        if (format == "csv")
        {
            var exported = await ordered.ToListAsync();
            return BulkImportEndpoints.Csv(["Year ending", "Membership ID", "Member", "Club", "Membership status", "Payment status", "Paid on", "Collected (INR)", "Estimated pending (INR)"],
                exported.Select(r => new[] { end.ToString("yyyy-MM-dd"), r.Number, r.name, r.club, r.membershipStatus,
                    r.paid ? "Paid" : r.amount > 0 ? "Partially paid" : "Unpaid", r.paidOn?.ToString("yyyy-MM-dd") ?? "", r.amount.ToString("0.00", CultureInfo.InvariantCulture), r.outstanding.ToString("0.00", CultureInfo.InvariantCulture) }),
                $"dues-{end.Year}-{status ?? "all"}.csv");
        }
        return Results.Ok(new
        {
            cycleYear = end.Year, cycleStart = end.AddYears(-1).AddDays(1), cycleEnd = end, secondHalfStarts = SecondHalfStarts(end), historical, pendingFee,
            totals, total = await rows.CountAsync(), page,
            items = await ordered.Skip((page - 1) * 50).Take(50).ToListAsync(),
        });
    }
}
