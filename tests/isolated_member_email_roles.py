"""Run against a fresh, local Impact installation seeded with dummy accounts only."""

import csv
import io
import os
import time
import uuid

import psycopg
import support


assert support.BASE == "http://127.0.0.1:56439"
assert os.environ.get("CLUBS_SEED_PASSWORD") == "Impact-Isolated-Dummy-2026!"
db = psycopg.connect(host="127.0.0.1", port=56437, dbname="postgres",
                     user="clubs", autocommit=True)
actor_addresses = {
    "admin@example.test", "club-president@example.test", "national-president@example.test",
    "admin-role@example.test", "co-admin-role@example.test",
}
assert {row[0] for row in db.execute('SELECT "Email" FROM "Users"')} <= actor_addresses


def call(client, path, method="GET", body=None, status=200):
    actual, result = client.req(path, method, body)
    assert actual == status, (path, method, actual, result)
    return result


def login(email, role):
    client = support.Client()
    call(client, "/auth/login", "POST", {"email": email, "password": support.PASSWORD})
    workspace = next(w for w in call(client, "/workspaces") if w["role"] == role)
    code, response = client.activate(workspace)
    assert code in (200, 204), (role, code, response)
    return client


def wait_import(client, job, expected):
    for _ in range(90):
        result = call(client, "/membership/imports/" + job)
        if result["status"] == expected:
            return result
        assert result["status"] in ("Pending", "Validating", "Queued", "Importing", "Running", "ValidatingQueued", "CommitQueued"), result
        time.sleep(1)
    raise AssertionError((expected, result))


platform = login("admin@example.test", "Association Super Admin")
levels = {row["name"]: row["id"] for row in call(platform, "/levels")}
tenant, root = db.execute('SELECT "TenantId", "Id" FROM "Orgs" WHERE "ParentId" IS NULL').fetchone()
units = {}
parent = str(root)
for level in ("National", "Region", "Club"):
    existing = db.execute('SELECT "Id" FROM "Orgs" WHERE "Code"=%s', ("QA-" + level.upper(),)).fetchone()
    if existing:
        parent = str(existing[0])
    else:
        row = call(platform, "/organizations", "POST", {
            "name": "Fictional QA " + level, "code": "QA-" + level,
            "parentId": parent, "levelId": levels[level], "country": "India",
        })
        parent = row["id"]
    units[level] = parent

roles = {row["name"]: row["id"] for row in call(platform, "/roles")}
actors = {
    "Club President": ("club-president", units["Club"]),
    "National President": ("national-president", units["National"]),
    "Admin": ("admin-role", str(root)),
    "Co-Admin": ("co-admin-role", str(root)),
}
for role, (local, org) in actors.items():
    actor = uuid.uuid5(uuid.NAMESPACE_DNS, local + ".impact-role-qa.example.test")
    db.execute('''INSERT INTO "Users" ("Id","Email","PasswordHash","Verified","PlatformAdmin","FailedAttempts")
        SELECT %s,%s,"PasswordHash",true,false,0 FROM "Users" WHERE "Email"='admin@example.test'
        ON CONFLICT ("Email") DO NOTHING''',
        (actor, local + "@example.test"))
    actor = db.execute('SELECT "Id" FROM "Users" WHERE "Email"=%s', (local + "@example.test",)).fetchone()[0]
    db.execute('''INSERT INTO "UserProfiles" ("Id","Name","Phone","Locale","TimeZone","Theme")
        VALUES (%s,%s,'','en','Asia/Kolkata','light') ON CONFLICT ("Id") DO NOTHING''', (actor, "Fictional " + role))
    if role.endswith("President"):
        call(platform, "/assignments", "POST", {
            "email": local + "@example.test", "roleId": roles["Club Member"], "orgId": units["Club"],
        }, status=204)
    if not db.execute('SELECT 1 FROM "Assignments" WHERE "UserId"=%s AND "RoleId"=%s',
                      (actor, roles[role])).fetchone():
        call(platform, "/assignments", "POST", {
            "email": local + "@example.test", "roleId": roles[role], "orgId": org,
        }, status=204)

category = db.execute('SELECT "Id" FROM "MembershipCategories" WHERE "TenantId"=%s AND "Name"=%s',
                      (tenant, "Regular")).fetchone()[0]
csv_buffer = io.StringIO()
writer = csv.writer(csv_buffer)
writer.writerow(["name", "email", "clubCode"])
for local, _ in actors.values():
    writer.writerow(["Fictional Import " + local, "wrong-" + local + "@example.test", ""])
code, imported = platform.upload("/membership/imports", "dummy.csv", csv_buffer.getvalue().encode(), {
    "clubId": units["Club"], "categoryId": str(category), "requestKey": uuid.uuid4().hex,
})
assert code == 200, (code, imported)
job = imported["id"]
call(platform, "/membership/imports/" + job + "/mapping", "POST",
     {"fields": {"name": "name", "email": "email", "clubCode": "clubCode"}}, status=202)
wait_import(platform, job, "Ready")
call(platform, "/membership/imports/" + job + "/commit", "POST", {}, status=202)
assert wait_import(platform, job, "Completed")["importedRows"] == len(actors)

