"""Update the existing ICI card draft with two artwork plates and native text layers."""
import getpass
import hashlib
import io
import json
import sys
import uuid
from pathlib import Path

import paramiko
from PIL import Image

root = Path(__file__).resolve().parents[1]
art = Image.open(root / "output/ici-reference-artwork.png").convert("RGB")
storage = "/mnt/volume_sfo3_1785477034157/impact-members/storage"
template = "b90ff76b-6fc6-4aba-a4e2-6b95a5c4e394"
navy, gold, white = "#071633", "#b47a19", "#ffffff"


def label(id, x, y, w, h, value="", size=2, color=navy, center=False, binding=""):
    return dict(id=id, kind="Text", x=x, y=y, width=w, height=h, text=value,
                fontSize=size, color=color, bold=True, align="Center" if center else "Left", binding=binding)


assets, sides = [], []
for back, (top, bottom) in enumerate(((74, 638), (756, 1327))):
    data = io.BytesIO()
    art.crop((0, top, art.width, bottom)).resize((1284, 810), Image.Resampling.LANCZOS).save(data, "JPEG", quality=95)
    content = data.getvalue()
    asset, key = str(uuid.uuid4()), uuid.uuid4().hex
    assets.append((asset, key, content))
    elements = [
        dict(id="artwork", kind="Image", x=0, y=0, width=85.6, height=53.98, asset=asset, locked=True),
        label("brand", 24 if not back else 26, 3.5, 38, 5.7, "IMPACT CLUBS", 4.3, white if back else navy),
        label("international", 24 if not back else 26, 9.3, 36, 3.5, "I N T E R N A T I O N A L", 2, "#edbd56" if back else gold),
        label("title", 24.6, 15.4, 32.5, 5.5, "Terms & Conditions" if back else "MEMBERSHIP CARD", 2.7, center=True),
        label("anniversary-number", 62.5, 24.8 if not back else 26.7, 17, 7.7, "30", 6.8, gold, True),
        label("anniversary-years", 62.5, 32.2 if not back else 33.7, 17, 3, "YEARS OF", 1.8, center=True),
        label("anniversary-excellence", 62.5, 37.3 if not back else 38.1, 17, 3, "EXCELLENCE", 1.75, white, True),
    ]
    for index, word in enumerate(("LEARN", "TRAIN", "LEAD", "IMPACT")):
        elements.append(label(f"footer-{index}", 19.5 + 12.4*index, 47.4, 9, 3.3, word, 1.8, white, True))
    if back:
        for index, (y, value) in enumerate([
            (22.3, "This card confirms your active membership in Impact Clubs International (ICI)."),
            (28.8, "Membership is personal, non-transferable, and for the purpose of ICI learning, training, and community activities only."),
            (36.5, "The member agrees to uphold the values, ethics, and mission of Impact Clubs International."),
        ]):
            elements.append(label(f"term-{index}", 12, y, 45, 6.5, value, 1.8))
    else:
        elements.append(dict(id="photo", kind="Image", x=6.2, y=23.8, width=12.3, height=18.5, binding="member.photo", radius=1))
        for index, (caption, field) in enumerate([
            ("Name", "member.full_name"), ("Membership ID", "member.member_id"),
            ("Club Name", "member.club_name"), ("Valid From", "card.issue_date"), ("Valid To", "card.expiry_date"),
        ]):
            y = 22.5 + index*4.05
            elements.extend([label(f"label-{index}", 21.4, y, 13.5, 3.8, caption, 1.75),
                             label(f"value-{index}", 35.5, y, 24, 4, size=1.85, binding=field)])
    sides.append(dict(background=navy, elements=elements))

if len(sys.argv) == 2:
    reference = Image.open(sys.argv[1]).convert("RGB")
    signature = reference.crop((88, 685, 516, 765))
    data = io.BytesIO()
    signature.save(data, "JPEG", quality=96)
    asset, key = str(uuid.uuid4()), uuid.uuid4().hex
    assets.append((asset, key, data.getvalue()))
    sides[0]["elements"].extend([
        dict(id="president-signature", kind="Image", x=6, y=42.5, width=22.5, height=4.2, asset=asset),
        label("president-name", 29, 42.6, 32, 2.2, "Dr. R. Venkateswara Rao", 1.65),
        label("president-title", 29, 44.8, 32, 2.1, "National President of ICI", 1.5),
    ])
