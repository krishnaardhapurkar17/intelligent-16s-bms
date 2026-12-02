"""Board generator (runs under the system python that ships KiCad's pcbnew).

Creates a 6-layer board: outline, mounting holes, schematic-linked footprints,
nets, connectivity-aware placement by region and isolation domain, separated
ground planes, and copper keep-out strips on every isolation barrier. Routing
is done afterwards with Freerouting.
"""
import os
import pcbnew

from .schematic import U, NC

MM = pcbnew.FromMM
W, H = 270.0, 200.0
GAP = 1.0     # spacing between courtyards (mm)

# region rectangles (x0, y0, x1, y1) in mm
REG = {
    "BAL": (2, 2, 128, 178), "BAND": (12, 180, 128, 198),
    "AFE": (132, 2, 198, 66), "PWR": (202, 2, 268, 64),
    "MCU": (132, 70, 219, 132),
    "VEH": (225, 72, 268, 198),
    "GND_CAN1": (132, 139, 149.5, 198), "GND_CAN2": (153.5, 139, 172, 177),
    "GND_485": (176, 139, 194.5, 177), "GND_USB": (198.5, 139, 219, 198),
}
BARRIER_Y = 136.0       # pack (above) / comm domains (below)
BARRIER_X = 222.0       # pack (left) / vehicle (right)
DOMAIN_REGION = {"GND_VEH": "VEH", "GND_CAN1": "GND_CAN1", "GND_CAN2": "GND_CAN2",
                 "GND_485": "GND_485", "GND_USB": "GND_USB"}
ISOLATORS = {"ISOW1044", "ADM2587E", "ADuM4160", "ISO7763FDW"}
EDGE = {  # ref-independent: matched by connector symbol title
    "top": ["CELL SENSE", "NTC", "SHUNT", "BALANCE", "PACK PWR", "ANALOG"],
    "right": ["VEHICLE PWR", "VEHICLE SIG"],
    "bottom": ["CAN1", "HMI", "DRY CONTACT", "RF", "UART"],
}


class UF:
    def __init__(self):
        self.p = {}

    def f(self, a):
        self.p.setdefault(a, a)
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a

    def u(self, a, b):
        self.p[self.f(a)] = self.f(b)


def domains(prj, grounds, powers):
    """part ref -> ground-domain name, isolators -> 'ISO', RJ45 -> 'RJ45'."""
    uf = UF()
    parts = {p.ref: p for s in prj.sheets for p in s.parts if not p.sym.power}
    special = {r for r, p in parts.items() if p.sym.name in ISOLATORS or p.sym.name.startswith("RJ45")}
    for net, m in prj.nets().items():
        if net in grounds or net in powers:
            continue
        refs = [pa.ref for _, pa, _ in m if pa.ref in parts and pa.ref not in special]
        for a in refs[1:]:
            uf.u(refs[0], a)
    touch = {}
    for net, m in prj.nets().items():
        if net in grounds:
            for _, pa, _ in m:
                if pa.ref in parts and pa.ref not in special:
                    touch.setdefault(uf.f(pa.ref), set()).add(net)
    out = {}
    for r in parts:
        if r in special:
            out[r] = "ISO" if not parts[r].sym.name.startswith("RJ45") else "RJ45"
            continue
        g = touch.get(uf.f(r), {"GND"})
        g = sorted(g - {"GND"}) or ["GND"]
        out[r] = g[0]
    return out


def load_fp(fpname, dirs):
    lib, name = fpname.split(":")
    for d in dirs:
        p = os.path.join(d, lib + ".pretty")
        if os.path.exists(os.path.join(p, name + ".kicad_mod")):
            return pcbnew.FootprintLoad(p, name), lib, name
    raise FileNotFoundError(fpname)


def bbox_mm(fp):
    bb = fp.GetBoundingBox(False, False)
    pos = fp.GetPosition()
    return ((bb.GetLeft() - pos.x) / 1e6, (bb.GetTop() - pos.y) / 1e6,
            (bb.GetRight() - pos.x) / 1e6, (bb.GetBottom() - pos.y) / 1e6)


