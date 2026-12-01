"""Layout and file writer (KiCad 7 s-expression format, version 20230121,
which KiCad 8/9/10 open and upgrade on save)."""
import json
import math
import textwrap

from .symlib import G, P, q, f, text_w, power_sym, LIB
from .schematic import U, snap, NC

FMT = "20230121"
PAPERS = [("A4", 297, 210), ("A3", 420, 297), ("A2", 594, 420), ("A1", 841, 594), ("A0", 1189, 841)]
FONT = "(effects (font (size 1.27 1.27)))"


def _out_vec(side):
    return {"L": (-1, 0), "R": (1, 0), "T": (0, -1), "B": (0, 1)}[side]


class Placed:
    """Connection decorations for one pin end."""

    def __init__(self, kind, net, x, y, side):
        self.kind, self.net, self.x, self.y, self.side = kind, net, x, y, side


def pin_decor_extent(kind, net, side):
    """Distance the decoration reaches outward from the pin end, and half thickness."""
    if kind == "nc":
        return 1.0, 1.0
    if kind == "power":
        return 4.5 + text_w(net), 1.6
    if kind == "global":
        return 3.5 + text_w(net), 1.6
    return 1.0 + text_w(net), 1.6


def classify(project, net, sheet_count):
    if net is NC:
        return "nc"
    if net in project.power_nets:
        return "power"
    return "global" if sheet_count[net] > 1 else "local"


def part_extents(part, kinds):
    """Local extents (left, top, right, bottom) of a placed part, y down, origin at symbol origin."""
    x1, y1, x2, y2 = part.sym.bbox
    left, right = x1, x2
    top, bottom = -y2, -y1
    for p in part.sym.pins:
        kind, net = kinds[p.num]
        ext, half = pin_decor_extent(kind, net, p.side)
        ex, ey = p.x, -p.y
        dx, dy = _out_vec(p.side)
        if dx:
            left = min(left, ex + dx * ext if dx < 0 else ex)
            right = max(right, ex + dx * ext if dx > 0 else ex)
            top = min(top, ey - half)
            bottom = max(bottom, ey + half)
        else:
            top = min(top, ey + dy * ext if dy < 0 else ey)
            bottom = max(bottom, ey + dy * ext if dy > 0 else ey)
            left = min(left, ex - half)
            right = max(right, ex + half)
    # reference above, value below
    top -= 2.6
    bottom += 2.6
    w_ref = text_w(part.value) + 2
    right = max(right, left + w_ref)
    return -left, -top, right, bottom


def _flow(project, sheet, sheet_count, width):
    x0, y0 = 25.4, 30.48
    y = y0
    sheet.texts = []
    for b in sheet.blocks:
        sheet.texts.append((b.title, x0, y, 2.54, True))
        y += 6.35
        if b.note:
            for line in textwrap.wrap(b.note, int(width / 1.15)):
                sheet.texts.append((line, x0, y, 1.524, False))
                y += 2.54
            y += 2.54
        cx = x0
        row_h = 0
        row_top = y
        for part in b.parts:
            kinds = {p.num: (classify(project, part.conns[p.num], sheet_count), part.conns[p.num])
                     for p in part.sym.pins}
            l, t, r, bt = part_extents(part, kinds)
            w = l + r + 5.08
            h = t + bt + 2.54
            if cx + w > x0 + width and cx > x0:
                row_top += row_h + 2.54
                cx = x0
                row_h = 0
            part.x = snap(cx + l, P)
            part.y = snap(row_top + t, P)
            part.kinds = kinds
            cx = part.x + r + 5.08
            row_h = max(row_h, h)
        y = row_top + row_h + 10.16
    return y


def layout_sheet(project, sheet, sheet_count, width=None):
    """Try A2, A1, A0 (landscape) and keep the smallest page the content fits on."""
    for name, pw, ph in PAPERS[2:]:
        w = pw - 60.0
        h = _flow(project, sheet, sheet_count, w)
        if h + 40 <= ph:
            sheet.paper = (name, pw, ph)
            return
    w = PAPERS[-1][1] - 60.0
    h = _flow(project, sheet, sheet_count, w)
    sheet.paper = ("User", PAPERS[-1][1], math.ceil(h + 40))