layout = json.dumps(dict(width=85.6, height=53.98, bleed=3, safe=3, doubleSided=True, front=sides[0], back=sides[1]))
sql = f"""BEGIN;
CREATE TEMP TABLE target AS SELECT t."Id",t."OrgId",t."TenantId",u."Id" actor
FROM "CertificateTemplates" t CROSS JOIN "Users" u WHERE t."Id"='{template}'
AND t."Type"='IdCard' AND t."Active" AND u."Email"='saisatish@indianservers.com' AND u."PlatformAdmin";
DO $$ BEGIN IF (SELECT count(*) FROM target)<>1 THEN RAISE EXCEPTION 'Unexpected template scope'; END IF; END $$;
"""
for index, (asset, key, content) in enumerate(assets):
    digest = hashlib.sha256(content).hexdigest()
    name = ("front", "back", "president signature")[index]
    sql += f"""
INSERT INTO "GovernanceDocuments" ("Id","OrgId","TenantId","ObjectKey","Folder","Tags","Visibility","SharedUsers","CurrentVersion","Kind","Title","FileName","ContentType","Content","Sha256","UploaderId","ShareWithSuccessors","At","Status")
SELECT '{asset}',"OrgId","TenantId",'{key}','ID Card Assets','','Organization','[]',1,'Supporting','ICI anniversary {name}','ici-{name}.jpg','image/jpeg',decode('','hex'),'{digest}',actor,false,now(),'Available' FROM target;
INSERT INTO "DocumentVersions" ("Id","OrgId","TenantId","Version","UpdatedAt","DocumentId","Number","ObjectKey","FileName","ContentType","Sha256","Size","UploaderId")
SELECT gen_random_uuid(),"OrgId","TenantId",1,now(),'{asset}',1,'{key}','ici-{name}.jpg','image/jpeg','{digest}',{len(content)},actor FROM target;
"""
if len(sys.argv) == 2:
    sql += """
LOCK TABLE "Memberships" IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE roster_numbers AS
WITH occupied AS (
  SELECT coalesce(max(substring("Number" from 5)::integer),0) highest FROM "Memberships"
  WHERE "Number" ~ '^ICI-[0-9]{4}$'
)
SELECT m."Id", greatest(occupied.highest,(SELECT last_value FROM membership_numbers))
    + row_number() OVER (ORDER BY m."Number",m."Id") AS seq
FROM "Memberships" m JOIN target t ON t."TenantId"=m."TenantId" CROSS JOIN occupied
WHERE m."Number" ~ '^ICI-ROSTER-[0-9]+$';
DO $$ DECLARE last_number bigint; BEGIN
SELECT max(seq) INTO last_number FROM roster_numbers;
IF last_number > 9999 THEN RAISE EXCEPTION 'Four-digit membership ID range exhausted'; END IF;
IF last_number IS NOT NULL THEN
  EXECUTE format('ALTER SEQUENCE membership_numbers RESTART WITH %s',last_number+1);
END IF;
END $$;
WITH changed AS (
UPDATE "Memberships" m SET "Number"='ICI-'||lpad(r.seq::text,4,'0'),
  "Version"=m."Version"+1,"UpdatedAt"=now()
FROM roster_numbers r WHERE m."Id"=r."Id" RETURNING m."Id"
) SELECT 'membership IDs updated',count(*) FROM changed;
"""
sql += f"""UPDATE "CertificateTemplates" t SET "Layout"=$layout${layout}$layout$,"Version"=t."Version"+1,"UpdatedAt"=now()
FROM target WHERE t."Id"=target."Id" RETURNING t."Name",t."Version";
COMMIT;
"""

with paramiko.SSHClient() as ssh:
    ssh.load_host_keys(str(root / ".infra/impact-known-hosts"))
    ssh.connect("164.92.119.35", username="root", password=getpass.getpass("SSH password: "),
                look_for_keys=False, allow_agent=False, timeout=10)
    with ssh.open_sftp() as sftp:
        for _, key, content in assets:
            path = f"{storage}/{key}"
            sftp.putfo(io.BytesIO(content), path, file_size=len(content))
            sftp.chmod(path, 0o644)
    stdin, stdout, stderr = ssh.exec_command(
        "runuser -u impact-db -- /usr/lib/postgresql/18/bin/psql -X -qAt "
        "-h /mnt/volume_sfo3_1785477034157/impact-members/run -p 5545 -d clubs_impact -v ON_ERROR_STOP=1")
    stdin.write(sql.encode())
    stdin.channel.shutdown_write()
    print(stdout.read().decode(), end="")
    print(stderr.read().decode(), end="")
    raise SystemExit(stdout.channel.recv_exit_status())
