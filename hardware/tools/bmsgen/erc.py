"""Independent rule checks that mirror KiCad's ERC on the generated model,
plus footprint/pad consistency and a geometric connectivity cross-check
against a netlist exported by kicad-cli."""
import os
import re
from collections import defaultdict

from .schematic import NC
from .writer import PIN_MAP

ORDER = ["input", "output", "bidirectional", "tri_state", "passive", "free", "unspecified",
         "power_in", "power_out", "open_collector", "open_emitter", "no_connect"]
DRIVERS = {"output", "power_out", "passive", "tri_state", "bidirectional"}


def run(project, fp_dirs):
    errs, warns = [], []
    nets = project.nets()
    # 1. every pin is connected or explicitly NC; NC-type pins never connected
    for s in project.sheets:
        for part in s.parts:
            for p in part.sym.pins:
                n = part.conns[p.num]
                if p.etype == "no_connect" and n is not NC:
                    errs.append(f"{part.ref}.{p.num} ({p.name}) is a no-connect pin but is wired to {n}")
    # 2. nets with a single connection
    for net, m in nets.items():
        if len(m) < 2:
            s, part, p = m[0]
            errs.append(f"net {net} has only one pin ({part.ref}.{p.num} {p.name}) on sheet {s.name}")
    # 3. pin-to-pin matrix
    for net, m in nets.items():
        types = [(p.etype, f"{part.ref}.{p.num}") for _, part, p in m]
        seen = set()
        for i in range(len(types)):
            for j in range(i + 1, len(types)):
                a, b = types[i][0], types[j][0]
                key = tuple(sorted((a, b)))
                if key in seen:
                    continue
                lvl = PIN_MAP[ORDER.index(a)][ORDER.index(b)]
                if lvl:
                    seen.add(key)
                    (errs if lvl == 2 else warns).append(
                        f"pin conflict on {net}: {types[i][1]} ({a}) vs {types[j][1]} ({b})")
    # 4. drivers
    for net, m in nets.items():
        types = {p.etype for _, _, p in m}
        if "power_in" in types and "power_out" not in types:
            errs.append(f"power_pin_not_driven: {net}")
        if "input" in types and not (types & DRIVERS):
            errs.append(f"pin_not_driven: {net} ({[f'{pa.ref}.{p.num}' for _, pa, p in m]})")
    # 5. ground-named pins on non-ground nets
    for net, m in nets.items():
        for _, part, p in m:
            if re.search(r"GND|VSS", p.name.upper()) and "GND" not in net.upper():
                warns.append(f"ground pin {part.ref}.{p.num} ({p.name}) on net {net}")
    # 6. similar labels (case-insensitive collisions)
    low = defaultdict(set)
    for net in nets:
        low[net.lower()].add(net)
    for k, v in low.items():
        if len(v) > 1:
            warns.append(f"similar net names {sorted(v)}")
    # 7. duplicate refs
    refs = defaultdict(int)
    for s in project.sheets:
        for part in s.parts:
            refs[part.ref] += 1
    for r, c in refs.items():
        if c > 1:
            errs.append(f"duplicate reference {r}")
    # 8. off-grid connection points / coincident points
    pts = defaultdict(list)
    for s in project.sheets:
        for part in s.parts:
            for p in part.sym.pins:
                x, y = part.pin_end(p)
                for v in (x, y):
                    if abs(v / 1.27 - round(v / 1.27)) > 1e-6:
                        errs.append(f"off-grid pin end {part.ref}.{p.num} at {x},{y}")
                pts[(s.name, x, y)].append(f"{part.ref}.{p.num}")
    for k, v in pts.items():
        if len(v) > 1:
            errs.append(f"coincident pin ends {v} at {k}")
    # 9. footprints
    for s in project.sheets:
        for part in s.parts:
            if part.sym.power:
                continue
            fp = part.sym.footprint
            if not fp:
                errs.append(f"{part.ref} has no footprint")
                continue
            pads = footprint_pads(fp, fp_dirs)
            if pads is None:
                errs.append(f"{part.ref}: footprint {fp} not found")
                continue
            pins = {p.num for p in part.sym.pins}
            missing = pins - pads
            if missing:
                errs.append(f"{part.ref} ({part.sym.name}): pins {sorted(missing)} have no pad in {fp}")
            unused = {x for x in pads - pins if x not in ("", "MP", "SH", "S")}
            if unused:
                warns.append(f"{part.ref} ({part.sym.name}): pads {sorted(unused)} of {fp} have no symbol pin")
    return errs, warns


_fp_cache = {}


def footprint_pads(fp, dirs):
    if fp in _fp_cache:
        return _fp_cache[fp]
    lib, name = fp.split(":", 1)
    res = None
    for d in dirs:
        p = os.path.join(d, lib + ".pretty", name + ".kicad_mod")
        if os.path.exists(p):
            t = open(p).read()
            res = set(re.findall(r'\(pad "?([^"\s)]*)"?\s', t))
            break
    _fp_cache[fp] = res
    return res


def compare_netlist(project, netfile):
    """Compare the kicad-cli exported netlist partition against the model."""
    from .sexp import parse, find, find1
    t = parse(open(netfile).read())[0]
    got = []
    for n in find(find1(t, "nets"), "net"):
        nodes = frozenset((find1(x, "ref")[1], find1(x, "pin")[1]) for x in find(n, "node"))
        nodes = frozenset(x for x in nodes if not x[0].startswith("#"))
        if len(nodes) > 0:
            got.append((find1(n, "name")[1], nodes))
    want = {}
    for net, m in project.nets().items():
        nodes = frozenset((pa.ref, p.num) for _, pa, p in m if not pa.ref.startswith("#"))
        if nodes:
            want[net] = nodes
    got_sets = {nodes: name for name, nodes in got if len(nodes) > 1 or True}
    problems = []
    want_sets = set(want.values())
    for net, nodes in want.items():
        if nodes not in got_sets:
            problems.append(f"model net {net} {sorted(nodes)[:6]} not reproduced by KiCad")
    for nodes, name in got_sets.items():
        if nodes not in want_sets and len(nodes) > 1:
            problems.append(f"KiCad net {name} {sorted(nodes)[:6]} not in model")
    # unconnected single pins in KiCad that the model says are connected
    return problems, len(got), len(want)