# ------------------------------------------------------------------ write
def _sym_instance(project, sheet, part, lib_id, x, y, rot, ref, value, uuid_key, fields_vis=True,
                  ref_at=None, val_at=None, extra=None, in_bom=True, on_board=True, val_just=None, ref_just=None):
    path = f"/{project.root_uuid}/{sheet.uuid}"
    u = U("sym", sheet.name, uuid_key)
    rx, ry = ref_at or (x, y - 2.54)
    vx, vy = val_at or (x, y + 2.54)
    hide_ref = "" if fields_vis else " hide"
    vj = f" (justify {val_just})" if val_just else ""
    rj = f" (justify {ref_just})" if ref_just else ""
    o = [f'  (symbol (lib_id {q(lib_id)}) (at {f(x)} {f(y)} {rot}) (unit 1)',
         f'    (in_bom {"yes" if in_bom else "no"}) (on_board {"yes" if on_board else "no"}) (dnp {"yes" if part is not None and part.dnp else "no"})',
         f'    (uuid {u})',
         f'    (property "Reference" {q(ref)} (at {f(rx)} {f(ry)} 0)',
         f'      (effects (font (size 1.27 1.27)){rj}{hide_ref})',
         f'    )',
         f'    (property "Value" {q(value)} (at {f(vx)} {f(vy)} 0)',
         f'      (effects (font (size 1.27 1.27)){vj})',
         f'    )']
    sym = part.sym if part is not None else extra["sym"]
    o.append(f'    (property "Footprint" {q(sym.footprint)} (at {f(x)} {f(y)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )')
    o.append(f'    (property "Datasheet" {q(sym.datasheet)} (at {f(x)} {f(y)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )')
    flds = dict(sym.fields)
    if part is not None:
        flds.update(part.fields)
    for k, v in flds.items():
        o.append(f'    (property {q(k)} {q(v)} (at {f(x)} {f(y)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )')
    for p in sym.pins:
        o.append(f'    (pin {q(p.num)} (uuid {U("pin", sheet.name, uuid_key, p.num)}))')
    o.append(f'    (instances\n      (project {q(project.name)}\n        (path {q(path)}\n'
             f'          (reference {q(ref)}) (unit 1)\n        )\n      )\n    )')
    o.append('  )')
    return "\n".join(o)


def power_rot(side, ground):
    if ground:
        return {"L": 270, "R": 90, "T": 180, "B": 0}[side]
    return {"L": 90, "R": 270, "T": 0, "B": 180}[side]


