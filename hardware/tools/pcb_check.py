"""Post-placement checks: courtyard overlaps, parts outside board, domain/barrier violations."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pcbnew
from bmsgen import design
from bmsgen.schematic import Project
from bmsgen.pcb import domains, W, H, BARRIER_X, BARRIER_Y
pcbf = sys.argv[1]
b = pcbnew.LoadBoard(pcbf)
prj = Project("bms16s", "", "A1", "", design.POWER, design.GROUNDS)
for s in design.build_sheets(): prj.add_sheet(s)
prj.add_power_flags(None); prj.annotate()
dom = domains(prj, set(design.GROUNDS), set(design.POWER) | {"VPACK"})
boxes = []
bad = []
def area_of(x, y):
    if x > BARRIER_X and y > 66: return "GND_VEH"
    if y > BARRIER_Y and 130 < x < BARRIER_X:
        if x < 151.5: return "GND_CAN1"
        if x < 174: return "GND_CAN2"
        if x < 196.5: return "GND_485"
        return "GND_USB"
    return "GND"
for fp in b.GetFootprints():
    bb = fp.GetBoundingBox(False, False)
    r = (bb.GetLeft()/1e6, bb.GetTop()/1e6, bb.GetRight()/1e6, bb.GetBottom()/1e6)
    ref = fp.GetReference()
    if r[0] < 0 or r[1] < 0 or r[2] > W or r[3] > H + 1.5:
        bad.append(f"{ref} outside board {r}")
    d = dom.get(ref, "GND")
    if d not in ("ISO", "RJ45") and not ref.startswith("H"):
        c = fp.GetPosition()
        a = area_of(c.x/1e6, c.y/1e6)
        if a != d:
            bad.append(f"{ref} ({d}) placed in {a} area at {c.x/1e6:.1f},{c.y/1e6:.1f}")
    # courtyard
    cy = fp.GetCourtyard(pcbnew.F_CrtYd)
    boxes.append((ref, r))
ov = 0
for i in range(len(boxes)):
    for j in range(i+1, len(boxes)):
        a, b2 = boxes[i][1], boxes[j][1]
        if a[0] < b2[2] and b2[0] < a[2] and a[1] < b2[3] and b2[1] < a[3]:
            ov += 1
            if ov <= 15: bad.append(f"overlap {boxes[i][0]} / {boxes[j][0]}")
print(f"footprints {len(boxes)}, bbox overlaps {ov}, issues {len(bad)}")
for x in bad[:40]: print(" ", x)
