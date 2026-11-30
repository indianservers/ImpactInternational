"""Generate the editable two-sided ICI anniversary card layout."""
import json
import sys

NAVY, GOLD, WHITE = "#101e40", "#e6b950", "#ffffff"


def box(id, x, y, width, height, fill, radius=0):
    return dict(id=id, kind="Rect", x=x, y=y, width=width, height=height, fill=fill, radius=radius)


def text(id, x, y, width, height, value="", *, size=2.2, color=NAVY, bold=False, align="Left", binding=""):
    return dict(id=id, kind="Text", x=x, y=y, width=width, height=height,
                text=value, fontSize=size, color=color, bold=bold, align=align, binding=binding)


def image(id, x, y, width, height, binding):
    return dict(id=id, kind="Image", x=x, y=y, width=width, height=height, binding=binding)


def frame():
    return [
        box("border", 1, 1, 83.6, 51.98, GOLD, 3),
        box("field", 1.7, 1.7, 82.2, 50.58, "#faf7ef", 2.5),
        box("header", 2, 2, 81.6, 13, NAVY, 2),
        image("logo", 4, 3, 10, 10, "association.logo"),
        text("brand", 16, 3, 64, 5.2, "IMPACT CLUBS", size=4.4, color=WHITE, bold=True),
        text("international", 16, 9, 64, 4, "I N T E R N A T I O N A L", color=GOLD, bold=True),
        box("footer", 2, 47.5, 81.6, 4.5, NAVY, 1),
        text("motto", 4, 48, 77.6, 3.8, "LEARN   |   TRAIN   |   LEAD   |   IMPACT",
             color=WHITE, align="Center", bold=True, size=1.9),
    ]


front = frame() + [
    box("title-band", 4, 15.7, 77.6, 5, GOLD, 1),
    text("title", 4, 16.1, 77.6, 4.3, "MEMBERSHIP CARD", align="Center", bold=True, size=3),
    box("photo-border", 4, 23, 18, 22, GOLD, 1.5),
    box("photo-background", 4.5, 23.5, 17, 21, "#e7eaf0", 1),
    image("photo", 4.5, 23.5, 17, 21, "member.photo"),
]
for index, (label, key) in enumerate([
    ("Name", "member.full_name"), ("Membership ID", "member.member_id"),
    ("Club Name", "member.club_name"), ("Valid From", "card.issue_date"),
    ("Valid To", "card.expiry_date"),
]):
    y = 22.2 + index * 4.7
    front.extend([
        text(f"label-{index}", 24, y, 17, 4.5, label, size=1.9, bold=True),
        text(f"value-{index}", 42, y, 39.5, 4.5, size=2, binding=key),
    ])

back = frame() + [
    box("title-band", 4, 15.7, 77.6, 5, GOLD, 1),
    text("title", 4, 16.1, 77.6, 4.3, "Terms & Conditions", align="Center", bold=True, size=3),
    text("terms-1", 5, 22, 60, 6, "This card confirms your active membership in Impact Clubs International (ICI).", size=1.85),
    text("terms-2", 5, 28.5, 60, 8, "Membership is personal, non-transferable, and for the purpose of ICI learning, training, and community activities only.", size=1.85),
    text("terms-3", 5, 37, 60, 8, "The member agrees to uphold the values, ethics, and mission of Impact Clubs International.", size=1.85),
    box("anniversary-band", 66, 24, 15.5, 20, NAVY, 2),
    text("anniversary-number", 66, 26, 15.5, 8, "30", size=6, color=GOLD, align="Center", bold=True),
    text("anniversary-caption", 66, 35, 15.5, 7, "YEARS OF\nEXCELLENCE", size=1.65, color=WHITE, align="Center", bold=True),
]
layout = json.dumps(dict(width=85.6, height=53.98, bleed=3, safe=3, doubleSided=True,
                         front=dict(background=NAVY, elements=front), back=dict(background=NAVY, elements=back)))
if sys.argv[1:] == ["install"]:
    print(f"""
BEGIN;
LOCK TABLE "CertificateTemplates" IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE card_target AS
SELECT o."TenantId",o."Id" FROM "Orgs" o
JOIN "Associations" a ON a."Id"=o."TenantId"
WHERE o."ParentId" IS NULL AND a."Name"='Impact International';
DO $$ BEGIN
IF (SELECT count(*) FROM card_target)<>1 THEN RAISE EXCEPTION 'Unexpected template scope'; END IF;
END $$;
INSERT INTO "CertificateTemplates" ("Id","TenantId","OrgId","Name","Type","Layout","Active","Version","UpdatedAt")
SELECT gen_random_uuid(),s."TenantId",s."Id",'ICI 30 Years Membership Card','IdCard',
       $layout${layout}$layout$,true,1,now()
FROM card_target s
WHERE NOT EXISTS (SELECT 1 FROM "CertificateTemplates" t WHERE t."TenantId"=s."TenantId"
AND t."OrgId"=s."Id" AND t."Name"='ICI 30 Years Membership Card' AND t."Type"='IdCard');
SELECT t."Id",t."Name" FROM "CertificateTemplates" t JOIN card_target s ON s."Id"=t."OrgId"
WHERE t."Name"='ICI 30 Years Membership Card' AND t."Type"='IdCard';
COMMIT;
""")
else:
    print(layout)
