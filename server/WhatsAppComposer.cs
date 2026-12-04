using Microsoft.EntityFrameworkCore;
using static Clubs.Access;

namespace Clubs;

internal static class WhatsAppComposer
{
    internal sealed record ComposeAudienceInput(Guid OrgId, AudienceRule? Selection, AudienceRule? Filter,
        string Purpose = "Transactional", int Page = 1, bool Review = false, string Reason = "");

    internal sealed record Recipient(Guid Id, Guid MembershipId, string Name, string Number,
        Guid ClubId, string Club, Guid? RegionId, string Region, string Designation, string Status,
        bool HasPhoto, string Phone, string Address, string Reason);

    internal static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/whatsapp/scope", async (Guid orgId, string? purpose, CommunicationService s) =>
        {
            var w = await s.A.Workspace("communications.manage");
            var units = await Units(s, w, orgId);
            var ids = await s.Audience(w, new AudienceRule(OrgId: orgId));
            var rows = await Recipients(s, w, orgId, ids, purpose ?? "Transactional");
            return new
            {
                units = units.Where(u => u.level is "Region" or "Club").Select(u =>
                {
                    var members = rows.Where(r => r.ClubId == u.id || r.RegionId == u.id).ToArray();
                    return new
                    {
                        u.id, u.name, u.level, u.parentId,
                        members = members.Length,
                        ready = members.Where(r => r.Reason == "").Select(r => r.Address).Distinct().Count(),
                        clubs = units.Count(c => c.level == "Club" && c.parentId == u.id),
                    };
                }),
                designations = rows.Select(r => r.Designation).Distinct().Order(),
            };
        });
        api.MapPost("/whatsapp/audience", async (ComposeAudienceInput input, CommunicationService s) =>
        {
            var w = await s.A.Workspace("communications.manage");
            await s.Scope(w, input.OrgId);
            Check(input.Purpose is "Transactional" or "Promotional", "Invalid purpose.");
            var selection = input.Selection == null ? null : await s.Audience(w,
                CommunicationService.Parse(GovernanceService.Pack(input.Selection with { OrgId = input.OrgId })));
            List<Recipient> selected = selection == null ? [] : await Recipients(s, w, input.OrgId, selection, input.Purpose);
            var projected = Deduplicate(selected);
            var matching = input.Review
                ? projected.Where(r => input.Reason == "" || (input.Reason == "Eligible" ? r.Reason == "" : input.Reason == "Excluded" ? r.Reason != "" : r.Reason == input.Reason)).ToList()
                : await Recipients(s, w, input.OrgId, await s.Audience(w,
                    CommunicationService.Parse(GovernanceService.Pack((input.Filter ?? new()) with { OrgId = input.OrgId }))), input.Purpose);
            var chosen = projected.ToDictionary(r => r.Id);
            var grants = await s.A.Grants(w);
            var showPhone = grants.Contains("members.contacts.view");
            var showPhoto = grants.Contains("members.view");
            object Row(Recipient r)
            {
                var current = chosen.GetValueOrDefault(r.Id, r);
                return new
                {
                    r.Id, r.MembershipId, r.Name, r.Number, r.ClubId, r.Club, r.RegionId, r.Region, r.Designation, r.Status,
                    hasPhoto = showPhoto && r.HasPhoto,
                    phone = showPhone ? r.Phone : "",
                    current.Reason,
                    selected = chosen.ContainsKey(r.Id),
                };
            }
            const int size = 25;
            var page = Math.Clamp(input.Page, 1, 400);
            return new
            {
                page, size, total = matching.Count,
                items = matching.OrderBy(r => r.Name).ThenBy(r => r.Id).Skip((page - 1) * size).Take(size).Select(Row),
                sample = projected.Where(r => r.Reason == "").Concat(projected.Where(r => r.Reason != "")).Take(12).Select(Row),
                stats = new
                {
                    members = projected.Count,
                    regions = projected.Where(r => r.RegionId.HasValue).Select(r => r.RegionId).Distinct().Count(),
                    clubs = projected.Select(r => r.ClubId).Distinct().Count(),
                    reachable = projected.Count(r => r.Reason == ""),
                    excluded = projected.Count(r => r.Reason != ""),
                    reasons = projected.Where(r => r.Reason != "").GroupBy(r => r.Reason).Select(g => new { reason = g.Key, count = g.Count() }),
                },
            };
        });
    }

    static async Task<List<(Guid id, Guid? parentId, string name, string level)>> Units(CommunicationService s, Assignment w, Guid org)
    {
        await s.Scope(w, org);
        var visible = s.A.VisibleIds(w);
        var rows = await (from o in s.A.Tree(w.TenantId, org)
                          join l in s.Db.Levels on o.LevelId equals l.Id
                          where o.Status == "Active" && visible.Contains(o.Id)
                          orderby o.Name
                          select new { o.Id, o.ParentId, o.Name, Level = l.Name }).ToListAsync();
        return rows.Select(r => (r.Id, r.ParentId, r.Name, r.Level)).ToList();
    }

    internal static List<Recipient> Deduplicate(IEnumerable<Recipient> recipients)
    {
        var destinations = new HashSet<string>(StringComparer.Ordinal);
        return recipients.OrderBy(r => r.Id).Select(r =>
            r.Reason == "" && !destinations.Add(r.Address) ? r with { Reason = "Duplicate destination number" } : r).ToList();
    }

    internal static async Task<List<Recipient>> Recipients(
        CommunicationService s, Assignment w, Guid org, IQueryable<Guid> ids, string purpose)
    {
        var units = (await Units(s, w, org)).ToDictionary(u => u.id);
        var clubIds = units.Values.Where(u => u.level == "Club").Select(u => u.id).ToArray();
        var result = new List<Recipient>();
        Guid? cursor = null;
        while (true)
        {
            var people = s.Db.Persons.Where(p => ids.Contains(p.Id));
            if (cursor.HasValue) people = people.Where(p => p.Id.CompareTo(cursor.Value) > 0);
            var rows = await (
                from p in people
                join user in s.Db.Users on p.UserId equals (Guid?)user.Id into users
                from user in users.DefaultIfEmpty()
                join pref in s.Db.CommunicationPreferences.Where(x => x.Channel == "WhatsApp")
                    on p.UserId equals (Guid?)pref.UserId into preferences
                from pref in preferences.DefaultIfEmpty()
                from member in s.Db.Memberships.Where(m => m.PersonId == p.Id && m.TenantId == w.TenantId && clubIds.Contains(m.ClubId)).OrderByDescending(m => m.Status == "Active").ThenBy(m => m.ClubId).ThenBy(m => m.Id).Take(1)
                orderby p.Id
                select new
                {
                    p.Id, p.UserId, Name = p.DisplayName, p.Designation,
                    Photo = p.Photo != null && p.Privacy.PhotoVisible, p.Privacy.Marketing,
                    Verified = (bool?)user.Verified ?? false, Preference = pref,
                    MembershipId = member.Id, member.Number, member.ClubId, member.Status, member.EndsAt,
                    Phone = s.Db.PersonContacts.Where(c => c.PersonId == p.Id && c.Kind == "Phone")
                        .OrderByDescending(c => c.Verified).ThenBy(c => c.Id).Select(c => c.Value.StartsWith("+") ? c.Value : c.NormalizedValue).FirstOrDefault() ?? "",
                    LeadershipRole = (from assignment in s.Db.Assignments
                                      join role in s.Db.Roles on assignment.RoleId equals role.Id
                                      where assignment.UserId == p.UserId && assignment.TenantId == w.TenantId
                                          && assignment.OrgId == member.ClubId && role.Name != "Club Member"
                                          && (assignment.MembershipId == null || assignment.MembershipId == member.Id)
                                      orderby role.Name
                                      select role.Name).FirstOrDefault(),
                    Address = s.Db.PersonContacts.Where(c => c.PersonId == p.Id && c.Kind == "Phone" && c.Verified)
                        .OrderBy(c => c.Id).Select(c => c.Value.StartsWith("+") ? c.Value : c.NormalizedValue).FirstOrDefault() ?? "",
                }).AsNoTracking().Take(500).ToListAsync();
            if (rows.Count == 0) break;
            cursor = rows[^1].Id;
            var hashes = rows.Select(r => Hash(CommunicationService.WhatsAppNumber(r.Address).ToLowerInvariant())).Distinct().ToArray();
            var suppressed = (await s.Db.CommunicationSuppressions.Where(x => x.TenantId == w.TenantId
                && x.Channel == "WhatsApp" && hashes.Contains(x.AddressHash)).Select(x => x.AddressHash).ToListAsync()).ToHashSet();
            foreach (var r in rows)
            {
                var club = units[r.ClubId];
                var region = club.parentId.HasValue ? units.GetValueOrDefault(club.parentId.Value) : default;
                var phone = CommunicationService.WhatsAppNumber(r.Phone);
                var address = CommunicationService.WhatsAppNumber(r.Address);
                var reason = r.Status != "Active" || r.EndsAt <= DateTimeOffset.UtcNow ? "Membership not current"
                    : !System.Text.RegularExpressions.Regex.IsMatch(phone, @"^\+[1-9]\d{6,14}$") ? "Missing or invalid number"
                    : r.UserId == null ? "No linked account"
                    : address == "" ? "Phone not verified"
                    : CommunicationService.ContactExclusion(r.Verified, null, r.Marketing, r.Preference,
                        "WhatsApp", purpose, address, suppressed.Contains(Hash(address.ToLowerInvariant())));
                result.Add(new(r.Id, r.MembershipId, r.Name, r.Number, r.ClubId, club.name,
                    region.level == "Region" ? region.id : null, region.level == "Region" ? region.name : "",
                    r.LeadershipRole ?? (string.IsNullOrWhiteSpace(r.Designation) ? "Member" : r.Designation), r.Status, r.Photo, phone, address, reason));
            }
            Check(result.Count <= 10_000, "Choose a smaller audience (up to 10,000 people).");
        }
        return result;
    }
}
