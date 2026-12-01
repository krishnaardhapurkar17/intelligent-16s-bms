"""Symbol definitions and KiCad symbol-library emitters.

All symbols are generated here (no hidden pins, no 'unspecified' pin types),
so the electrical pin types that ERC sees are under our control.
Library coordinates follow KiCad: y axis points UP inside a symbol.
"""
import math

G = 1.27          # connection grid
P = 2.54          # pin pitch
LIB = "BMS"       # project symbol library nickname

ETYPES = {"input", "output", "bidirectional", "tri_state", "passive",
          "free", "power_in", "power_out", "open_collector",
          "open_emitter", "no_connect"}


def q(s):
    return '"' + str(s).replace('\\', '\\\\').replace('"', '\\"') + '"'


def f(v):
    s = ("%.4f" % v).rstrip('0').rstrip('.')
    return "0" if s in ("-0", "") else s


class Pin:
    def __init__(self, num, name, etype, x, y, angle, length=P):
        assert etype in ETYPES, etype
        self.num, self.name, self.etype = str(num), name, etype
        self.x, self.y, self.angle, self.length = x, y, angle, length

    @property
    def side(self):
        return {0: "L", 180: "R", 270: "T", 90: "B"}[self.angle]


class SymDef:
    """A library symbol. pins: list of Pin; body: list of graphic s-expr strings."""

    def __init__(self, name, ref, pins, body, footprint="", datasheet="",
                 description="", value=None, power=False, pin_names=True,
                 pin_numbers=True, name_offset=0.508, fields=None):
        self.name, self.ref, self.pins, self.body = name, ref, pins, body
        self.footprint, self.datasheet, self.description = footprint, datasheet, description
        self.value = value or name
        self.power = power
        self.pin_names, self.pin_numbers, self.name_offset = pin_names, pin_numbers, name_offset
        self.fields = fields or {}
        nums = [p.num for p in pins]
        assert len(nums) == len(set(nums)), ("duplicate pin numbers", name)
        self.bbox = self._bbox()

    def pin(self, num):
        for p in self.pins:
            if p.num == str(num):
                return p
        raise KeyError((self.name, num))

    def _bbox(self):
        xs, ys = [0.0], [0.0]
        for p in self.pins:
            xs.append(p.x); ys.append(p.y)
        for b in self.body:
            # crude: pull numbers following 'xy', 'start', 'end', 'center'
            import re
            for m in re.finditer(r'\((?:xy|start|end|center|mid) (-?[\d.]+) (-?[\d.]+)\)', b):
                xs.append(float(m.group(1))); ys.append(float(m.group(2)))
        return min(xs), min(ys), max(xs), max(ys)

    # ---------------------------------------------------------------- emit
    def emit(self, prefix=LIB + ":", indent="    "):
        n = prefix + self.name if prefix else self.name
        o = [f'{indent}(symbol {q(n)}']
        if self.power:
            o[-1] += ' (power)'
        pn = f'(pin_names (offset {f(self.name_offset)})' + ('' if self.pin_names else ' hide') + ')'
        if not self.pin_numbers:
            o[-1] += ' (pin_numbers hide)'
        o[-1] += f' {pn} (in_bom {"no" if self.power else "yes"}) (on_board {"no" if self.power else "yes"})'
        bb = self.bbox
        props = [("Reference", self.ref, (bb[0], bb[3] + 1.27), False),
                 ("Value", self.value, (bb[0], bb[1] - 1.27), False),
                 ("Footprint", self.footprint, (0, 0), True),
                 ("Datasheet", self.datasheet, (0, 0), True),
                 ("ki_description", self.description, (0, 0), True)]
        if self.power:
            props[0] = ("Reference", self.ref, (0, -3.81), True)
            props[1] = ("Value", self.value, self._power_value_pos(), False)
        for k, v in self.fields.items():
            props.append((k, v, (0, 0), True))
        for k, v, (x, y), hide in props:
            o.append(f'{indent}  (property {q(k)} {q(v)} (at {f(x)} {f(y)} 0)\n'
                     f'{indent}    (effects (font (size 1.27 1.27)){" (justify left)" if not hide and not self.power else ""}{" hide" if hide else ""})\n{indent}  )')
        o.append(f'{indent}  (symbol {q(self.name + "_0_1")}')
        for b in self.body:
            o.append(f'{indent}    {b}')
        o.append(f'{indent}  )')
        o.append(f'{indent}  (symbol {q(self.name + "_1_1")}')
        for p in self.pins:
            hide = ' hide' if (self.power and p.etype == 'power_in') else ''
            o.append(f'{indent}    (pin {p.etype} line (at {f(p.x)} {f(p.y)} {p.angle}) (length {f(p.length)}){hide}\n'
                     f'{indent}      (name {q(p.name)} (effects (font (size 1.27 1.27))))\n'
                     f'{indent}      (number {q(p.num)} (effects (font (size 1.27 1.27))))\n{indent}    )')
        o.append(f'{indent}  )')
        o.append(f'{indent})')
        return "\n".join(o)

    def _power_value_pos(self):
        return getattr(self, "value_pos", (0, 3.556))


