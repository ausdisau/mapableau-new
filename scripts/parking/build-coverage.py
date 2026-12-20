"""Build the centre selector from the ABS ASGS Edition 3 SUA allocation workbook."""
import argparse
import json
from pathlib import Path
import re

from openpyxl import load_workbook

CAPITALS = {"1031", "2011", "3002", "4001", "5009", "6003", "7002", "8001"}
STATES = dict(zip("12345678", ("NSW", "VIC", "QLD", "SA", "WA", "TAS", "NT", "ACT")))
DEFAULT = Path(__file__).resolve().parents[2] / "app/access/parking/centres.json"


def build(path):
    sheet = load_workbook(path, read_only=True, data_only=True).active
    rows = iter(sheet.values)
    columns = next(rows)
    code_column = columns.index("SUA_CODE_2021")
    name_column = columns.index("SUA_NAME_2021")
    areas = {}
    for row in rows:
        code, name = str(row[code_column]), row[name_column]
        if not name or name.startswith("Not in any Significant") or name == "Outside Australia":
            continue
        areas[code] = name
    if not CAPITALS <= areas.keys():
        raise ValueError("The allocation file did not contain all eight capital centre records")
    centres = []
    for code, name in areas.items():
        centre = "canberra" if code == "8001" else re.sub("[^a-z0-9]+", "-", name.lower()).strip("-")
        centres.append({
            "id": centre, "name": name.replace(" - ", " – "), "asgsSUA2021": code,
            "jurisdiction": STATES[code[0]], "capital": code in CAPITALS,
        })
    if len({x["id"] for x in centres}) != len(centres):
        raise ValueError("Derived centre IDs are not unique")
    return sorted(centres, key=lambda x: (not x["capital"], x["name"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sua_workbook", type=Path)
    parser.add_argument("--output", type=Path, default=DEFAULT)
    args = parser.parse_args()
    args.output.write_text(json.dumps(build(args.sua_workbook), ensure_ascii=False, indent=2) + "\n")