class Packer:
    """Shelf packer inside a rectangle."""

    def __init__(self, rect, name):
        self.x0, self.y0, self.x1, self.y1 = rect
        self.name = name
        self.cx, self.cy, self.row = self.x0, self.y0, 0.0
        self.overflow = 0

    def take(self, w, h):
        if self.cx + w > self.x1 and self.cx > self.x0:
            self.cy += self.row + GAP
            self.cx, self.row = self.x0, 0.0
        x, y = self.cx, self.cy
        if y + h > self.y1:
            self.overflow += 1
        self.cx += w + GAP
        self.row = max(self.row, h)
        return x, y


import numpy as np


class Grid:
    """Occupancy grid (0.5 mm) with first-fit placement inside a region."""
    RES = 0.5

    def __init__(self, w, h):
        self.occ = np.zeros((int(h / self.RES) + 2, int(w / self.RES) + 2), dtype=np.int32)

    def c(self, v):
        return int(round(v / self.RES))

    def mark(self, x0, y0, x1, y1, pad=0.0):
        a, b = max(self.c(y0 - pad), 0), max(self.c(x0 - pad), 0)
        self.occ[a:self.c(y1 + pad) + 1, b:self.c(x1 + pad) + 1] = 1

    def find(self, w, h, rect):
        x0, y0, x1, y1 = rect
        cw, ch = self.c(w) + 1, self.c(h) + 1
        S = np.zeros((self.occ.shape[0] + 1, self.occ.shape[1] + 1), dtype=np.int64)
        S[1:, 1:] = self.occ.cumsum(0).cumsum(1)
        ys = np.arange(self.c(y0), self.c(y1) - ch + 1)
        xs = np.arange(self.c(x0), self.c(x1) - cw + 1)
        if len(ys) <= 0 or len(xs) <= 0:
            return None
        Y, X = np.meshgrid(ys, xs, indexing="ij")
        tot = S[Y + ch, X + cw] - S[Y, X + cw] - S[Y + ch, X] + S[Y, X]
        free = np.argwhere(tot == 0)
        if len(free) == 0:
            return None
        iy, ix = free[0]
        return xs[ix] * self.RES, ys[iy] * self.RES