# ----------------------------------------------------------------- helpers
def _rect(x1, y1, x2, y2, fill="background"):
    return (f'(rectangle (start {f(x1)} {f(y1)}) (end {f(x2)} {f(y2)}) '
            f'(stroke (width 0.254) (type default)) (fill (type {fill})))')


def _poly(pts, width=0.254, fill="none"):
    s = " ".join(f'(xy {f(x)} {f(y)})' for x, y in pts)
    return f'(polyline (pts {s}) (stroke (width {f(width)}) (type default)) (fill (type {fill})))'


def _circle(x, y, r, fill="none", width=0.254):
    return f'(circle (center {f(x)} {f(y)}) (radius {f(r)}) (stroke (width {f(width)}) (type default)) (fill (type {fill})))'


def _text(s, x, y, size=1.27):
    return f'(text {q(s)} (at {f(x)} {f(y)} 0) (effects (font (size {f(size)} {f(size)}))))'


def _arc(sx, sy, mx, my, ex, ey):
    return (f'(arc (start {f(sx)} {f(sy)}) (mid {f(mx)} {f(my)}) (end {f(ex)} {f(ey)}) '
            f'(stroke (width 0.254) (type default)) (fill (type none)))')


CHAR_W = 1.05  # approx. width of one 1.27 mm glyph


def text_w(s):
    return len(s) * CHAR_W


def box(name, ref, left, right, footprint, datasheet="", description="",
        value=None, min_hw=5.08, fields=None, title=None):
    """Rectangular IC symbol.
    left/right: lists of (num, name, etype) or None for a spacer, top to bottom."""
    n = max(len(left), len(right), 1)
    top = math.ceil((n - 1) / 2) * P
    lw = max([text_w(p[1]) for p in left if p] + [0])
    rw = max([text_w(p[1]) for p in right if p] + [0])
    hw = max(min_hw, (lw + rw + 3.0) / 2)
    hw = math.ceil(hw / P) * P
    pins = []
    for i, p in enumerate(left):
        if p:
            pins.append(Pin(p[0], p[1], p[2], -hw - P, top - i * P, 0))
    for i, p in enumerate(right):
        if p:
            pins.append(Pin(p[0], p[1], p[2], hw + P, top - i * P, 180))
    y1 = top + P
    y2 = top - (n - 1) * P - P
    body = [_rect(-hw, y1, hw, y2)]
    if title:
        body.append(_text(title, 0, y2 + 1.27, 1.0))
    return SymDef(name, ref, pins, body, footprint, datasheet, description, value, fields=fields)