def write_sheet(project, sheet, path, psyms):
    o = [f'(kicad_sch (version {FMT}) (generator eeschema)', '',
         f'  (uuid {sheet.uuid})', '']
    pname, pw, ph = sheet.paper
    o.append(f'  (paper {q(pname)})' if pname != "User" else f'  (paper "User" {f(pw)} {f(ph)})')
    o.append(f'  (title_block\n    (title {q(sheet.title)})\n    (date "2026-11-29")\n    (rev {q(project.rev)})\n'
             f'    (company {q(project.company)})\n    (comment 1 {q(project.title)})\n'
             f'    (comment 2 "Generated by tools/bmsgen - edit the generator, not this file")\n  )')
    # library symbols used on this sheet
    used = {}
    for part in sheet.parts:
        used[part.sym.name] = part.sym
        for p in part.sym.pins:
            kind, net = part.kinds[p.num]
            if kind == "power":
                ps = psyms[net]
                used[ps.name] = ps
    o.append('  (lib_symbols')
    for name in sorted(used):
        o.append(used[name].emit())
    o.append('  )')
    pwr_i = 0
    items = []
    for part in sheet.parts:
        two = len(part.sym.pins) <= 2 and not part.sym.pin_names
        if two:
            ref_at = (part.x, part.y - part.sym.bbox[3] - 1.27)
            val_at = (part.x, part.y - part.sym.bbox[1] + 2.54)
        else:
            ref_at = (part.x + part.sym.bbox[0], part.y - part.sym.bbox[3] - 1.27)
            val_at = (part.x + part.sym.bbox[0], part.y - part.sym.bbox[1] + 2.54)
        if part.sym.power:   # PWR_FLAG
            ref_at = (part.x, part.y + 5.08)
            val_at = (part.x + 1.27, part.y - 3.81)
        items.append(_sym_instance(project, sheet, part, f"{LIB}:{part.sym.name}", part.x, part.y, 0,
                                   part.ref, part.value, part.ref, fields_vis=not part.sym.power,
                                   ref_at=ref_at, val_at=val_at, in_bom=not part.sym.power,
                                   on_board=not part.sym.power,
                                   val_just=None if (part.sym.power or two) else "left",
                                   ref_just=None if (part.sym.power or two) else "left"))
        for p in part.sym.pins:
            kind, net = part.kinds[p.num]
            x, y = part.pin_end(p)
            key = f"{part.ref}.{p.num}"
            if kind == "nc":
                items.append(f'  (no_connect (at {f(x)} {f(y)}) (uuid {U("nc", sheet.name, key)}))')
            elif kind == "power":
                ps = psyms[net]
                pwr_i += 1
                rot = power_rot(p.side, ps.ground)
                dx, dy = _out_vec(p.side)
                dist = 4.0
                vx, vy = x + dx * dist, y + dy * dist
                just = None
                if p.side == "L":
                    just = "right"
                elif p.side == "R":
                    just = "left"
                if p.side in "TB":
                    vy = y + dy * 4.6
                ref = f"#PWR{sheet.ref_base + 0:d}{pwr_i:03d}"
                items.append(_sym_instance(project, sheet, None, f"{LIB}:{ps.name}", x, y, rot, ref, net,
                                           "pwr/" + key, fields_vis=False, ref_at=(x, y),
                                           val_at=(vx, vy), extra={"sym": ps}, in_bom=False,
                                           on_board=False, val_just=just))
            else:
                rot = {"L": 180, "R": 0, "T": 90, "B": 270}[p.side]
                just = "left" if rot in (0, 90) else "right"
                u = U("lbl", sheet.name, key)
                if kind == "global":
                    items.append(f'  (global_label {q(net)} (shape passive) (at {f(x)} {f(y)} {rot}) (fields_autoplaced)\n'
                                 f'    (effects (font (size 1.27 1.27)) (justify {just}))\n    (uuid {u})\n'
                                 f'    (property "Intersheetrefs" "${{INTERSHEET_REFS}}" (at {f(x)} {f(y)} 0)\n'
                                 f'      (effects (font (size 1.27 1.27)) hide)\n    )\n  )')
                else:
                    items.append(f'  (label {q(net)} (at {f(x)} {f(y)} {rot}) (fields_autoplaced)\n'
                                 f'    (effects (font (size 1.27 1.27)) (justify {just} bottom))\n    (uuid {u})\n  )')
    for i, (t, x, y, size, bold) in enumerate(sheet.texts):
        b = " bold" if bold else ""
        items.append(f'  (text {q(t)} (at {f(x)} {f(y)} 0)\n    (effects (font (size {f(size)} {f(size)}){b}) (justify left bottom))\n'
                     f'    (uuid {U("txt", sheet.name, i)})\n  )')
    o.extend(items)
    o.append(')')
    open(path, "w").write("\n".join(o) + "\n")


