"""Sheet/part model, automatic label-based layout and KiCad 7-format writer.

Connectivity is expressed purely as pin -> net name. Every pin end gets
exactly one connection object: a power symbol (power nets), a local label
(nets used on one sheet), a global label (nets used on several sheets) or a
no-connect flag. No wires are drawn, so no geometry other than pin ends can
create connections.
"""
import math
import uuid

from .symlib import G, P, q, f, text_w, power_sym, pwr_flag, LIB

NS = uuid.UUID("6f1e5c8a-1d7e-4c1b-9a4e-2b7d3c9e0a11")
NC = object()          # marker: pin intentionally unconnected


def U(*parts):
    return str(uuid.uuid5(NS, "/".join(str(p) for p in parts)))


def snap(v, g=G):
    return round(round(v / g) * g, 4)


class Part:
    def __init__(self, sym, conns, value=None, ref=None, dnp=False, fields=None, prefix=None):
        self.sym = sym
        self.conns = {str(k): v for k, v in conns.items()}
        self.value = value or sym.value
        self.ref = ref
        self.prefix = prefix or sym.ref
        self.dnp = dnp
        self.fields = fields or {}
        self.x = self.y = 0.0
        missing = [p.num for p in sym.pins if p.num not in self.conns]
        extra = [k for k in self.conns if k not in {p.num for p in sym.pins}]
        if missing or extra:
            raise ValueError(f"{sym.name} {value}: unassigned pins {missing} / unknown pins {extra}")

    def pin_end(self, p):
        # library y is up; schematic y is down
        return snap(self.x + p.x), snap(self.y - p.y)


class Block:
    def __init__(self, title, note=None):
        self.title, self.note, self.parts = title, note, []


class Sheet:
    def __init__(self, name, filename, title, ref_base):
        self.name, self.filename, self.title = name, filename, title
        self.ref_base = ref_base
        self.blocks = []
        self.uuid = U("sheet", name)
        self.texts = []    # (text, x, y, size)

    def block(self, title, note=None):
        b = Block(title, note)
        self.blocks.append(b)
        return b

    @property
    def parts(self):
        return [p for b in self.blocks for p in b.parts]


class Project:
    def __init__(self, name, title, rev, company, power_nets, ground_nets):
        self.name, self.title, self.rev, self.company = name, title, rev, company
        self.sheets = []
        self.root_uuid = U("root", name)
        self.power_nets = set(power_nets) | set(ground_nets)
        self.ground_nets = set(ground_nets)
        self.flags = []   # (sheet, net)

    def add_sheet(self, s):
        self.sheets.append(s)
        return s

    # ------------------------------------------------------------ netlist
    def nets(self):
        """net -> list of (sheet, part, pin)"""
        out = {}
        for s in self.sheets:
            for part in s.parts:
                for p in part.sym.pins:
                    n = part.conns[p.num]
                    if n is NC:
                        continue
                    out.setdefault(n, []).append((s, part, p))
        return out

    def annotate(self):
        for s in self.sheets:
            counters = {}
            for part in s.parts:
                if part.ref:
                    continue
                pre = part.prefix
                counters[pre] = counters.get(pre, 0) + 1
                n = counters[pre]
                if n >= 100:
                    raise ValueError(f"sheet {s.name}: more than 99 parts with prefix {pre}")
                part.ref = f"{pre}{s.ref_base + n}"

    def add_power_flags(self, erc_types):
        """Add PWR_FLAG parts for nets whose power_in pins have no power_out driver."""
        flag = pwr_flag()
        nets = self.nets()
        for net, members in sorted(nets.items()):
            types = {p.etype for _, _, p in members}
            if "power_in" in types and "power_out" not in types:
                sheet = members[0][0]
                b = sheet.blocks[-1] if sheet.blocks[-1].title == "Power flags" else sheet.block("Power flags",
                    "PWR_FLAG markers: tell ERC that these nets are supplied from a source outside the "
                    "symbol set (connector, battery cell, inductor output).")
                b.parts.append(Part(flag, {"1": net}, value="PWR_FLAG", prefix="#FLG"))
