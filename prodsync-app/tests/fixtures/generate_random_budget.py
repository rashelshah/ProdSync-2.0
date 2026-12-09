"""
Generates a random production budget workbook + CSV + the ground-truth totals the importer must reproduce.

    python3 -m venv /tmp/v && /tmp/v/bin/pip install openpyxl
    /tmp/v/bin/python tests/fixtures/generate_random_budget.py [seed]

Writes random-budget.xlsx, random-budget.csv and random-budget.expected.json next to this script.
The totals are computed here (not by the importer) so the test is an independent check.
"""
import csv, json, random, sys
from pathlib import Path
import openpyxl
from openpyxl.styles import Font, PatternFill

seed = int(sys.argv[1]) if len(sys.argv) > 1 else 20260101
rng = random.Random(seed)
here = Path(__file__).parent

# section title -> (bucket/allocation department the importer should pick, item vocabulary)
SECTIONS = [
    ("Cast", "production", ["Lead Hero", "Lead Heroine", "Villain", "Supporting Actor", "Child Artist", "Junior Artists"]),
    ("Crew", "crew", ["Director", "Associate Director", "Cinematographer", "Gaffer", "Sound Recordist", "Production Manager", "Editor Assistant"]),
    ("Camera Equipment", "camera", ["Camera Package", "Lens Kit", "Gimbal", "Drone", "Lighting Hire", "Generator", "Camera Monitors"]),
    ("Art Department", "art", ["Set Construction", "Props Purchase", "Set Decoration", "Paint & Materials"]),
    ("Wardrobe & Makeup", "wardrobe", ["Costume Rental", "Makeup Kit", "Hair Stylist Kit", "Tailoring"]),
    ("Transport", "transport", ["Van Rental", "Cab Hire", "Fuel", "Toll & Parking"]),
    ("Post Production", "post", ["Editing", "VFX", "Sound Design", "Music Composition", "Dubbing", "Colour Grading"]),
]

# Each line: (name, rate, qty, days); rate/qty/days are what the sheet shows, amount = rate*qty*days
lines = {}
for title, dept, vocab in SECTIONS:
    picked = rng.sample(vocab, k=rng.randint(3, len(vocab)))
    lines[title] = [(n, rng.choice([500, 750, 1200, 2500, 3500, 5000, 7500, 12000, 15000]), rng.randint(1, 8), rng.randint(1, 5)) for n in picked]

expected_by_dept = {d: 0 for d in ["transport", "crew", "camera", "art", "wardrobe", "post", "production"]}
for title, dept, _ in SECTIONS:
    expected_by_dept[dept] += sum(r * q * d for _, r, q, d in lines[title])
grand = sum(expected_by_dept.values())
crew_cost = expected_by_dept["crew"]
cast_cost = sum(r * q * d for _, r, q, d in lines["Cast"])

# --- xlsx: a throwaway first tab, an older draft, and the real "Final Budget" tab (more lines wins) ---
wb = openpyxl.Workbook()
cover = wb.active; cover.title = "Cover"; cover["A1"] = "Budget pack - do not import this tab"
draft = wb.create_sheet("Draft v1")
draft.append(["Description", "Unit Price", "Qty", "No. of Days", "Amount"])
draft.append(["Lead Hero", 5000, 1, 2, 10000])
ws = wb.create_sheet("Final Budget")
ws.merge_cells("A1:F1"); ws["A1"] = "Midnight Express - Short Film"; ws["A1"].font = Font(bold=True, size=16)
ws.append([]); ws.row_dimensions[2].height = 24
ws.append(["Description", "Type", "Unit Price", "Qty", "No. of Days", "Amount (INR)"])
for c in ws[3]:
    c.font = Font(bold=True); c.fill = PatternFill("solid", fgColor="DDDDDD")
row = 4
for title, _, _ in SECTIONS:
    ws.cell(row=row, column=1, value=title); ws.cell(row=row, column=1).font = Font(bold=True); row += 1
    first = row
    for name, rate, qty, days in lines[title]:
        ws.cell(row=row, column=1, value=name); ws.cell(row=row, column=2, value="Daily" if days > 1 else "Lump Sum")
        ws.cell(row=row, column=3, value=rate); ws.cell(row=row, column=4, value=qty); ws.cell(row=row, column=5, value=days)
        # amounts as live formulas WITHOUT cached values (what scripts/openpyxl produce): importer must fall back to rate*qty*days
        ws.cell(row=row, column=6, value=f"=C{row}*D{row}*E{row}")
        for col in (3, 6): ws.cell(row=row, column=col).number_format = '[$₹-4009] #,##,##0'
        row += 1
    ws.cell(row=row, column=1, value=f"Total {title}"); ws.cell(row=row, column=6, value=f"=SUM(F{first}:F{row - 1})")
    row += 2
ws.cell(row=row, column=1, value="Grand Total"); ws.cell(row=row, column=6, value=f"=SUM(F4:F{row - 1})")
wb.save(here / "random-budget.xlsx")

# --- csv: same budget with literal numbers, Indian grouping as text, and subtotal rows ---
def inr(n):
    s = str(n)
    if len(s) <= 3: return f"₹{s}"
    head, tail = s[:-3], s[-3:]
    parts = []
    while len(head) > 2: parts.insert(0, head[-2:]); head = head[:-2]
    if head: parts.insert(0, head)
    return "₹" + ",".join(parts + [tail])

with open(here / "random-budget.csv", "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(["Midnight Express - Short Film"])
    w.writerow(["Particulars", "Rate", "Nos", "Days", "Total"])
    for title, _, _ in SECTIONS:
        w.writerow([title])
        for name, rate, qty, days in lines[title]:
            w.writerow([name, inr(rate), qty, days, inr(rate * qty * days)])
        w.writerow([f"Sub Total - {title}", "", "", "", inr(sum(r * q * d for _, r, q, d in lines[title]))])
    w.writerow(["Grand Total", "", "", "", inr(grand)])

(here / "random-budget.expected.json").write_text(json.dumps({
    "seed": seed, "projectName": "Midnight Express - Short Film", "lineCount": sum(len(v) for v in lines.values()),
    "grandTotal": grand, "crewCost": crew_cost, "castCost": cast_cost, "allocations": expected_by_dept,
    "crewCount": sum(q for _, _, q, _ in lines["Crew"]),
}, indent=2, ensure_ascii=False))
print(json.dumps({"grand": grand, "byDept": expected_by_dept, "lines": sum(len(v) for v in lines.values())}))