def write_root(project, path, notes):
    o = [f'(kicad_sch (version {FMT}) (generator eeschema)', '', f'  (uuid {project.root_uuid})', '',
         '  (paper "A3")',
         f'  (title_block\n    (title {q(project.title)})\n    (date "2026-11-29")\n    (rev {q(project.rev)})\n'
         f'    (company {q(project.company)})\n    (comment 1 "Hierarchical root - one sheet per function")\n'
         f'    (comment 2 "Generated by tools/bmsgen - edit the generator, not this file")\n  )',
         '  (lib_symbols\n  )']
    x, y = 25.4, 40.64
    for i, s in enumerate(project.sheets):
        col, row = i % 4, i // 4
        sx, sy = 25.4 + col * 96.52, 40.64 + row * 50.8
        o.append(f'  (sheet (at {f(sx)} {f(sy)}) (size 83.82 30.48) (fields_autoplaced)\n'
                 f'    (stroke (width 0.1524) (type solid))\n    (fill (color 0 0 0 0.0000))\n'
                 f'    (uuid {s.uuid})\n'
                 f'    (property "Sheetname" {q(s.name)} (at {f(sx)} {f(sy - 0.7)} 0)\n'
                 f'      (effects (font (size 1.524 1.524)) (justify left bottom))\n    )\n'
                 f'    (property "Sheetfile" {q(s.filename)} (at {f(sx)} {f(sy + 31.1)} 0)\n'
                 f'      (effects (font (size 1.27 1.27)) (justify left top))\n    )\n'
                 f'    (instances\n      (project {q(project.name)}\n        (path {q("/" + project.root_uuid)} (page {q(str(i + 2))}))\n      )\n    )\n  )')
        o.append(f'  (text {q(s.title)} (at {f(sx + 2.54)} {f(sy + 15.24)} 0)\n'
                 f'    (effects (font (size 1.524 1.524)) (justify left bottom))\n    (uuid {U("roottxt", i)})\n  )')
    ty = 40.64 + ((len(project.sheets) + 3) // 4) * 50.8 + 5
    for i, line in enumerate(notes):
        o.append(f'  (text {q(line)} (at 25.4 {f(ty + i * 3.0)} 0)\n'
                 f'    (effects (font (size 1.524 1.524)) (justify left bottom))\n    (uuid {U("rootnote", i)})\n  )')
    o.append('  (sheet_instances\n    (path "/" (page "1"))\n  )')
    o.append(')')
    open(path, "w").write("\n".join(o) + "\n")


def write_library(syms, path):
    o = ['(kicad_symbol_lib (version 20220914) (generator kicad_symbol_editor)']
    for s in sorted(syms, key=lambda s: s.name):
        o.append(s.emit(prefix="", indent="  "))
    o.append(')')
    open(path, "w").write("\n".join(o) + "\n")


ERC_SEVERITIES = {
    "bus_definition_conflict": "error", "bus_entry_needed": "error", "bus_to_bus_conflict": "error",
    "bus_to_net_conflict": "error", "different_unit_footprint": "error", "different_unit_net": "error",
    "duplicate_reference": "error", "duplicate_sheet_names": "error", "endpoint_off_grid": "warning",
    "extra_units": "error", "field_name_whitespace": "warning", "footprint_filter": "ignore",
    "footprint_link_issues": "warning", "four_way_junction": "ignore", "ground_pin_not_ground": "warning",
    "hier_label_mismatch": "error", "isolated_pin_label": "warning", "label_dangling": "error",
    "label_multiple_wires": "warning", "lib_symbol_issues": "warning", "lib_symbol_mismatch": "warning",
    "missing_bidi_pin": "warning", "missing_input_pin": "warning", "missing_power_pin": "error",
    "missing_unit": "warning", "multiple_net_names": "warning", "net_not_bus_member": "warning",
    "no_connect_connected": "warning", "no_connect_dangling": "warning", "pin_not_connected": "error",
    "pin_not_driven": "error", "pin_to_pin": "warning", "power_pin_not_driven": "error",
    "same_local_global_label": "warning", "similar_label_and_power": "warning", "similar_labels": "warning",
    "similar_power": "warning", "simulation_model_issue": "ignore", "single_global_label": "warning",
    "stacked_pin_name": "warning", "unannotated": "error", "unconnected_wire_endpoint": "warning",
    "undefined_netclass": "error", "unit_value_mismatch": "error", "unresolved_variable": "error",
    "wire_dangling": "error"}

# KiCad default pin-to-pin matrix (0 ok, 1 warning, 2 error)
PIN_MAP = [[0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2], [0, 2, 0, 1, 0, 0, 1, 0, 2, 2, 2, 2],
           [0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 2], [0, 1, 0, 0, 0, 0, 1, 1, 2, 1, 1, 2],
           [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
           [1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 2], [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 2],
           [0, 2, 1, 2, 0, 0, 1, 0, 2, 2, 2, 2], [0, 2, 0, 1, 0, 0, 1, 0, 2, 0, 0, 2],
           [0, 2, 1, 1, 0, 0, 1, 0, 2, 0, 0, 2], [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]]


NETCLASS_PATTERNS = [
    ("Power", "VPACK"), ("Power", "PACK_*"), ("Power", "+5V"), ("Power", "+3V3"), ("Power", "+12V_VEH"),
    ("Power", "+5V_VEH"), ("Power", "AUX_*"), ("Power", "COIL*"), ("Power", "USB_VBUS*"), ("Power", "P5_SW"),
    ("Power", "P3_SW"), ("Power", "*_VISO"), ("Power", "GND*"),
    ("Balancer", "BAL_*"), ("Balancer", "B?_PD*"), ("Balancer", "B?_SD*"), ("Balancer", "B?_I?P"),
    ("Balancer", "B?_I?S"),
    ("HV_Sense", "SENSE_TAP*"), ("HV_Sense", "BQ_VC*"), ("HV_Sense", "LINK_*"), ("HV_Sense", "BQ_BAT*"),
    ("HV_Sense", "BQ_QC"), ("HV_Sense", "BQ_PACK"),
]


def _nc(name, clr, tw, vd, vdr):
    return {"name": name, "clearance": clr, "track_width": tw, "via_diameter": vd, "via_drill": vdr,
            "diff_pair_width": 0.2, "diff_pair_gap": 0.25, "diff_pair_via_gap": 0.25, "microvia_diameter": 0.3,
            "microvia_drill": 0.1, "wire_width": 6, "bus_width": 12, "line_style": 0,
            "pcb_color": "rgba(0, 0, 0, 0.000)", "schematic_color": "rgba(0, 0, 0, 0.000)"}


def write_project(project, path):
    sheets = [[project.root_uuid, ""]] + [[s.uuid, s.name] for s in project.sheets]
    d = {
        "board": {"design_settings": {
            "defaults": {"board_outline_line_width": 0.1, "copper_line_width": 0.2, "copper_text_size_h": 1.5,
                         "copper_text_size_v": 1.5, "copper_text_thickness": 0.3, "other_line_width": 0.1,
                         "silk_line_width": 0.12, "silk_text_size_h": 0.8, "silk_text_size_v": 0.8,
                         "silk_text_thickness": 0.12},
            "rules": {"min_clearance": 0.15, "min_connection": 0.0, "min_copper_edge_clearance": 0.3,
                      "min_hole_clearance": 0.18, "min_hole_to_hole": 0.25, "min_microvia_diameter": 0.2,
                      "min_microvia_drill": 0.1, "min_resolved_spokes": 2, "min_silk_clearance": 0.0,
                      "min_text_height": 0.8, "min_text_thickness": 0.08, "min_through_hole_diameter": 0.2,
                      "min_track_width": 0.15, "min_via_annular_width": 0.1, "min_via_diameter": 0.5,
                      "solder_mask_to_copper_clearance": 0.0, "use_height_for_length_calcs": True},
            "track_widths": [0.0, 0.2, 0.3, 0.5, 0.8, 1.0, 1.5, 2.0],
            "via_dimensions": [{"diameter": 0.0, "drill": 0.0}, {"diameter": 0.6, "drill": 0.3},
                               {"diameter": 0.8, "drill": 0.4}]}},
        "boards": [],
        "cvpcb": {"equivalence_files": []},
        "erc": {"erc_exclusions": [], "meta": {"version": 0}, "pin_map": PIN_MAP,
                "rule_severities": ERC_SEVERITIES},
        "libraries": {"pinned_footprint_libs": [], "pinned_symbol_libs": []},
        "meta": {"filename": f"{project.name}.kicad_pro", "version": 1},
        "net_settings": {"classes": [_nc("Default", 0.15, 0.2, 0.6, 0.3),
                                     _nc("Power", 0.2, 0.6, 0.8, 0.4),
                                     _nc("Balancer", 0.2, 1.0, 0.8, 0.4),
                                     _nc("HV_Sense", 0.2, 0.25, 0.6, 0.3)],
                         "meta": {"version": 3}, "net_colors": None, "netclass_assignments": None,
                         "netclass_patterns": [{"netclass": c, "pattern": p} for c, p in NETCLASS_PATTERNS]},
        "pcbnew": {"last_paths": {}, "page_layout_descr_file": ""},
        "schematic": {"annotate_start_num": 0, "drawing": {"default_line_thickness": 6.0,
                      "default_text_size": 50.0, "intersheets_ref_show": False},
                      "connection_grid_size": 50.0, "legacy_lib_dir": "", "legacy_lib_list": [],
                      "meta": {"version": 1}, "page_layout_descr_file": "", "subpart_first_id": 65,
                      "subpart_id_separator": 0},
        "sheets": sheets,
        "text_variables": {},
    }
    json.dump(d, open(path, "w"), indent=2)
