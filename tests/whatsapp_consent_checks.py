"""Exercise signup and consent imports against an isolated migrated Impact QA database."""

import datetime
import json
import os
import urllib.parse
import uuid

from support import BASE, Client, PASSWORD, sql

assert BASE.startswith("http://127.0.0.1:")
assert os.environ["CLUBS_TEST_DATABASE"].startswith("clubs_certified_people_qa_")


def call(client, path, method="GET", body=None, status=200):
    actual, data = client.req(path, method, body)
    assert actual == status, (path, actual, data)
    return data


def login(email):
    client = Client()
    assert client.login(email)[0] == 200, email
    return client


admin = login("admin@example.test")
member = login("member.club1@example.test")
public = Client()
club = call(public, "/public/membership-options")["clubs"][0]
signup = "/public/membership-signup"
endpoint = "/communications/whatsapp/consent-import"


def applicant(opt_in):
    key = uuid.uuid4().hex
    email = f"qa-consent-{key[:12]}@example.test"
    phone = "+919" + str(int(key, 16) % 1000000000).zfill(9)
    body = dict(name="QA WhatsApp consent", email=email, phone=phone, password=PASSWORD,
                confirmation=PASSWORD, agreed=True, whatsAppOptIn=opt_in,
                clubId=club["id"], regionId=club["regionId"], nationalId=club["nationalId"])
    call(public, signup, "POST", body, 202)
    record = json.loads(sql(f"""
        SELECT json_build_object('userId',u."Id",'personId',a."PersonId",'tenantId',a."TenantId",
            'clubId',a."ClubId",'categoryId',a."CategoryId") FROM "Users" u
        JOIN "MembershipApplications" a ON a."ApplicantUserId"=u."Id" WHERE u."Email"='{email}'
    """))
    return record, email, phone, body


def preference(user_id):
    return sql(f"""SELECT "Transactional" FROM "CommunicationPreferences" WHERE "UserId"='{user_id}' AND "Channel"='WhatsApp'""")


opted_in, _, _, _ = applicant(True)
assert preference(opted_in["userId"]) == "t"
assert sql(f"""SELECT count(*) FROM "Audits" WHERE "ActorId"='{opted_in["userId"]}' AND "Action"='communications.whatsapp.consent.signup'""") == "1"

record, email, phone, body = applicant(False)
assert preference(record["userId"]) == ""
call(public, signup, "POST", {**body, "whatsAppOptIn": True}, 202)
assert preference(record["userId"]) == ""
print("PASS signup is optional, auditable, and repeated signup cannot opt an account in")

membership = "QA-CONSENT-" + uuid.uuid4().hex[:12].upper()
sql(f"""
    INSERT INTO "Memberships" ("Id","TenantId","PersonId","ClubId","CategoryId","Number","Status","JoinedAt","UpdatedAt","FinancialHold","Version")
    VALUES (gen_random_uuid(),'{record["tenantId"]}','{record["personId"]}','{record["clubId"]}',
        '{record["categoryId"]}','{membership}','Active',now(),now(),false,1)
""")
now = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")


def csv(mobile):
    return f"membership_id,mobile,consented_at,evidence_reference\n{membership},{mobile},{now},Paper form QA-42\n"


call(member, endpoint, "POST", {"csv": csv(phone)}, 403)
wrong_number = "+919111111111" if phone != "+919111111111" else "+919222222222"
assert call(admin, endpoint, "POST", {"csv": csv(wrong_number)})["ready"] == 0
assert call(admin, endpoint, "POST", {"csv": csv(phone)})["ready"] == 1
assert preference(record["userId"]) == ""
call(admin, endpoint, "POST", {"csv": csv(phone), "apply": True}, 400)
assert call(admin, endpoint, "POST", {"csv": csv(phone), "apply": True, "confirmed": True})["imported"] == 1
assert call(admin, endpoint, "POST", {"csv": csv(phone), "apply": True, "confirmed": True})["imported"] == 0
assert sql(f"""SELECT count(*) FROM "Audits" WHERE "Resource"='{record["personId"]}' AND "Action"='communications.whatsapp.consent.import'""") == "1"
print("PASS import requires admin authority and attestation, matches the saved number, previews without writes, and is idempotent")

preview = "/communications/audiences/preview"
audience = dict(orgId=record["clubId"], channel="WhatsApp", purpose="Transactional",
                rules=json.dumps(dict(orgId=record["clubId"], personIds=[record["personId"]])))
assert call(admin, preview, "POST", audience)["reachable"] == 1
sql(f"""UPDATE "PersonContacts" SET "Value"='{wrong_number}',"NormalizedValue"='{wrong_number[1:]}'
            WHERE "PersonId"='{record["personId"]}' AND "Kind"='Phone'""")
assert call(admin, preview, "POST", audience)["reachable"] == 0
sql(f"""UPDATE "PersonContacts" SET "Value"='{phone}',"NormalizedValue"='{phone[1:]}'
            WHERE "PersonId"='{record["personId"]}' AND "Kind"='Phone'""")
link = sql(f"""SELECT "Link" FROM "Mails" WHERE "UserId"='{record["userId"]}' AND "Kind"='verify' ORDER BY "Id" DESC LIMIT 1""")
token = urllib.parse.parse_qs(urllib.parse.urlparse(link).query)["token"][0]
call(public, "/auth/complete", "POST", {"token": token, "password": ""})
owner = login(email)
call(owner, "/communications/preferences", "PUT", dict(channel="WhatsApp", transactional=False, direct=False))
assert call(admin, endpoint, "POST", {"csv": csv(phone), "apply": True, "confirmed": True})["imported"] == 0
assert preference(record["userId"]) == "f"
print("PASS imported consent allows the saved number, excludes changed numbers, and preserves opt-outs")