def refine_passive_placement(board, movable, excluded_nets):
    """Reduce signal-net span with small, collision-free moves inside each block."""
    footprints = {fp.GetReference(): fp for fp in board.GetFootprints()}
    boxes = {}
    group_boxes = {}
    group_for_ref = {}
    for ref, (region, group, part) in movable.items():
        group_for_ref[ref] = (region, group)
        group_boxes.setdefault((region, group), [])
    for ref, fp in footprints.items():
        bb = fp.GetBoundingBox(False, False)
        box = (bb.GetLeft() / 1e6, bb.GetTop() / 1e6,
               bb.GetRight() / 1e6, bb.GetBottom() / 1e6)
        boxes[ref] = box
        if ref in group_for_ref:
            group_boxes[group_for_ref[ref]].append(box)

    allowed = {}
    for ref, (region, group, part) in movable.items():
        group_box = group_boxes[(region, group)]
        region_box = REG[region]
        allowed[ref] = (
            max(region_box[0], min(box[0] for box in group_box) - 8.0),
            max(region_box[1], min(box[1] for box in group_box) - 8.0),
            min(region_box[2], max(box[2] for box in group_box) + 8.0),
            min(region_box[3], max(box[3] for box in group_box) + 8.0),
        )

    net_pads = {}
    ref_nets = {}
    for ref, fp in footprints.items():
        for pad in fp.Pads():
            net = pad.GetNetname()
            if net and net not in excluded_nets:
                net_pads.setdefault(net, []).append((ref, pad))
                if ref in movable:
                    ref_nets.setdefault(ref, set()).add(net)

    def span(nets):
        total = 0.0
        for net in nets:
            points = [(pad.GetPosition().x / 1e6, pad.GetPosition().y / 1e6)
                      for _, pad in net_pads[net]]
            if len(points) > 1:
                total += (max(x for x, _ in points) - min(x for x, _ in points) +
                          max(y for _, y in points) - min(y for _, y in points))
        return total

    def collides(ref, candidate):
        left, top, right, bottom = candidate
        for other_ref, other in boxes.items():
            if other_ref == ref:
                continue
            if (left < other[2] + GAP and other[0] < right + GAP and
                    top < other[3] + GAP and other[1] < bottom + GAP):
                return True
        return False

    eligible = []
    for ref, (region, group, part) in movable.items():
        if part.sym.name.startswith(("R_", "C_", "FB_", "D_", "BAT54S", "LED_")):
            nets = ref_nets.get(ref, set())
            if nets:
                eligible.append((ref, len(nets)))
    eligible.sort(key=lambda item: (-item[1], item[0]))

    signal_nets = set().union(*ref_nets.values()) if ref_nets else set()
    before = span(signal_nets)
    moves = 0
    for _ in range(4):
        for ref, _ in eligible:
            fp = footprints[ref]
            nets = ref_nets[ref]
            old_pos = fp.GetPosition()
            old_x, old_y = old_pos.x / 1e6, old_pos.y / 1e6
            old_box = boxes[ref]

            dx_total = dy_total = weight_total = 0.0
            for net in nets:
                peers = [(peer_ref, pad) for peer_ref, pad in net_pads[net]
                         if peer_ref != ref]
                if not peers:
                    continue
                peer_x = sum(pad.GetPosition().x / 1e6 for _, pad in peers) / len(peers)
                peer_y = sum(pad.GetPosition().y / 1e6 for _, pad in peers) / len(peers)
                weight = 1.0 / len(peers)
                for pad in fp.Pads():
                    if pad.GetNetname() == net:
                        dx_total += (peer_x - pad.GetPosition().x / 1e6) * weight
                        dy_total += (peer_y - pad.GetPosition().y / 1e6) * weight
                        weight_total += weight
            if not weight_total:
                continue

            target_x = round((old_x + dx_total / weight_total) * 2) / 2
            target_y = round((old_y + dy_total / weight_total) * 2) / 2
            candidates = {(old_x, old_y)}
            for base_x, base_y in ((target_x, target_y), (old_x, old_y)):
                for offset_x in (-1.0, -0.5, 0.0, 0.5, 1.0):
                    for offset_y in (-1.0, -0.5, 0.0, 0.5, 1.0):
                        candidates.add((base_x + offset_x, base_y + offset_y))
            for distance in (0.5, 1.0, 2.0, 4.0, 8.0):
                for offset_x, offset_y in ((-1, 0), (1, 0), (0, -1), (0, 1),
                                           (-1, -1), (-1, 1), (1, -1), (1, 1)):
                    candidates.add((old_x + offset_x * distance,
                                    old_y + offset_y * distance))

            best_pos = old_pos
            best_span = span(nets)
            min_x, min_y, max_x, max_y = allowed[ref]
            for candidate_x, candidate_y in candidates:
                x = round(candidate_x * 2) / 2
                y = round(candidate_y * 2) / 2
                shift_x, shift_y = x - old_x, y - old_y
                if not shift_x and not shift_y:
                    continue
                candidate_box = (
                    old_box[0] + shift_x, old_box[1] + shift_y,
                    old_box[2] + shift_x, old_box[3] + shift_y,
                )
                if (candidate_box[0] < min_x or candidate_box[1] < min_y or
                        candidate_box[2] > max_x or candidate_box[3] > max_y or
                        collides(ref, candidate_box)):
                    continue
                fp.SetPosition(pcbnew.VECTOR2I(MM(x), MM(y)))
                candidate_span = span(nets)
                fp.SetPosition(old_pos)
                if candidate_span + 1e-6 < best_span:
                    best_span = candidate_span
                    best_pos = pcbnew.VECTOR2I(MM(x), MM(y))

            if best_pos != old_pos:
                shift_x = (best_pos.x - old_pos.x) / 1e6
                shift_y = (best_pos.y - old_pos.y) / 1e6
                fp.SetPosition(best_pos)
                boxes[ref] = (
                    old_box[0] + shift_x, old_box[1] + shift_y,
                    old_box[2] + shift_x, old_box[3] + shift_y,
                )
                moves += 1

    after = span(signal_nets)
    print(f"Signal-net placement span: {before:.1f} -> {after:.1f} mm ({moves} passive moves)")


def place(fp, x, y, rot=0):
    fp.SetOrientationDegrees(rot)
    fp.SetPosition(pcbnew.VECTOR2I(MM(0), MM(0)))
    l, t, r, b = bbox_mm(fp)
    fp.SetPosition(pcbnew.VECTOR2I(MM(round((x - l) * 4) / 4), MM(round((y - t) * 4) / 4)))