def two_pin(name, ref, body, footprint, value=None, description="",
            t1="passive", t2="passive", n1="1", n2="2", names=("~", "~"), x=3.81, plen=1.27):
    pins = [Pin(n1, names[0], t1, -x, 0, 0, plen), Pin(n2, names[1], t2, x, 0, 180, plen)]
    return SymDef(name, ref, pins, body, footprint, "", description, value,
                  pin_names=False, pin_numbers=False)


# ------------------------------------------------------- generic passives
def sym_R(name, footprint, desc="Resistor"):
    return two_pin(name, "R", [_rect(-2.54, 0.889, 2.54, -0.889, "none")], footprint, description=desc)


def sym_C(name, footprint, desc="Capacitor"):
    body = [_poly([(-0.508, 1.524), (-0.508, -1.524)], 0.3048),
            _poly([(0.508, 1.524), (0.508, -1.524)], 0.3048),
            _poly([(-2.54, 0), (-0.508, 0)]), _poly([(0.508, 0), (2.54, 0)])]
    return two_pin(name, "C", body, footprint, description=desc)


def sym_CP(name, footprint, desc="Polarised capacitor"):
    body = [_poly([(-0.508, 1.524), (-0.508, -1.524)], 0.3048),
            _rect(0.508, 1.524, 1.016, -1.524, "outline"),
            _poly([(-2.54, 0), (-0.508, 0)]), _poly([(1.016, 0), (2.54, 0)]),
            _text("+", -1.524, 1.524)]
    return two_pin(name, "C", body, footprint, description=desc)


def sym_L(name, footprint, desc="Inductor", ref="L"):
    body = []
    for i in range(4):
        x0 = -2.54 + i * 1.27
        body.append(_arc(x0, 0, x0 + 0.635, 0.635, x0 + 1.27, 0))
    return two_pin(name, ref, body, footprint, description=desc)


def sym_FB(name, footprint, desc="Ferrite bead"):
    body = [_rect(-2.032, 0.762, 2.032, -0.762, "outline"),
            _poly([(-2.54, 0), (-2.032, 0)]), _poly([(2.032, 0), (2.54, 0)])]
    return two_pin(name, "FB", body, footprint, description=desc)


def sym_F(name, footprint, desc="Fuse"):
    body = [_rect(-2.54, 0.762, 2.54, -0.762, "none"), _poly([(-2.54, 0), (2.54, 0)])]
    return two_pin(name, "F", body, footprint, description=desc)


def sym_NTC(name, footprint, desc="NTC thermistor"):
    body = [_rect(-2.54, 0.889, 2.54, -0.889, "none"),
            _poly([(-2.032, -1.524), (-1.016, -1.524), (1.524, 1.524)], 0.2)]
    return two_pin(name, "TH", body, footprint, description=desc)


def _diode_body(extra=None):
    b = [_poly([(-1.27, 1.27), (-1.27, -1.27)], 0.254),
         _poly([(1.27, 1.27), (1.27, -1.27), (-1.27, 0), (1.27, 1.27)], 0.254),
         _poly([(-2.54, 0), (2.54, 0)])]
    if extra:
        b += extra
    return b


def sym_D(name, footprint, desc="Diode", ref="D"):
    # pin 1 = cathode (left), pin 2 = anode (right) - KiCad footprint convention
    return two_pin(name, ref, _diode_body(), footprint, description=desc, names=("K", "A"))


def sym_DS(name, footprint, desc="Schottky diode"):
    ex = [_poly([(-1.27, 1.27), (-0.762, 1.27), (-0.762, 0.762)], 0.254),
          _poly([(-1.27, -1.27), (-1.778, -1.27), (-1.778, -0.762)], 0.254)]
    return two_pin(name, "D", _diode_body(ex), footprint, description=desc, names=("K", "A"))


def sym_TVS(name, footprint, desc="Unidirectional TVS"):
    ex = [_poly([(-1.27, 1.27), (-1.778, 1.778)], 0.254), _poly([(-1.27, -1.27), (-0.762, -1.778)], 0.254)]
    return two_pin(name, "D", _diode_body(ex), footprint, description=desc, names=("K", "A"))


