#!/usr/bin/env python3
"""Regenerate the BMS16S-A1 KiCad project.

usage: python build.py <output_dir> [--check-kicad]

Writes bms16s.kicad_pro, the root sheet, one .kicad_sch per function, the
project symbol library (lib/BMS.kicad_sym), sym-lib-table, fp-lib-table and
the Custom.pretty footprint library, then runs the built-in ERC/footprint
checks. With --check-kicad it also exports a netlist with kicad-cli and
checks that KiCad's connectivity equals the generator's model.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from bmsgen import parts as Pt, design, erc  # noqa: E402
from bmsgen.schematic import Project  # noqa: E402
from bmsgen.symlib import power_sym, pwr_flag  # noqa: E402
from bmsgen.writer import layout_sheet, write_sheet, write_root, write_library, write_project  # noqa: E402

ROOT_NOTES = [
    "BMS16S-A1 - 16S LiFePO4 (40-58.4 V) master BMS, external contactors, current class set by the shunt/contactors (100-1000 A).",
    "Monitoring/protection: TI BQ76952 (cell V, current, 4 cell NTC, HW protections, internal passive balancing ~70 mA).",
    "Active balancing: 3x ADI LTC3300-1 bidirectional flyback, 2 A peak per cell, daisy-chained SPI - no isolators needed.",
    "Controller: STM32G474VET3, FRAM + 128 Mbit flash event log, external watchdog, firmware-independent contactor permit.",
    "Isolated interfaces: CAN FD x2 (ISOW1044), RS-485 (ADM2587E), USB (ADuM4160), vehicle I/O (ISO7763F x2).",
    "Power: BMS core powered from the pack (LM5164 x2); 12 V aux only feeds the isolated contactor-driver side.",
    "Wireless: optional plug-in module on J604 (UART). Not populated on the main board.",
]


def main():
    out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "out")
    check_kicad = "--check-kicad" in sys.argv
    os.makedirs(os.path.join(out, "lib"), exist_ok=True)
    prj = Project("bms16s", "BMS16S-A1 16S LiFePO4 BMS, passive + active balancing", "A1",
                  "<your company>", design.POWER, design.GROUNDS)
    for s in design.build_sheets():
        prj.add_sheet(s)
    prj.add_power_flags(None)
    prj.annotate()

    nets = prj.nets()
    sheet_count = {n: len({s.name for s, _, _ in m}) for n, m in nets.items()}
    psyms = {n: power_sym(n, ground=(n in design.GROUNDS)) for n in prj.power_nets}
    for s in prj.sheets:
        layout_sheet(prj, s, sheet_count)
        write_sheet(prj, s, os.path.join(out, s.filename), psyms)
    write_root(prj, os.path.join(out, "bms16s.kicad_sch"), ROOT_NOTES)
    lib_syms = Pt.all_symbols() + list(psyms.values()) + [pwr_flag()]
    write_library(lib_syms, os.path.join(out, "lib", "BMS.kicad_sym"))
    write_project(prj, os.path.join(out, "bms16s.kicad_pro"))
    open(os.path.join(out, "sym-lib-table"), "w").write(
        '(sym_lib_table\n  (version 7)\n  (lib (name "BMS")(type "KiCad")(uri "${KIPRJMOD}/lib/BMS.kicad_sym")'
        '(options "")(descr "BMS16S-A1 project symbols (generated)"))\n)\n')
    open(os.path.join(out, "fp-lib-table"), "w").write(
        '(fp_lib_table\n  (version 7)\n  (lib (name "Custom")(type "KiCad")(uri "${KIPRJMOD}/lib/Custom.pretty")'
        '(options "")(descr "Project footprints"))\n)\n')
    cdir = os.path.join(out, "lib", "Custom.pretty")
    os.makedirs(cdir, exist_ok=True)
    for fn in os.listdir(os.path.join(HERE, "footprints")):
        shutil.copy(os.path.join(HERE, "footprints", fn), cdir)

    import csv
    rows = {}
    for s in prj.sheets:
        for p in s.parts:
            if p.sym.power or not p.sym.pins and False:
                continue
            k = (p.value, p.sym.footprint, "DNP" if p.dnp else "")
            rows.setdefault(k, []).append(p.ref)
    with open(os.path.join(out, "bms16s_bom.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["Qty", "Value / MPN", "Footprint", "Fit", "References"])
        for (v, fp, dnp), refs in sorted(rows.items(), key=lambda x: x[1][0]):
            w.writerow([len(refs), v, fp, dnp or "Fit", " ".join(sorted(refs))])

    errs, warns = erc.run(prj, ["/usr/share/kicad/footprints", os.path.join(out, "lib")])
    parts = sum(1 for s in prj.sheets for p in s.parts if not p.sym.power)
    print(f"sheets: {len(prj.sheets) + 1}  parts: {parts}  nets: {len(nets)}")
    for s in prj.sheets:
        print(f"  {s.filename:28s} paper {s.paper[0]:4s} parts {len([p for p in s.parts if not p.sym.power])}")
    print(f"checker: {len(errs)} errors, {len(warns)} warnings")
    for e in errs:
        print("  ERROR", e)
    for w in warns:
        print("  WARN ", w)

    if check_kicad:
        net = os.path.join(out, "_check.net")
        r = subprocess.run(["kicad-cli", "sch", "export", "netlist", "-o", net,
                            os.path.join(out, "bms16s.kicad_sch")], capture_output=True, text=True)
        print("kicad-cli:", r.returncode, r.stdout.strip()[-300:], r.stderr.strip()[-500:])
        probs, ng, nw = erc.compare_netlist(prj, net)
        print(f"kicad netlist nets: {ng}, model nets: {nw}, mismatches: {len(probs)}")
        for p in probs[:40]:
            print("  NET", p)
        os.remove(net)
        if probs:
            errs.append("netlist mismatch")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
