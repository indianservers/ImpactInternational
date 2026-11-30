"""Render sample text layers over the regenerated artwork."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(__file__).resolve().parents[1] / "output"
art = Image.open(out / "ici-reference-artwork.png").convert("RGB")
sheet = Image.new("RGB", (1748, 1116), "#e5e9f0")
navy, gold, white = "#071633", "#b47a19", "#ffffff"

for row, (name, number, club) in enumerate([
    ("Ananya Rao", "ICI-0001", "ICI Vision Builders"),
    ("Arjun Kumar", "ICI-0002", "ICI Vizag Champions"),
]):
    for side, (top, bottom) in enumerate([(74, 638), (756, 1327)]):
        card = art.resize((856, 540), Image.Resampling.LANCZOS,
                          box=(0, top, art.width, bottom))
        draw = ImageDraw.Draw(card)

        def label(x, y, value, size, color=navy, bold=True, anchor="lt"):
            font = ImageFont.truetype("arialbd.ttf" if bold else "arial.ttf", size)
            for index, line in enumerate(value.splitlines()):
                draw.text((x, y + index * (size + 4)), line, font=font, fill=color, anchor=anchor)

        label(239 if not side else 257, 40, "IMPACT CLUBS", 43, navy if not side else white)
        label(241 if not side else 259, 96, "I N T E R N A T I O N A L", 21, "#edbd56" if side else gold)
        label(406 if not side else 414, 163, "MEMBERSHIP CARD" if not side else "Terms & Conditions", 29, anchor="mt")
        if not side:
            for idx, (key, value) in enumerate(zip(
                ["Name", "Membership ID", "Club Name", "Valid From", "Valid To"],
                [name, number, club, "01 April 2026", "31 March 2027"],
            )):
                y = 230 + idx * 38
                label(214, y, key, 18)
                label(357, y, value, 19)
        else:
            label(120, 231, "This card confirms your active membership in\nImpact Clubs International (ICI).", 18)
            label(120, 293, "Membership is personal, non-transferable, and for\nthe purpose of ICI learning, training, and\ncommunity activities only.", 18)
            label(120, 376, "The member agrees to uphold the values, ethics,\nand mission of Impact Clubs International.", 18)
        label(708, 252 if not side else 267, "30", 69, "#b6750d", anchor="mt")
        label(708, 323 if not side else 336, "YEARS OF", 19, anchor="mt")
        label(708, 378 if not side else 387, "EXCELLENCE", 19, white, anchor="mt")
        for x, word in zip((239, 365, 489, 615), ("LEARN", "TRAIN", "LEAD", "IMPACT")):
            label(x, 478, word, 18, white, anchor="mt")
        sheet.paste(card, (12 + side * 868, 12 + row * 552))
sheet.save(out / "ici-reference-filled-samples.png")
