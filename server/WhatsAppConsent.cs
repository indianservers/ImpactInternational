using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualBasic.FileIO;
using static Clubs.Access;

namespace Clubs;

internal static class WhatsAppConsent
{
    internal const string SignupText = "I agree to receive membership and service updates from Impact International on WhatsApp at the mobile number above. I can turn these messages off in Communication Settings.";
    private static readonly string[] Headers = ["membership_id", "mobile", "consented_at", "evidence_reference"];
    private sealed record ConsentImportInput(string Csv, bool Apply = false, bool Confirmed = false);
    private sealed record ConsentRow(int Row, string MembershipId, string Mobile, string ConsentedAt, string Evidence);
    private sealed record ConsentResult(int Row, string MembershipId, string Status);

    internal static string PhoneHash(string phone)
    {
        var number = CommunicationService.MemberWhatsAppAddress([phone ?? ""]);
        Check(number != "", "Enter a valid mobile number for WhatsApp opt-in.");
        return Hash(number);
    }

    internal static string LockKey(Guid userId) => "whatsapp-consent:" + userId;

    internal static void RecordSignup(Db db, Guid tenantId, Guid? orgId, User user, string mobile)
    {
        var hash = PhoneHash(mobile);
        db.CommunicationPreferences.Add(new()
        {
            UserId = user.Id, Channel = "WhatsApp", Transactional = true, Direct = false,
            WhatsAppConsentPhoneHash = hash, WhatsAppConsentTenantId = tenantId,
        });
        db.Audits.Add(new()
        {
            TenantId = tenantId, OrgId = orgId, ActorId = user.Id, Resource = user.Id.ToString(),
            Action = "communications.whatsapp.consent.signup",
            Changes = GovernanceService.Pack(new { phoneHash = hash, wording = SignupText, consentedAt = DateTimeOffset.UtcNow }),
        });
    }

    private static List<ConsentRow> Parse(string input)
    {
        Check(input.Length <= 800_000, "The consent CSV is too large.");
        using var parser = new TextFieldParser(new StringReader(input.TrimStart('\uFEFF')))
        {
            TextFieldType = FieldType.Delimited,
            HasFieldsEnclosedInQuotes = true,
            TrimWhiteSpace = true,
        };
        parser.SetDelimiters(",");
        var rows = new List<ConsentRow>();
        try
        {
            Check((parser.ReadFields() ?? []).SequenceEqual(Headers, StringComparer.OrdinalIgnoreCase),
                "Use the CSV columns membership_id,mobile,consented_at,evidence_reference in that order.");
            while (!parser.EndOfData)
            {
                var row = (int)parser.LineNumber;
                var fields = parser.ReadFields()!;
                Check(fields.Length == Headers.Length, "Row " + row + " must contain four fields.");
                rows.Add(new(row, fields[0], fields[1], fields[2], fields[3]));
                Check(rows.Count <= 2500, "Import up to 2,500 consent records at a time.");
            }
        }
        catch (MalformedLineException)
        {
            throw new ApiError(400, $"Invalid CSV on row {parser.ErrorLineNumber}.");
        }
        Check(rows.Count > 0, "Add at least one consent record.");
        return rows;
    }

