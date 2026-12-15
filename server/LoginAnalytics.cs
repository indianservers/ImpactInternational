using Microsoft.EntityFrameworkCore;

namespace Clubs;

public static class LoginAnalytics
{
    static IQueryable<AuthAudit> Successful(Db db) => db.AuthenticationAudits
        .Where(a => a.ActorId != null && a.Outcome == "Success"
            && (a.Action == "auth.login" || a.Action == "auth.google" || a.Action == "auth.otp"));

    static async Task RequireAdmin(Access access, HttpContext context)
    {
        if (!(await access.User()).PlatformAdmin)
            throw new ApiError(403, "Only platform admins can view login analytics.");

        context.Response.Headers.CacheControl = "private, no-store";
    }

    public static async Task<IResult> Status(Access access, Db db, HttpContext context,
        int? page, string? search)
    {
        await RequireAdmin(access, context);
        var ct = context.RequestAborted;
        var now = DateTimeOffset.UtcNow;
        var active = await (from s in db.Sessions
                            join u in db.Users on s.UserId equals u.Id
                            where s.ExpiresAt > now
                            group s by new { u.Id, u.Name, u.Email } into g
                            orderby g.Max(s => s.CreatedAt) descending
                            select new { g.Key.Id, g.Key.Name, g.Key.Email,
                                count = g.Count(), last = g.Max(s => s.CreatedAt) }).ToListAsync(ct);
        var successes = Successful(db);
        var never = db.Users.Where(u => !successes.Any(a => a.ActorId == u.Id)
            && !db.Sessions.Any(s => s.UserId == u.Id));
        var total = await never.CountAsync(ct);
        if (page == null) return Results.Ok(new { active, total });
        if (page < 0 || page > int.MaxValue / 50) throw new ApiError(400, "Invalid page.");
        var term = search?.Trim().ToLowerInvariant();
        if (!string.IsNullOrEmpty(term))
            never = never.Where(u => u.Name.ToLower().Contains(term) || u.Email.ToLower().Contains(term));
        var matches = string.IsNullOrEmpty(term) ? total : await never.CountAsync(ct);
        var users = await never.OrderBy(u => u.Name).ThenBy(u => u.Id)
            .Skip(page.Value * 50).Take(50).Select(u => new { u.Id, u.Name, u.Email }).ToListAsync(ct);
        return Results.Ok(new { active, total, matches, users });
    }

    public static async Task<IResult> Get(DateOnly? date, Access access, Db db, HttpContext context)
    {
        await RequireAdmin(access, context);
        var offset = TimeSpan.FromMinutes(330);
        var today = DateOnly.FromDateTime(DateTimeOffset.UtcNow.ToOffset(offset).DateTime);
        var day = date ?? today;
        if (day.Year < 2000 || day > today)
            throw new ApiError(400, "Select a date from 2000 through today.");

        var month = new DateOnly(day.Year, day.Month, 1);
        var week = day.AddDays(-(((int)day.DayOfWeek + 6) % 7));
        DateTimeOffset Midnight(DateOnly d) => new DateTimeOffset(d.ToDateTime(TimeOnly.MinValue), offset).ToUniversalTime();
        var start = Midnight(week < month ? week : month);
        var end = Midnight(week.AddDays(7) > month.AddMonths(1) ? week.AddDays(7) : month.AddMonths(1));

        var daily = Successful(db)
            .Where(a => a.At >= start && a.At < end)
            .GroupBy(a => new { a.ActorId, Day = a.At.UtcDateTime.AddMinutes(330).Date })
            .Select(g => new { g.Key.ActorId, g.Key.Day, Count = g.Count(), Last = g.Max(a => a.At) });
        var rows = await (from d in daily
                          join u in db.Users on d.ActorId equals u.Id into users
                          from u in users.DefaultIfEmpty()
                          select new { id = d.ActorId, name = u.Name ?? "Deleted user", u.Email,
                              day = DateOnly.FromDateTime(d.Day), d.Count, d.Last })
                          .ToListAsync(context.RequestAborted);
        return Results.Ok(new { today, day, week, month, rows });
    }
}
