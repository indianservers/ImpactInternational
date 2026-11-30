import re
from collections import defaultdict
from pathlib import Path
import openpyxl

SRC = Path(r"C:\Users\Sai Satish\Downloads\ICI_COMPLETE.xlsx")
OUT = Path(r"C:\Indian Servers\Impact Internation\ICI_COMPLETE_CLEANED.xlsx")
wb = openpyxl.load_workbook(SRC)
src = wb[wb.sheetnames[0]]
headers = [src.cell(1, c).value for c in range(1, 10)]

def t(v): return "" if v is None else str(v).strip()
def n(v): return re.sub(r"\s+", " ", t(v)).casefold()
def email(v): return re.sub(r"\s+", "", t(v).replace("\n", " ").replace("\t", " ")).casefold()
def phone(v):
    d = re.sub(r"\D", "", t(v))
    if len(d) == 10: return d
    if len(d) in (12, 13) and d.startswith("91"): return d[-10:]
    return ""
def region(v):
    m = re.search(r"(\d+)", t(v))
    return f"Region-{int(m.group(1))}" if m else t(v)

rows, issues, seen = [], [], set()
phones, emails = defaultdict(list), defaultdict(list)
for r in range(2, src.max_row + 1):
    raw = [src.cell(r, c).value for c in range(1, 10)]
    if not any(t(v) for v in raw): continue
    name, ph, em, portfolio, address, club, reg, benevolent = raw[1:9]
    ph0, em0, club1, reg1 = t(ph), t(em), re.sub(r"\s+", " ", t(club)).strip(), region(reg)
    ph1, em1 = phone(ph), email(em)
    key = (n(name), n(club1), n(reg1))
    if key in seen:
        issues.append([r, t(name), "Duplicate record", "Skipped exact normalized name + club + region duplicate", ph0, em0, club1, reg1])
        continue
    seen.add(key)
    if not ph1: issues.append([r, t(name), "Missing/invalid phone", "Review and correct; imported blank", ph0, em0, club1, reg1])
    if not em0: issues.append([r, t(name), "Missing email", "Add email address", ph0, em0, club1, reg1])
    elif not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", em1):
        issues.append([r, t(name), "Invalid email", "Review and correct; imported blank", ph0, em0, club1, reg1]); em1 = ""
    if ph1: phones[ph1].append(r)
    if em1: emails[em1].append(r)
    rows.append([None, t(name), ph1, em1, re.sub(r"\s+", " ", t(portfolio)).strip(), t(address), club1, reg1, t(benevolent).upper()])
for key, rs in phones.items():
    if len(rs) > 1:
        for r in rs: issues.append([r, t(src.cell(r, 2).value), "Duplicate phone", f"Shared with {len(rs)-1} other record(s); confirm ownership", key, "", t(src.cell(r, 7).value), region(src.cell(r, 8).value)])
for key, rs in emails.items():
    if len(rs) > 1:
        for r in rs: issues.append([r, t(src.cell(r, 2).value), "Duplicate email", f"Shared with {len(rs)-1} other record(s); confirm ownership", "", key, t(src.cell(r, 7).value), region(src.cell(r, 8).value)])

src.delete_rows(1, src.max_row)
src.append(headers)
for row in rows: src.append(row)
src.title = "Members"
if "Issues" in wb.sheetnames: del wb["Issues"]
iss = wb.create_sheet("Issues")
iss.append(["Source row", "Member", "Issue", "Admin action", "Phone", "Email", "Club", "Region"])
for row in sorted(issues, key=lambda x: (x[0], x[2])): iss.append(row)
for ws in (src, iss):
    ws.freeze_panes = "A2"; ws.auto_filter.ref = ws.dimensions
    for cell in ws[1]:
        cell.font = openpyxl.styles.Font(bold=True, color="FFFFFF")
        cell.fill = openpyxl.styles.PatternFill("solid", fgColor="1F4E78")
    for col in range(1, ws.max_column + 1):
        letter = openpyxl.utils.get_column_letter(col)
        ws.column_dimensions[letter].width = min(max(12, max(len(t(ws.cell(r, col).value)) for r in range(1, min(ws.max_row, 200) + 1)) + 2), 42)
wb.save(OUT)
print(f"created={OUT}\nmembers={len(rows)} issues={len(issues)}")