    internal static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/whatsapp/consent-import", async (ConsentImportInput input, Access access, CancellationToken cancel) =>
        {
            Check((await access.User()).PlatformAdmin, "Platform Admin required.", 403);
            var w = await access.TenantWorkspace("communications.configure");
            Check(!input.Apply || input.Confirmed, "Confirm that each member gave permission for WhatsApp updates.");
            var rows = Parse(input.Csv);
            var db = access.Db;
            await using var transaction = input.Apply ? await access.Mutation(w) : null;
            var membershipNumbers = rows.Select(row => row.MembershipId.ToUpperInvariant()).Distinct().ToArray();
            var unitIds = access.VisibleIds(w);
            var now = DateTimeOffset.UtcNow;
            var matches = (await db.Memberships.Where(m => m.TenantId == w.TenantId && unitIds.Contains(m.ClubId)
                && m.Status == "Active" && m.Club.Status == "Active" && (m.EndsAt == null || m.EndsAt > now)
                && membershipNumbers.Contains(m.Number.ToUpper()))
                .Select(m => new { m.Number, m.PersonId, m.Person.UserId, m.ClubId })
                .ToListAsync(cancel)).ToLookup(m => m.Number.ToUpperInvariant());
            var personIds = matches.SelectMany(group => group).Select(m => m.PersonId).Distinct().ToArray();
            var userIds = matches.SelectMany(group => group).Where(m => m.UserId != null)
                .Select(m => m.UserId!.Value).Distinct().Order().ToArray();
            if (input.Apply)
            {
                var locks = userIds.Select(LockKey).ToArray();
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"SELECT pg_advisory_xact_lock(hashtext(key)) FROM (SELECT unnest({locks}) AS key ORDER BY key) AS ordered", cancel);
            }
            var phones = (await db.PersonContacts.Where(c => c.Kind == "Phone" && personIds.Contains(c.PersonId))
                .OrderByDescending(c => c.Verified).ThenBy(c => c.Id)
                .Select(c => new { c.PersonId, Mobile = c.Value.StartsWith("+") ? c.Value : c.NormalizedValue })
                .ToListAsync(cancel)).ToLookup(c => c.PersonId, c => c.Mobile);
            var prefs = await db.CommunicationPreferences.Where(p => p.Channel == "WhatsApp" && userIds.Contains(p.UserId))
                .ToDictionaryAsync(p => p.UserId, cancel);
            var duplicates = rows.GroupBy(row => row.MembershipId, StringComparer.OrdinalIgnoreCase)
                .Where(group => group.Count() > 1).Select(group => group.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var phoneHashes = rows.Select(row => CommunicationService.MemberWhatsAppAddress([row.Mobile]))
                .Where(phone => phone != "").Select(Hash).Distinct().ToArray();
            var suppressed = (await db.CommunicationSuppressions.Where(s => s.TenantId == w.TenantId
                && s.Channel == "WhatsApp" && phoneHashes.Contains(s.AddressHash)).Select(s => s.AddressHash).ToListAsync(cancel)).ToHashSet();
            var results = new List<ConsentResult>();
            var seen = new HashSet<Guid>();

            string Process(ConsentRow row)
            {
                if (duplicates.Contains(row.MembershipId)) return "Duplicate membership ID in this file";
                var candidates = matches[row.MembershipId.ToUpperInvariant()].ToArray();
                if (candidates.Length != 1) return "No unique active membership in your scope";
                var member = candidates[0];
                if (member.UserId is not Guid userId) return "No linked account";
                var number = CommunicationService.MemberWhatsAppAddress([row.Mobile]);
                if (number == "" || CommunicationService.MemberWhatsAppAddress(phones[member.PersonId]) != number)
                    return "Mobile does not match the member’s saved WhatsApp destination";
                if (row.Evidence.Length is < 2 or > 200) return "Evidence reference is required (2–200 characters)";
                if (!DateTimeOffset.TryParseExact(row.ConsentedAt, ["yyyy-MM-dd'T'HH:mm:ssK", "yyyy-MM-dd'T'HH:mmK"],
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out var consentedAt)
                    || !row.ConsentedAt.Contains('T') || !System.Text.RegularExpressions.Regex.IsMatch(row.ConsentedAt, @"(?:Z|[+-][0-9]{2}:[0-9]{2})$")
                    || consentedAt > now)
                    return "Provide the consent time in ISO 8601 with a time zone";
                var hash = Hash(number);
                if (suppressed.Contains(hash)) return "An existing WhatsApp suppression blocks this number";
                if (prefs.TryGetValue(userId, out var pref))
                    return !pref.Transactional ? "The member’s existing preference disables WhatsApp updates"
                        : pref.WhatsAppConsentTenantId != null && pref.WhatsAppConsentTenantId != w.TenantId ? "Existing opt-in is tied to a different association"
                        : pref.WhatsAppConsentPhoneHash == null || pref.WhatsAppConsentPhoneHash == hash
                            ? "Already opted in" : "Existing opt-in is tied to a different number";
                if (!seen.Add(userId)) return "Another row already covers this account";
                if (!input.Apply) return "Ready to import";
                db.CommunicationPreferences.Add(new()
                {
                    UserId = userId, Channel = "WhatsApp", Transactional = true, Direct = false,
                    WhatsAppConsentPhoneHash = hash, WhatsAppConsentTenantId = w.TenantId,
                });
                db.Audits.Add(new()
                {
                    TenantId = w.TenantId, OrgId = member.ClubId, ActorId = w.UserId,
                    Action = "communications.whatsapp.consent.import", Resource = member.PersonId.ToString(),
                    Changes = GovernanceService.Pack(new { phoneHash = hash, consentedAt, evidenceReference = row.Evidence }),
                });
                return "Imported";
            }

            foreach (var row in rows)
                results.Add(new(row.Row, row.MembershipId, Process(row)));
            if (transaction != null)
            {
                await db.SaveChangesAsync(cancel);
                await transaction.CommitAsync(cancel);
            }
            return Results.Ok(new
            {
                total = results.Count,
                imported = results.Count(row => row.Status == "Imported"),
                ready = results.Count(row => row.Status == "Ready to import"),
                rows = results,
            });
        });
    }
}
