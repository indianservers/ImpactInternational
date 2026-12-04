"""Build a roster import transaction for review or commit."""
import base64
import json
import re
import sys
from collections import Counter
from pathlib import Path

import openpyxl

root = Path(__file__).resolve().parents[1]
sheet = openpyxl.load_workbook(root / "ICI_COMPLETE_CLEANED.xlsx", read_only=True, data_only=True)["Members"]
rows = []
for index, row in enumerate(sheet.iter_rows(min_row=2, max_col=9, values_only=True), 2):
    _, name, phone, email, portfolio, address, club, region, fund = [str(value or "").strip() for value in row]
    rows.append(dict(row_number=index, name=name, phone=phone, email=email.lower(), portfolio=portfolio,
                     address=address, club=club, region=region, fund=fund.upper() == "YES"))
assert len(rows) == 2427 and all(r["name"] and r["club"] and re.fullmatch(r"Region-\d+", r["region"]) for r in rows)
emails = Counter(row["email"] for row in rows)
for row in rows:
    if emails[row["email"]] > 1 or row["email"] == "saisatish@indianservers.com":
        row["email"] = ""

payload = base64.b64encode(json.dumps(rows, ensure_ascii=False).encode()).decode()
prior = (root / ".infra/r2r4-import/replace_members.sql").read_text(encoding="utf-8-sig")
context = prior.split("CREATE TEMP TABLE old_orgs")[0]
units = prior[prior.index('INSERT INTO "Orgs"'):prior.index("CREATE TEMP TABLE import_people")]
members = prior[prior.index('INSERT INTO "Persons"'):]
members = members.replace("R2&R4.xlsx", "ICI_COMPLETE.xlsx")
members = members.replace("'Active',now()", "CASE WHEN i.email='' THEN 'Inactive' ELSE 'Active' END,now()")
members = members.replace("'','Active','Imported from ICI_COMPLETE.xlsx'", "'',m.\"Status\",CASE WHEN m.\"Status\"='Inactive' THEN 'Missing details' ELSE 'Imported from ICI_COMPLETE.xlsx' END")
accounts = (root / "server/MemberAccounts.cs").read_text(encoding="utf-8-sig")
print("BEGIN;")
print(context)
print(f"""
DO $$ BEGIN
IF (SELECT count(*) FROM reset_context) <> 1 THEN RAISE EXCEPTION 'Unexpected administrator scope'; END IF;
END $$;
CREATE TEMP TABLE protected_admin ON COMMIT DROP AS
SELECT to_jsonb(u) snapshot FROM "Users" u JOIN reset_context x ON x.admin=u."Id";
CREATE TEMP TABLE source_members ON COMMIT DROP AS
SELECT *, ''::text AS serial, ''::text AS pan
FROM jsonb_to_recordset(convert_from(decode('{payload}','base64'),'UTF8')::jsonb)
AS r(row_number integer,name text,phone text,email text,portfolio text,address text,club text,region text,fund boolean);
CREATE TEMP TABLE existing_units ON COMMIT DROP AS
SELECT o."Id" id, o."ParentId" parent, o."Name" name, l."Name" level, o."Code" code
FROM "Orgs" o JOIN "Levels" l ON l."Id"=o."LevelId" CROSS JOIN reset_context x
WHERE o."TenantId"=x.tenant;
CREATE TEMP TABLE import_units(id uuid,level text,parent uuid,name text,code text,region text) ON COMMIT DROP;
INSERT INTO import_units SELECT e.id,'National',e.parent,e.name,e.code,'' FROM existing_units e
JOIN reset_context x ON x.root=e.parent WHERE e.code='ICI-INDIA';
INSERT INTO import_units
SELECT coalesce(e.id,gen_random_uuid()),'Region',n.id,r.region,coalesce(e.code,'ICI-'||upper(r.region)),r.region
FROM (SELECT DISTINCT region FROM source_members) r JOIN import_units n ON n.level='National'
LEFT JOIN existing_units e ON e.parent=n.id AND e.level='Region'
AND regexp_replace(lower(e.name),'[^a-z0-9]','','g')=replace(lower(r.region),'-','')
WHERE n.level='National';
INSERT INTO import_units
SELECT coalesce(e.id,gen_random_uuid()),'Club',r.id,c.club,
coalesce(e.code,'ICI-R'||split_part(c.region,'-',2)||'-'||upper(left(md5(lower(c.club)),10))),c.region
FROM (SELECT region,min(club) club FROM source_members GROUP BY region,lower(club)) c
JOIN import_units r ON r.level='Region' AND r.region=c.region
LEFT JOIN existing_units e ON e.level='Club' AND e.parent=r.id AND lower(trim(e.name))=lower(c.club);
DO $$ BEGIN
IF (SELECT count(*) FROM import_units WHERE level='Club')<>118
OR (SELECT count(*) FROM import_units WHERE level='Region')<>18
THEN RAISE EXCEPTION 'Unexpected hierarchy mapping count'; END IF;
END $$;
""")
print(units.replace("ORDER BY CASE", 'WHERE NOT EXISTS (SELECT 1 FROM existing_units e WHERE e.id=i.id)\nORDER BY CASE'))
print("""
CREATE TEMP TABLE import_people ON COMMIT DROP AS
SELECT source.*,gen_random_uuid() person_id,gen_random_uuid() membership_id,unit.id club_id,
       nextval('membership_numbers') sequence
FROM source_members source JOIN import_units unit ON unit.level='Club' AND unit.region=source.region AND lower(unit.name)=lower(source.club)
WHERE NOT EXISTS (
  SELECT 1 FROM "Memberships" m JOIN "Persons" p ON p."Id"=m."PersonId"
  WHERE m."ClubId"=unit.id AND lower(trim(p."DisplayName"))=lower(trim(source.name))
);
DO $$ BEGIN
IF EXISTS (SELECT 1 FROM import_people WHERE sequence NOT BETWEEN 1 AND 9999)
THEN RAISE EXCEPTION 'Four-digit ICI membership ID range is exhausted'; END IF;
END $$;
ALTER TABLE import_people ADD COLUMN number text;
UPDATE import_people SET number='ICI-'||lpad(sequence::text,4,'0');
""")
print(members)
for key in ("ProvisionSql", "GrantsSql"):
    sql = re.search(r'const string ' + key + r' = """(.*?)"""', accounts, re.S)[1]
    print(sql.replace("@person_ids", '(ARRAY(SELECT person_id FROM import_people WHERE email<>\'\'))'))