def sym_TVSbi(name, footprint, desc="Bidirectional TVS"):
    body = [_poly([(-2.54, 1.27), (-2.54, -1.27), (0, 0), (-2.54, 1.27)]),
            _poly([(2.54, 1.27), (2.54, -1.27), (0, 0), (2.54, 1.27)]),
            _poly([(0, 1.27), (0, -1.27)]), _poly([(-3.81, 0), (3.81, 0)], 0.15)]
    return two_pin(name, "D", body, footprint, description=desc, x=5.08)


def sym_LED(name, footprint, desc="LED"):
    ex = [_poly([(0, 1.524), (0.762, 2.286)], 0.2), _poly([(0.762, 1.524), (1.524, 2.286)], 0.2)]
    return two_pin(name, "D", _diode_body(ex), footprint, description=desc, names=("K", "A"))


def sym_Xtal2(name, footprint, desc="Crystal"):
    body = [_rect(-0.762, 1.524, 0.762, -1.524, "none"),
            _poly([(-1.524, 1.016), (-1.524, -1.016)], 0.3), _poly([(1.524, 1.016), (1.524, -1.016)], 0.3),
            _poly([(-2.54, 0), (-1.524, 0)]), _poly([(1.524, 0), (2.54, 0)])]
    return two_pin(name, "Y", body, footprint, description=desc)


def sym_Xtal4(name, footprint, desc="Crystal, 4-pad (2,4 = case GND)"):
    pins = [Pin("1", "X1", "passive", -3.81, 0, 0, 1.27), Pin("3", "X2", "passive", 3.81, 0, 180, 1.27),
            Pin("2", "GND", "passive", -1.27, -3.81, 90, 1.27), Pin("4", "GND", "passive", 1.27, -3.81, 90, 1.27)]
    body = [_rect(-0.762, 1.524, 0.762, -1.524, "none"),
            _poly([(-1.524, 1.016), (-1.524, -1.016)], 0.3), _poly([(1.524, 1.016), (1.524, -1.016)], 0.3),
            _poly([(-2.54, 0), (-1.524, 0)]), _poly([(1.524, 0), (2.54, 0)]),
            _rect(-2.032, 2.032, 2.032, -2.54, "none")]
    return SymDef(name, "Y", pins, body, footprint, "", desc, pin_names=False, pin_numbers=False)


def sym_mos(name, footprint, gate, source, drain, ref="Q", desc="N-channel MOSFET", pch=False):
    """gate/source/drain: lists of pad numbers. Draws G on left, D top right, S bottom right."""
    pins = []
    for i, n in enumerate(gate):
        pins.append(Pin(n, "G", "input" if False else "passive", -5.08, -i * P, 0, 2.54))
    for i, n in enumerate(drain):
        pins.append(Pin(n, "D", "passive", 5.08 + i * 0, 5.08 + i * P, 180, 2.54 + 0 * i))
    for i, n in enumerate(source):
        pins.append(Pin(n, "S", "passive", 5.08, -5.08 - i * P, 180, 2.54))
    body = [_circle(0.508, 0, 3.0),
            _poly([(-2.54, 0), (-0.762, 0)]), _poly([(-0.762, 1.905), (-0.762, -1.905)]),
            _poly([(0, 2.286), (0, 1.27)]), _poly([(0, 0.635), (0, -0.635)]), _poly([(0, -1.27), (0, -2.286)]),
            _poly([(0, 1.778), (2.54, 1.778), (2.54, 2.54)]), _poly([(0, -1.778), (2.54, -1.778), (2.54, -2.54)]),
            _poly([(0, 0), (2.54, 0), (2.54, -1.778)]),
            _poly([(0.254, 0), (1.27, 0.381), (1.27, -0.381), (0.254, 0)] if not pch else
                  [(1.27, 0), (0.254, 0.381), (0.254, -0.381), (1.27, 0)], 0.2, "outline"),
            _text("P" if pch else "N", -1.778, -2.54, 0.9)]
    # leads from the channel to the drain/source pin ends (pins start at x=2.54)
    body.append(_poly([(2.54, 2.54), (2.54, 5.08 + (len(drain) - 1) * P)]))
    body.append(_poly([(2.54, -2.54), (2.54, -5.08 - (len(source) - 1) * P)]))
    return SymDef(name, ref, pins, body, footprint, "", desc, pin_names=False, pin_numbers=True)