platform_assignment = next(row["id"] for row in call(platform, "/assignments") if row["platformAdmin"])
for role, (local, _) in actors.items():
    client = login(local + "@example.test", role)
    old_email = "wrong-" + local + "@example.test"
    email = "corrected-" + local + "@example.test"
    member, account = db.execute('''SELECT m."Id", p."UserId" FROM "Memberships" m
        JOIN "Persons" p ON p."Id"=m."PersonId"
        JOIN "PersonContacts" c ON c."PersonId"=p."Id" WHERE c."Value"=%s''', (old_email,)).fetchone()
    assert account is not None, (role, "import did not provision a linked account")
    path = "/members/" + str(member)
    before = call(client, path)
    assert before["canEditPerson"], role
    assert before["membership"]["status"] == "Active", (role, "expected an active imported member")
    person = before["person"]
    for contact in person["contacts"]:
        if contact["kind"] == "Email":
            contact["value"] = email
    call(client, path + "/person", "PUT", person, status=204)
    after = call(client, path)
    assert after["membership"]["email"] == email, role
    assert after["membership"]["status"] == "Active", (role, "profile edit changed membership status")
    assert db.execute('SELECT "Status" FROM "Memberships" WHERE "Id"=%s', (member,)).fetchone() == ("Active",), role
    assert after["person"]["version"] > person["version"], role
    assert db.execute('SELECT "Email" FROM "Users" WHERE "Id"=%s', (account,)).fetchone() == (email,), role
    print(f"PASS {role}: imported profile and sign-in emails corrected; membership stayed Active", flush=True)
    if role in ("Admin", "Co-Admin"):
        denied = call(client, "/assignments/" + platform_assignment, "DELETE", status=403)
        assert "platform" in denied["detail"].lower(), denied
        assert any(row["id"] == platform_assignment and row["platformAdmin"]
                   for row in call(platform, "/assignments")), role
        print(f"PASS {role}: HTTP 403, Platform Admin assignment intact", flush=True)

for management_role, local in (("Admin", "club-president"), ("Co-Admin", "national-president")):
    member, account = db.execute('''SELECT m."Id", p."UserId" FROM "Memberships" m
        JOIN "Persons" p ON p."Id"=m."PersonId"
        JOIN "Users" u ON u."Id"=p."UserId" WHERE u."Email"=%s''',
        ("corrected-" + local + "@example.test",)).fetchone()
    path = "/members/" + str(member)
    assert call(platform, path)["canAssignManagementRole"]
    management_actor = login(actors[management_role][0] + "@example.test", management_role)
    assert not call(management_actor, path)["canAssignManagementRole"]
    call(management_actor, path + "/management-role", "POST", {"role": management_role}, status=403)
    call(platform, path + "/management-role", "POST", {"role": "Platform Admin"}, status=400)
    existing = set(db.execute('SELECT "Id" FROM "Assignments" WHERE "UserId"=%s', (account,)).fetchall())
    assert existing, "Imported account needs an existing membership role"
    for _ in range(2):
        call(platform, path + "/management-role", "POST", {"role": management_role}, status=204)
    current = set(db.execute('SELECT "Id" FROM "Assignments" WHERE "UserId"=%s', (account,)).fetchall())
    assert existing < current and len(current - existing) == 1
    assert db.execute('''SELECT count(*) FROM "Assignments"
        WHERE "UserId"=%s AND "OrgId"=%s AND "RoleId"=%s''',
        (account, root, roles[management_role])).fetchone() == (1,)
    print(f"PASS direct {management_role} assignment: Platform Admin only, original roles intact, retry safe", flush=True)

    other_role = "Co-Admin" if management_role == "Admin" else "Admin"
    call(platform, path + "/management-role", "POST", {"role": other_role}, status=204)
    directory = {r["name"]: r["id"] for r in call(platform, path)["managementAssignments"]}
    assert set(directory) == {management_role, other_role}, directory
    listing_path = "/administration/management-accounts"
    listing = call(platform, listing_path)
    assert len({row["id"] for row in listing["items"]}) == len(listing["items"])
    listed_account = next(row for row in listing["items"] if row["id"] == str(account))
    assert set(listed_account["managementRoles"]) == {management_role, other_role}
    assert listed_account["membershipId"] == str(member)
    assert any(role["name"] == "Club Member" for role in listed_account["otherRoles"])
    assert any(row["membershipId"] is None for row in listing["items"])
    for role in (management_role, other_role):
        filtered = call(platform, listing_path + "?search=CORRECTED-" + local.upper() + "&role=" + role)
        assert [row["id"] for row in filtered["items"]] == [str(account)]
        assert set(filtered["items"][0]["managementRoles"]) == {management_role, other_role}
    unmatched = call(platform, listing_path + "?search=missing-qa-account")
    assert unmatched["total"] == 0 and unmatched["items"] == []
    call(management_actor, listing_path, status=403)
    assert call(management_actor, path)["managementAssignments"] == []
    revoke = "/assignments/" + directory[management_role]
    call(management_actor, revoke, "DELETE", status=403)
    call(platform, revoke, "DELETE", status=204)
    after = call(platform, path)
    assert after["managementAssignments"] == [{"id": directory[other_role], "name": other_role}]
    assert after["membership"]["status"] == "Active"
    remaining = {str(row[0]) for row in db.execute('SELECT "Id" FROM "Assignments" WHERE "UserId"=%s', (account,))}
    assert remaining == {str(row[0]) for row in existing} | {directory[other_role]}
    print(f"PASS direct {management_role} removal: only chosen role removed; other assignments and Active status retained", flush=True)