print("""
UPDATE "Memberships" m SET "Status"='Inactive'
FROM import_people i JOIN "Persons" p ON p."Id"=i.person_id
WHERE m."Id"=i.membership_id AND m."Status"='Active' AND p."UserId" IS NULL;
INSERT INTO "MembershipHistory" ("Id","TenantId","MembershipId","CategoryId","OldStatus","NewStatus","Reason","EffectiveAt","RecordedAt","ActorId")
SELECT gen_random_uuid(),x.tenant,m."Id",m."CategoryId",'Active','Inactive','Missing details',now(),now(),x.admin
FROM import_people i JOIN "Memberships" m ON m."Id"=i.membership_id
JOIN "Persons" p ON p."Id"=i.person_id CROSS JOIN reset_context x
WHERE i.email<>'' AND p."UserId" IS NULL;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM "Users" u JOIN reset_context x ON x.admin=u."Id"
JOIN protected_admin a ON a.snapshot=to_jsonb(u)) THEN RAISE EXCEPTION 'Protected admin changed'; END IF;
END $$;
SELECT m."Status",count(*),count(p."UserId")
FROM import_people i JOIN "Memberships" m ON m."Id"=i.membership_id JOIN "Persons" p ON p."Id"=i.person_id
GROUP BY m."Status";
SELECT 'total',m."Status",count(*) FROM "Memberships" m JOIN reset_context x ON x.tenant=m."TenantId" GROUP BY m."Status";
""")
print("COMMIT;" if sys.argv[1:] == ["commit"] else "ROLLBACK;")
