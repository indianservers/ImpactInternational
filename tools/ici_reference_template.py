"""Build the two-sided ICI membership card draft from layered artwork."""
from pathlib import Path
from hashlib import sha256
import json
import uuid

ROOT = Path(__file__).resolve().parent
ASSET_DIR = ROOT / "ici-card-artwork"
ASSETS = ("front", "back", "vivekananda", "abdul-kalam", "logo")
WIDTH, HEIGHT = 85.6, 53.98
SCALE = WIDTH / 1536
TRIM_TOP = (1024 - HEIGHT / SCALE) / 2
NAVY, GOLD, WHITE = "#07143b", "#a36b14", "#ffffff"


def asset_id(name):
    digest = sha256((ASSET_DIR / f"{name}.png").read_bytes()).hexdigest()
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"impact:ici-card:{name}:{digest}"))


def element(id, kind, x, y, width, height, **style):
    x, y = x * SCALE, (y - TRIM_TOP) * SCALE
    return dict(id=id, kind=kind, x=round(x, 3), y=round(y, 3),
                width=round(width * SCALE, 3), height=round(height * SCALE, 3), **style)


def image(name, x, y, size, id=None):
    return element(id or name, "Image", x, y, size, size, asset=asset_id(name))


def text(id, x, y, width, height, value="", size=2, color=NAVY, center=False, **style):
    return element(id, "Text", x, y, width, height, text=value, fontSize=size,
                   color=color, bold=True, align="Center" if center else "Left", **style)


def plate(name):
    return dict(id="artwork", kind="Image", x=0, y=0, width=WIDTH, height=HEIGHT,
                asset=asset_id(name), locked=True)


def footer(centers):
    return [text("footer-" + word.lower(), center - 115, 890, 230, 58, word,
                 size=2.2, color=WHITE, center=True)
            for center, word in zip(centers, ("L E A R N", "T R A I N", "L E A D", "I M P A C T"))]


def design():
    front = [
        plate("front"),
        image("vivekananda", 45, 72, 274),
        image("abdul-kalam", 1212, 74, 264),
        image("logo", 1130, 391, 360),
        text("brand", 350, 75, 836, 125, "IMPACT CLUBS", 6.05, center=True),
        text("international", 458, 190, 620, 67, "I N T E R N A T I O N A L", 2.94, GOLD, True),
        text("title", 459, 285, 618, 73, "MEMBERSHIP CARD", 3.05, center=True),
        element("photo", "Image", 77, 402, 314, 355, binding="member.photo", radius=2.05),
    ]
    for i, (caption, key, y) in enumerate([
        ("Name", "member.full_name", 413),
        ("Membership ID", "member.member_id", 478),
        ("Club Name", "member.club_name", 542),
        ("Valid From", "card.issue_date", 610),
        ("Valid To", "card.expiry_date", 683),
    ]):
        front.extend([
            text(f"label-{i}", 474, y, 255, 50, caption, 2.3 if i != 1 else 1.75),
            text(f"colon-{i}", 726, y, 26, 50, ":", 2.3),
        ])
        if i < 3:
            front.extend([
                element(f"rule-{i}", "Rect", 761, y + 49, 351, 2, fill=NAVY),
                text(f"value-{i}", 763, y - 3, 346, 52, size=1.22 if i != 1 else 1.9, binding=key),
            ])
        else:
            front.append(text(f"value-{i}", 780, y + 3, 310 if i == 3 else 348, 47,
                              size=2.02, binding=key, center=True))
    front += footer((282, 600, 904, 1204))

    back = [
        plate("back"),
        image("logo", 99, 75, 306),
        text("brand", 482, 77, 655, 105, "IMPACT CLUBS", 4.72, WHITE, True),
        element("international-band", "Rect", 555, 175, 515, 49, fill="#061334"),
        text("international", 556, 177, 512, 50, "I N T E R N A T I O N A L", 2.43, "#f6d171", True),
        text("title", 455, 264, 683, 83, "Terms & Conditions", 3.25, center=True),
        text("term-1", 190, 406, 964, 62,
             "This card confirms your active membership in Impact Clubs International (ICI).", 1.34),
        text("term-2", 190, 485, 964, 78,
             "Membership is personal, non-transferable, and for the purpose of\nICI learning, training, and community activities only.", 1.65),
        text("term-3", 190, 582, 964, 78,
             "The member agrees to uphold the values, ethics, and mission of\nImpact Clubs International.", 1.65),
        text("anniversary-years", 1247, 519, 147, 31, "YEARS OF", 1.34, center=True),
        text("anniversary-excellence", 1207, 562, 226, 42, "EXCELLENCE", 1.58, WHITE, True),
        text("id-badge", 162, 764, 197, 56, "ICI ID Card", 1.67, WHITE, True),
        text("president-name", 794, 776, 507, 35, "Dr. R. Venkateswara Rao", 1.91, center=True),
        text("president-title", 861, 815, 407, 37, "National President of ICI", 1.61, "#f6d171", True),
    ] + footer((315, 611, 897, 1177))
    return dict(width=WIDTH, height=HEIGHT, bleed=3, safe=3, doubleSided=True,
                front=dict(background=NAVY, elements=front),
                back=dict(background=NAVY, elements=back))


if __name__ == "__main__":
    print(json.dumps(design(), ensure_ascii=True))