def build_board(prj, out_path, fp_dirs, grounds, powers):
    board = pcbnew.BOARD()
    board.SetCopperLayerCount(6)
    for layer, layer_type in (
        (pcbnew.In1_Cu, pcbnew.LT_POWER),
        (pcbnew.In2_Cu, pcbnew.LT_POWER),
        (pcbnew.In3_Cu, pcbnew.LT_SIGNAL),
        (pcbnew.In4_Cu, pcbnew.LT_POWER),
    ):
        board.SetLayerType(layer, layer_type)
    ds = board.GetDesignSettings()
    ds.SetBoardThickness(MM(1.6))
    ds.m_MinClearance = MM(0.15)
    ds.m_MinThroughDrill = MM(0.2)
    ds.m_HoleClearance = MM(0.18)
    ds.m_TrackMinWidth = MM(0.15)
    ds.m_CopperEdgeClearance = MM(0.3)
    default_netclass = ds.m_NetSettings.GetDefaultNetclass()
    default_netclass.SetClearance(MM(0.15))
    default_netclass.SetTrackWidth(MM(0.2))

    # outline
    pts = [(0, 0), (W, 0), (W, H), (0, H)]
    for i in range(4):
        s = pcbnew.PCB_SHAPE(board)
        s.SetShape(pcbnew.SHAPE_T_SEGMENT)
        s.SetStart(pcbnew.VECTOR2I(MM(pts[i][0]), MM(pts[i][1])))
        s.SetEnd(pcbnew.VECTOR2I(MM(pts[(i + 1) % 4][0]), MM(pts[(i + 1) % 4][1])))
        s.SetLayer(pcbnew.Edge_Cuts)
        s.SetWidth(MM(0.1))
        board.Add(s)

    netinfo = {}
    for net in prj.nets():
        n = pcbnew.NETINFO_ITEM(board, net)
        board.Add(n)
        netinfo[net] = n

    dom = domains(prj, grounds, powers)
    fps = {}
    holes = []
    for s in prj.sheets:
        for part in s.parts:
            if part.sym.power:
                continue
            fp, lib, name = load_fp(part.sym.footprint, fp_dirs)
            fp.SetFPID(pcbnew.LIB_ID(lib, name))
            fp.SetReference(part.ref)
            fp.SetValue(part.value)
            fp.SetPath(pcbnew.KIID_PATH(f"/{s.uuid}/{U('sym', s.name, part.ref)}"))
            fp.SetSheetname(s.name)
            fp.SetSheetfile(s.filename)
            fp.Reference().SetTextSize(pcbnew.VECTOR2I(MM(0.8), MM(0.8)))
            fp.Reference().SetTextThickness(MM(0.12))
            fp.Value().SetVisible(False)
            for pad in fp.Pads():
                n = pad.GetNumber()
                if n and n in part.conns and part.conns[n] is not NC:
                    pad.SetNet(netinfo[part.conns[n]])
            board.Add(fp)
            fps[part.ref] = (fp, part, s)
            if part.sym.name == "MountingHole":
                holes.append(fp)

    # mounting holes in the corners
    for fp, (x, y) in zip(holes, [(5, 5), (W - 5, 5), (5, H - 5), (W - 5, H - 5)]):
        fp.SetPosition(pcbnew.VECTOR2I(MM(x), MM(y)))
    # keep the corners free
    REG["BAL"] = (10, 2, 128, 178)
    REG["PWR"] = (202, 2, 260, 64)

    placed = {fp.GetReference() for fp in holes}

    def title(part):
        return part.sym.name

    # --- isolators straddling the barriers
    iso = [(r, v) for r, v in fps.items() if v[1].sym.name in ISOLATORS]
    iso7763 = sorted([r for r, v in iso if v[1].sym.name == "ISO7763FDW"])
    for i, r in enumerate(iso7763):
        place(fps[r][0], BARRIER_X - 6, 90 + i * 22, 0)          # side 1 (pins 1-8) left = pack
        placed.add(r)
    xs = {"CAN1": 141, "CAN2": 163, "485": 185.5, "USB": 209}
    for r, (fp, part, s) in iso:
        if r in placed:
            continue
        if part.sym.name == "ISOW1044":
            k = "CAN1" if part.conns["3"] == "CAN1_TXD" else "CAN2"
            rot = 270                                         # side 1 up (pack)
        elif part.sym.name == "ADM2587E":
            k, rot = "485", 270
        else:
            k, rot = "USB", 90                                # side 1 (USB) down
        fp.SetOrientationDegrees(rot)
        fp.SetPosition(pcbnew.VECTOR2I(MM(xs[k]), MM(BARRIER_Y)))
        placed.add(r)

    # --- edge connectors
    edge_cursor = {"top": {}, "bottom": {}, "right": {}}
    for r, (fp, part, s) in fps.items():
        if not part.sym.name.startswith(("MicroFit", "Header", "USB_C", "RJ45")):
            continue
        ttl = None
        for side, names in EDGE.items():
            for nm in names:
                if part.sym.name.endswith("_" + nm) or part.sym.name == f"Header_{nm}":
                    ttl = (side, nm)
        if part.sym.name.startswith("USB_C"):
            fp.SetPosition(pcbnew.VECTOR2I(MM(209), MM(H - 3.1)))
            placed.add(r)
            continue
        if part.sym.name.startswith("RJ45"):
            fp.SetOrientationDegrees(0)
            fp.SetPosition(pcbnew.VECTOR2I(MM(169.7), MM(H - 15.0)))
            placed.add(r)
            continue
        if not ttl:
            continue
        side, nm = ttl
        d = dom[r]
        if side == "top":
            reg = {"BALANCE": "BAL", "PACK PWR": "PWR", "ANALOG": "PWR"}.get(nm, "AFE")
        elif side == "right":
            reg = "VEH"
        else:
            reg = DOMAIN_REGION.get(d, "BAND")
        x0, y0, x1, y1 = REG[reg]
        cur = edge_cursor[side].setdefault(reg, None)
        if side == "top":
            cx = cur if cur is not None else x0
            place(fp, cx, 1.5, 0)
            l, t, rr, b = bbox_mm(fp)
            edge_cursor[side][reg] = fp.GetPosition().x / 1e6 + rr + 2
        elif side == "bottom":
            cx = cur if cur is not None else x0
            place(fp, cx, 0, 0)
            l, t, rr, b = bbox_mm(fp)
            fp.SetPosition(pcbnew.VECTOR2I(fp.GetPosition().x, MM(H - 1.5 - b)))
            edge_cursor[side][reg] = fp.GetPosition().x / 1e6 + rr + 2
        else:
            cy = cur if cur is not None else y0 + 40
            place(fp, 0, cy, 90)
            l, t, rr, b = bbox_mm(fp)
            fp.SetPosition(pcbnew.VECTOR2I(MM(W - 1.5 - rr), fp.GetPosition().y))
            edge_cursor[side][reg] = fp.GetPosition().y / 1e6 + b + 3
        placed.add(r)

    # region top/bottom margins already taken by edge connectors
    def region_for(r, part, s):
        d = dom[r]
        if d in DOMAIN_REGION:
            return DOMAIN_REGION[d]
        sn = s.name
        if sn.startswith("BALANCER"):
            return "BAL"
        if sn == "AFE":
            return "AFE"
        if sn == "POWER":
            return "PWR"
        if sn == "CONTACTOR_IO":
            blk = part._block
            if blk.startswith("DC-link"):
                return "PWR"
            if blk.startswith("Alarm"):
                return "BAND"
            return "MCU"
        if sn == "MCU" and part._block.startswith(("Status", "Wireless")) and part.sym.name.startswith(("MicroFit", "Header")):
            return "BAND"
        return "MCU"

    for s in prj.sheets:
        for b in s.blocks:
            for p in b.parts:
                p._block = b.title

    # occupancy grid: everything already placed + barrier strips + corner holes
    grid = Grid(W, H)
    for fp in board.GetFootprints():
        if fp.GetReference() in placed:
            bb = fp.GetBoundingBox(False, False)
            grid.mark(bb.GetLeft() / 1e6, bb.GetTop() / 1e6, bb.GetRight() / 1e6, bb.GetBottom() / 1e6, GAP)
    for r in ((128.5, BARRIER_Y - 2, BARRIER_X + 2, BARRIER_Y + 2), (BARRIER_X - 2, 64, BARRIER_X + 2, H),
              (BARRIER_X - 2, 64, W, 68), (149.5, BARRIER_Y, 153.5, H), (194.5, BARRIER_Y, 198.5, H),
              (172, BARRIER_Y, 176, 178), (127, BARRIER_Y, 132, H)):
        grid.mark(*r)

    groups = {}
    for s in prj.sheets:
        for b in s.blocks:
            for p in b.parts:
                if p.sym.power or p.ref in placed:
                    continue
                reg = region_for(p.ref, p, s)
                groups.setdefault(reg, {}).setdefault((s.name, b.title), []).append(p)

    report = []
    movable = {}
    for reg, blocks in groups.items():
        rect = REG[reg]
        fails = 0
        for key, plist in blocks.items():
            items = []
            for p in plist:
                fp = fps[p.ref][0]
                movable[p.ref] = (reg, key, p)
                fp.SetOrientationDegrees(0)
                fp.SetPosition(pcbnew.VECTOR2I(0, 0))
                l, t_, r_, b_ = bbox_mm(fp)
                items.append((p, fp, r_ - l, b_ - t_))
            area = sum((w + GAP) * (h + GAP) for _, _, w, h in items)
            cw = max(max(w for _, _, w, _ in items) + GAP, min(rect[2] - rect[0], (area * 1.6) ** 0.5))
            local = Grid(cw + 2, 400)
            pos = []
            for p, fp, w, h in sorted(items, key=lambda item: -(item[2] * item[3])):
                xy = local.find(w + GAP, h + GAP, (0, 0, cw, 400))
                local.mark(xy[0], xy[1], xy[0] + w + GAP, xy[1] + h + GAP)
                pos.append((fp, xy[0], xy[1], w, h))
            cwid = max(x + w for _, x, _, w, _ in pos) + GAP
            chgt = max(y + h for _, _, y, _, h in pos) + GAP
            xy = grid.find(cwid, chgt, rect)
            if xy is None:
                xy = grid.find(cwid, chgt, (rect[0], rect[1], rect[2], H))
                fails += 1
                if xy is None:
                    xy = grid.find(cwid, chgt, (0, 0, W, H)) or (0, H)
            ox, oy = xy
            grid.mark(ox, oy, ox + cwid, oy + chgt)
            for fp, lx, ly, w, h in pos:
                place(fp, ox + lx + GAP / 2, oy + ly + GAP / 2, 0)
        report.append((reg, rect, fails, 0))

    refine_passive_placement(board, movable, grounds | powers | {"VPACK"})

    # --- planes and keep-outs
    def poly_zone(layer, net, rect, prio=0, name=""):
        z = pcbnew.ZONE(board)
        z.SetLayer(layer)
        if net:
            z.SetNet(netinfo[net])
        o = z.Outline()
        o.NewOutline()
        if len(rect) == 4 and not isinstance(rect[0], tuple):
            x0, y0, x1, y1 = rect
            rect = ((x0, y0), (x1, y0), (x1, y1), (x0, y1))
        for x, y in rect:
            o.Append(MM(x), MM(y))
        z.SetAssignedPriority(prio)
        z.SetLocalClearance(MM(0.3))
        z.SetMinThickness(MM(0.25))
        z.SetThermalReliefGap(MM(0.4))
        z.SetThermalReliefSpokeWidth(MM(0.5))
        if name:
            z.SetZoneName(name)
        board.Add(z)
        return z

    def keepout(rect, name):
        z = pcbnew.ZONE(board)
        z.SetIsRuleArea(True)
        z.SetDoNotAllowTracks(True)
        z.SetDoNotAllowVias(True)
        z.SetDoNotAllowZoneFills(True)
        z.SetDoNotAllowPads(False)
        z.SetDoNotAllowFootprints(False)
        ls = pcbnew.LSET()
        for L in (pcbnew.F_Cu, pcbnew.In1_Cu, pcbnew.In2_Cu, pcbnew.In3_Cu,
                  pcbnew.In4_Cu, pcbnew.B_Cu):
            ls.AddLayer(L)
        z.SetLayerSet(ls)
        o = z.Outline()
        o.NewOutline()
        x0, y0, x1, y1 = rect
        for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
            o.Append(MM(x), MM(y))
        z.SetZoneName(name)
        board.Add(z)

    In1, In2, In4 = pcbnew.In1_Cu, pcbnew.In2_Cu, pcbnew.In4_Cu
    pack_poly = ((0.5, 0.5), (W - 0.5, 0.5), (W - 0.5, 64.0), (BARRIER_X - 1.5, 64.0),
                 (BARRIER_X - 1.5, BARRIER_Y - 1.5), (128.5, BARRIER_Y - 1.5), (128.5, H - 0.5), (0.5, H - 0.5))
    poly_zone(In1, "GND", pack_poly, 0, "GND pack plane")
    poly_zone(In1, "GND_VEH", (BARRIER_X + 1.5, 67.5, W - 0.5, H - 0.5), 2, "GND_VEH plane")
    for net, (x0, x1, yb) in (("GND_CAN1", (130, 151.5, H)), ("GND_CAN2", (151.5, 174, 178)),
                              ("GND_485", (174, 196.5, 178)), ("GND_USB", (196.5, 220, H))):
        poly_zone(In1, net, (x0 + 1.5, BARRIER_Y + 1.5, x1 - 1.5, yb - 0.5), 2, f"{net} plane")
    poly_zone(In4, "GND", pack_poly, 0, "GND pack plane (In4)")
    poly_zone(In4, "GND_VEH", (BARRIER_X + 1.5, 67.5, W - 0.5, H - 0.5), 2, "GND_VEH plane (In4)")
    for net, (x0, x1, yb) in (("GND_CAN1", (130, 151.5, H)), ("GND_CAN2", (151.5, 174, 178)),
                              ("GND_485", (174, 196.5, 178)), ("GND_USB", (196.5, 220, H))):
        poly_zone(In4, net, (x0 + 1.5, BARRIER_Y + 1.5, x1 - 1.5, yb - 0.5), 2, f"{net} plane (In4)")
    poly_zone(In2, "+3V3", (130.5, 68.5, BARRIER_X - 1.5, BARRIER_Y - 1.5), 1, "+3V3 plane (MCU area)")
    # isolation barriers: no copper on any layer
    keepout((128.5, BARRIER_Y - 1.5, BARRIER_X + 1.5, BARRIER_Y + 1.5), "Barrier pack|comm")
    keepout((BARRIER_X - 1.5, 66, BARRIER_X + 1.5, H), "Barrier pack|vehicle")
    keepout((BARRIER_X - 1.5, 64.5, W, 67.5), "Barrier power|vehicle")
    for x in (151.5, 196.5):
        keepout((x - 1.5, BARRIER_Y, x + 1.5, H), "Barrier between comm domains")
    keepout((174 - 1.5, BARRIER_Y, 174 + 1.5, 178), "Barrier CAN2|RS-485 (RJ45 below)")
    keepout((128.5, BARRIER_Y, 131.5, H), "Barrier balancer|CAN1")

    # barrier drawing (Dwgs.User) and domain labels (F.SilkS)
    def line(x0, y0, x1, y1, layer=pcbnew.Dwgs_User):
        s = pcbnew.PCB_SHAPE(board)
        s.SetShape(pcbnew.SHAPE_T_SEGMENT)
        s.SetStart(pcbnew.VECTOR2I(MM(x0), MM(y0)))
        s.SetEnd(pcbnew.VECTOR2I(MM(x1), MM(y1)))
        s.SetLayer(layer)
        s.SetWidth(MM(0.3))
        board.Add(s)

    def text(s_, x, y, size=1.2, layer=pcbnew.F_SilkS):
        tx = pcbnew.PCB_TEXT(board)
        tx.SetText(s_)
        tx.SetPosition(pcbnew.VECTOR2I(MM(x), MM(y)))
        tx.SetLayer(layer)
        tx.SetTextSize(pcbnew.VECTOR2I(MM(size), MM(size)))
        tx.SetTextThickness(MM(size * 0.15))
        board.Add(tx)

    for seg in ((128.5, BARRIER_Y, BARRIER_X, BARRIER_Y), (BARRIER_X, 66, BARRIER_X, H), (BARRIER_X, 66, W, 66),
                (151.5, BARRIER_Y, 151.5, H), (174, BARRIER_Y, 174, 178), (196.5, BARRIER_Y, 196.5, H),
                (130, BARRIER_Y, 130, H)):
        line(*seg)
    for s_, x, y in (("ISOLATED CAN1", 141, 196), ("ISO CAN2", 162, 147), ("ISO RS-485", 185, 147),
                     ("ISOLATED USB", 209, 160), ("VEHICLE 12V DOMAIN - ISOLATED", 246, 70),
                     ("ACTIVE BALANCER", 60, 176), ("BMS16S-A1  rev A1", 165, 68)):
        text(s_, x, y)
    text("Isolation barriers: copper keep-out on all layers. Keep >= 3 mm creepage.", 140, 199.2, 0.8, pcbnew.Dwgs_User)
    board.BuildConnectivity()
    if os.environ.get("BMS_FILL", "0") == "1":
        filler = pcbnew.ZONE_FILLER(board)
        filler.Fill(board.Zones())
    pcbnew.SaveBoard(out_path, board)
    return board, report
