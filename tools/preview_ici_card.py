import json
import subprocess
import sys
import textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1]
layout = json.loads(subprocess.check_output([sys.executable, str(Path(__file__).with_name("ici_card_template.py"))]))
scale = 10
width, height = 856, 540
preview = Image.new("RGB", (width * 2 + 36, height * 2 + 36), "#e4e8ef")
for row, (name, number, club) in enumerate([
    ("Ananya Rao", "ICI-SAMPLE-002", "ICI Vision Builders"),
    ("Arjun Kumar", "ICI-SAMPLE-003", "ICI Vizag Champions"),
]):
    values = dict(zip(
        ["member.full_name", "member.member_id", "member.club_name", "card.issue_date", "card.expiry_date"],
        [name, number, club, "01 April 2026", "31 March 2027"]))
    for column, side in enumerate(["front", "back"]):
        card = Image.new("RGB", (width, height), layout[side]["background"])
        draw = ImageDraw.Draw(card)
        for e in layout[side]["elements"]:
            x, y, w, h = (round(e[k] * scale) for k in ("x", "y", "width", "height"))
            if e["kind"] == "Rect":
                draw.rounded_rectangle((x, y, x+w, y+h), radius=round(e["radius"]*scale), fill=e["fill"])
            elif e["kind"] == "Image":
                if e["binding"] == "association.logo":
                    draw.ellipse((x, y, x+w, y+h), fill="#ffffff", outline="#e6b950", width=4)
                    draw.text((x+w/2, y+h/2), "ICI", fill="#101e40", anchor="mm",
                              font=ImageFont.truetype("arialbd.ttf", 30))
                else:
                    draw.ellipse((x+55, y+34, x+115, y+94), fill="#8590a6")
                    draw.rounded_rectangle((x+32, y+103, x+138, y+177), radius=32, fill="#8590a6")
            else:
                value = values.get(e["binding"], e["text"])
                font = ImageFont.truetype("arialbd.ttf" if e["bold"] else "arial.ttf", round(e["fontSize"]*scale))
                center = e["align"] == "Center"
                for index, line in enumerate(textwrap.wrap(value, width=max(1, round(w / font.getlength("n"))))):
                    draw.text((x+w/2 if center else x, y+index*(font.size+3)), line,
                              font=font, fill=e["color"], anchor="mt" if center else "lt")
        preview.paste(card, (12 + column*(width+12), 12 + row*(height+12)))
target = root / "output" / "ici-card-samples.png"
preview.save(target)
print(target)
