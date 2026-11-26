"""Verify announcements and activity publishing with the seeded local QA database."""

import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from support import BASE, Client

assert BASE == "http://127.0.0.1:5095"
assert os.environ["CLUBS_TEST_DATABASE"] == "clubs_local_dues_qa_20261120"


def login(email):
    client = Client()
    assert client.login(email)[0] == 200, email
    return client


def call(client, path, method="GET", payload=None, expected=200):
    status, result = client.req(path, method, payload)
    assert status == expected, (path, status, result)
    return result


club, region, national, international = (
    login(role + ".president@example.test")
    for role in ("club", "regional", "national", "international")
)
member, sibling = (login(email) for email in ("member.club1@example.test", "member.club2@example.test"))
admin = login("saisatish@indianservers.com")
tag = uuid4().hex[:10]
scopes = [call(actor, "/communications/member-scope") for actor in (club, region, national, international)]
assert [scope["type"] for scope in scopes] == ["Club", "Region", "National", "International"]
for index, (actor, scope) in enumerate(zip((club, region, national, international), scopes)):
    call(actor, "/communications/capabilities", expected=403)
    request = {
        "orgId": scope["id"], "title": f"QA {scope['type']} announcement {tag}",
        "body": "Hello {{member_name}}, this is an in-app announcement.",
        "requestKey": str(uuid4()),
    }
    result = call(actor, "/communications/member-messages", "POST", request)
    assert result["delivered"] == scope["reachableMembers"]
    assert call(actor, "/communications/member-messages", "POST", request) == result
    assert call(actor, "/communications/member-messages")[0]["id"] == result["id"]
    received = next(item for item in call(member, "/communications/announcements") if item["id"] == result["id"])
    assert "{{member_name}}" not in received["body"] and not received["seen"]
    assert (result["id"] in {item["id"] for item in call(sibling, "/communications/announcements")}) == (index > 0)
    ack = "/communications/announcements/" + result["id"] + "/acknowledge"
    call(member, ack, "POST", {}, 204)
    assert next(item for item in call(member, "/communications/announcements") if item["id"] == result["id"])["seen"]
    if index == 0:
        call(sibling, ack, "POST", {}, 404)
        call(member, "/communications/member-messages", "POST", request, 403)
        call(actor, "/communications/member-messages", "POST", {**request, "orgId": scopes[1]["id"]}, 403)


def activity(scope, visibility):
    return {
        "orgId": scope["id"], "title": f"QA {visibility} activity {tag}",
        "body": "A completed community activity published by a president.",
        "category": "Community service",
        "activityOn": str(datetime.now(timezone(timedelta(hours=5, minutes=30))).date()),
        "visibility": visibility, "requestKey": str(uuid4()),
    }


club_payload = activity(scopes[0], "Club")
club_post = call(club, "/community/posts", "POST", club_payload)
assert club_post["status"] == "Published"
assert call(club, "/community/posts", "POST", club_payload) == club_post
call(member, "/community/posts/" + club_post["id"])
call(sibling, "/community/posts/" + club_post["id"], expected=404)
call(member, "/community/posts", "POST", activity(scopes[0], "Club"), 403)
call(club, "/community/posts", "POST", activity(scopes[0], "International"), 403)
call(club, "/community/posts", "POST", activity(scopes[1], "Region"), 403)
hq_post = call(international, "/community/posts", "POST", activity(scopes[3], "International"))
assert hq_post["status"] == "Published"
call(member, "/community/posts/" + hq_post["id"])

policy = call(admin, "/community/policy")
if not policy["requirePublicApproval"]:
    call(admin, "/community/policy", "PUT", {"requirePublicApproval": True, "version": policy["version"]})
_, workspaces = admin.req("/workspaces")
public_feed = "/public/activities/" + workspaces[0]["tenantId"]
visitor = Client()
for actor, owner, approver in ((club, scopes[0], region), (international, scopes[3], admin)):
    post = call(actor, "/community/posts", "POST", activity(owner, "Public"))
    assert post["status"] == "Pending"
    public_post = public_feed + "?postId=" + post["id"]
    assert not call(visitor, public_post)["items"]
    assert post["id"] in {item["id"] for item in call(approver, "/community/review")}
    review = "/community/posts/" + post["id"] + "/review"
    approval = {"decision": "Approve", "version": post["version"]}
    call(actor, review, "POST", approval, 403)
    assert call(approver, review, "POST", approval)["status"] == "Published"
    assert call(visitor, public_post)["items"][0]["id"] == post["id"]

print("PASS: four president announcement scopes, recipient isolation, read status, retries, internal publication, and both public approval paths.")
