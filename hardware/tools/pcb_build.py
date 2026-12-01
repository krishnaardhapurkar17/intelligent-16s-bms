#!/usr/bin/env python3
"""Create kicad/bms16s.kicad_pcb (run with the python that has KiCad's pcbnew).
usage: python pcb_build.py <kicad_project_dir>"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pcbnew
from bmsgen import design
from bmsgen.schematic import Project
from bmsgen.pcb import build_board

out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "kicad")
prj = Project("bms16s", "", "A1", "", design.POWER, design.GROUNDS)
for s in design.build_sheets():
    prj.add_sheet(s)
prj.add_power_flags(None)
prj.annotate()
fpdirs = [os.environ.get("KICAD_FOOTPRINTS", "/usr/share/kicad/footprints"), os.path.join(out, "lib")]
board, rep = build_board(prj, os.path.join(out, "bms16s.kicad_pcb"), fpdirs, set(design.GROUNDS),
                         set(design.POWER) | {"VPACK"})
for reg, rect, ov, used in rep:
    print(f"{reg:9s} rect {rect} rows-end-y {used} {'OVERFLOW x%d' % ov if ov else ''}")