def sym_bjt(name, footprint, b, c, e, ref="Q", desc="NPN BJT", pnp=False):
    pins = [Pin(b, "B", "passive", -5.08, 0, 0, 2.54),
            Pin(c, "C", "passive", 2.54, 5.08, 270, 2.54),
            Pin(e, "E", "passive", 2.54, -5.08, 90, 2.54)]
    body = [_circle(0.508, 0, 2.8), _poly([(-2.54, 0), (0, 0)]), _poly([(0, 1.905), (0, -1.905)], 0.4),
            _poly([(0, 0.635), (2.54, 2.54)]), _poly([(0, -0.635), (2.54, -2.54)]),
            _poly([(1.27, -1.778), (2.032, -2.032), (1.778, -1.27), (1.27, -1.778)] if not pnp else
                  [(0.762, -1.016), (1.27, -1.524), (0.508, -1.778), (0.762, -1.016)], 0.2, "outline")]
    return SymDef(name, ref, pins, body, footprint, "", desc, pin_names=False, pin_numbers=True)


def conn(name, n, footprint, ref="J", desc="Connector", names=None, cols=1, etype="passive"):
    """n-pin connector drawn as a box; pins on the left (cols=1) or split L/R (cols=2, odd left)."""
    names = names or [f"P{i}" for i in range(1, n + 1)]
    if cols == 1:
        left = [(str(i + 1), names[i], etype) for i in range(n)]
        right = []
    else:
        left = [(str(i + 1), names[i], etype) for i in range(0, n, 2)]
        right = [(str(i + 1), names[i], etype) for i in range(1, n, 2)]
    return box(name, ref, left, right, footprint, description=desc, min_hw=2.54)


# ------------------------------------------------------------- power syms
def power_sym(net, ground=False):
    nm = "PWR_" + net.replace("+", "P").replace("-", "M")
    pins = [Pin("1", net, "power_in", 0, 0, 270 if not ground else 90, 0)]
    if ground:
        body = [_poly([(0, 0), (0, -1.27), (1.27, -1.27), (0, -2.54), (-1.27, -1.27), (0, -1.27)])]
        s = SymDef(nm, "#PWR", pins, body, "", "", f"Ground net {net}", net, power=True,
                   pin_names=False, pin_numbers=False, name_offset=0)
        s.value_pos = (0, -3.81)
    else:
        body = [_poly([(-0.762, 1.27), (0, 2.54)]), _poly([(0, 0), (0, 2.54)]), _poly([(0, 2.54), (0.762, 1.27)])]
        s = SymDef(nm, "#PWR", pins, body, "", "", f"Supply net {net}", net, power=True,
                   pin_names=False, pin_numbers=False, name_offset=0)
        s.value_pos = (0, 3.556)
    s.net = net
    s.ground = ground
    return s


def pwr_flag():
    pins = [Pin("1", "pwr", "power_out", 0, 0, 90, 0)]
    body = [_poly([(0, 0), (0, 1.27), (-1.016, 1.905), (0, 2.54), (1.016, 1.905), (0, 1.27)])]
    s = SymDef("PWR_FLAG", "#FLG", pins, body, "", "", "Marks a net as driven by a power source",
               "PWR_FLAG", power=True, pin_names=False, pin_numbers=False, name_offset=0)
    s.value_pos = (0, 3.81)
    return s
