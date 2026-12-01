"""BMS16S-A1 design capture: every sheet, every connection.

Edit this file (and parts.py for symbols), then run build.py to regenerate
the KiCad project. Net names shared by several sheets automatically become
global labels; everything else is a local label or a power symbol.
"""
from .schematic import Part, Sheet, NC
from . import parts as Pt

POWER = ["+3V3", "+3V3A", "+5V", "+12V_VEH", "+5V_VEH"]
GROUNDS = ["GND", "GND_VEH", "GND_CAN1", "GND_CAN2", "GND_485", "GND_USB"]


# ------------------------------------------------------------- helpers
def add(b, sym, conns, value=None, **kw):
    p = Part(sym, conns, value=value, **kw)
    b.parts.append(p)
    return p


def r(b, value, a, z, fp="R0603", dnp=False):
    return add(b, Pt.R(fp), {"1": a, "2": z}, value, dnp=dnp)


def c(b, value, a, z, fp="C0603", dnp=False):
    return add(b, Pt.C(fp), {"1": a, "2": z}, value, dnp=dnp)


def d(b, value, k, a, fp="SOD123", kind="D"):
    sym = {"D": Pt.D, "DS": Pt.DS, "TVS": Pt.TVS, "LED": lambda fp: Pt.LED()}[kind](fp)
    return add(b, sym, {"1": k, "2": a}, value)


def clamp(b, sig, hi, lo):
    return add(b, Pt.BAT54S(), {"1": lo, "2": hi, "3": sig}, "BAT54S")


# =====================================================================
def sheet_afe():
    s = Sheet("AFE", "afe.kicad_sch", "Cell monitor / protector (BQ76952)", 100)

    b = s.block("Cell sense harness J101",
                "Sense-only harness (microamps). Balancing current uses the separate harness J201 on the "
                "BALANCER_A sheet; both harnesses land on the same cell nodes in the pack. Pin n+1 = tap n "
                "(tap 0 = stack negative). Use a keyed, latching Micro-Fit 3.0 and connect TAP0 first.")
    names = [f"TAP{i}" for i in range(17)] + ["NC"]
    add(b, Pt.MICROFIT(18, names, "CELL SENSE"),
        {str(i + 1): (f"SENSE_TAP{i}" if i < 17 else NC) for i in range(18)}, "43045-1812")

    b = s.block("Cell input filter (TI BQ76952 Fig. 16-2 style)",
                "Rc = 20 R 1206 (0.25 W) also limits the internal passive-balancing current to about 70 mA "
                "per cell. Cc = 220 nF differential, 100 V X7R; VC0 filtered to VSS. Do not reduce Rc below "
                "20 R. Unused cells: short the VC pin to the adjacent one in the generator (16S fixed here).")
    for i in range(17):
        r(b, "20R 1% 1206", f"SENSE_TAP{i}", f"BQ_VC{i}", "R1206")
    c(b, "220nF 100V X7R", "BQ_VC0", "GND", "C0805")
    for i in range(1, 17):
        c(b, "220nF 100V X7R", f"BQ_VC{i}", f"BQ_VC{i - 1}", "C0805")

    b = s.block("BQ76952 battery monitor / protector",
                "External-contactor architecture: on-chip CHG/DSG/PCHG/PDSG drivers unused (left open per "
                "TI Table 16-3). DDSG/DCHG are configured as push-pull REG1 (3.3 V) outputs that report the "
                "protection state and feed the hardware permit AND gates on CONTACTOR_IO. HDQ and CFETOFF "
                "are configured as thermistor inputs (18k pull-up). TS2 is reserved for wake-from-SHUTDOWN.")
    add(b, Pt.BQ76952(), {
        "48": "BQ_VC16", "1": "BQ_VC15", "2": "BQ_VC14", "3": "BQ_VC13", "4": "BQ_VC12", "5": "BQ_VC11",
        "6": "BQ_VC10", "7": "BQ_VC9", "8": "BQ_VC8", "9": "BQ_VC7", "10": "BQ_VC6", "11": "BQ_VC5",
        "12": "BQ_VC4", "13": "BQ_VC3", "14": "BQ_VC2", "15": "BQ_VC1", "16": "BQ_VC0",
        "47": "BQ_BAT", "46": "BQ_CP1", "17": "GND", "18": "BQ_SRP", "20": "BQ_SRN", "19": NC, "44": NC,
        "24": "BQ_REG18", "35": "BQ_REG1", "34": "BQ_REG2", "36": "BQ_REGIN", "37": "BQ_BREG",
        "21": "BQ_TS1", "22": "BQ_TS2", "23": "BQ_TS3", "28": "BQ_TS_HDQ", "29": "BQ_TS_CFETOFF",
        "26": "BQ_SCL", "27": "BQ_SDA", "25": "BQ_ALERT", "30": "BQ_DFETOFF", "31": "BQ_DCHG_RAW",
        "32": "BQ_DDSG_RAW", "33": "BQ_RST_SHUT", "42": "BQ_PACK", "41": "BQ_LD", "38": NC,
        "45": NC, "43": NC, "40": NC, "39": NC}, "BQ76952PFBR", fields={"MPN": "BQ76952PFBR"})

    b = s.block("BQ76952 supply, regulators and pre-regulator",
                "BAT: own diode + 100 R + 1 uF (not shared with the BJT collector diode, per TI). "
                "REG0 pre-regulator: FCX495 NPN (150 V) with its own collector diode, 10 M BREG pull-down, "
                "22 nF on REGIN (TI value - do not enlarge). REG1 = 3.3 V for DDSG/DCHG/ALERT logic levels. "
                "CP1 470 nF to BAT. PACK through 10 k to stack top, LD to VSS through 10 k (no high-side FETs).")
    d(b, "BAV21W 200V", "BQ_BATD", "SENSE_TAP16")
    r(b, "100R 0805", "BQ_BATD", "BQ_BAT", "R0805")
    c(b, "1uF 100V X7R", "BQ_BAT", "GND", "C1206")
    c(b, "470nF 100V X7R", "BQ_CP1", "BQ_BAT", "C0805")
    c(b, "2.2uF 10V X7R", "BQ_REG18", "GND")
    c(b, "1uF 10V X7R", "BQ_REG1", "GND")
    c(b, "1uF 10V X7R", "BQ_REG2", "GND")
    c(b, "22nF 25V X7R", "BQ_REGIN", "GND")
    d(b, "BAV21W 200V", "BQ_QC", "SENSE_TAP16")
    add(b, Pt.NPN_SOT89(), {"1": "BQ_BREG", "2": "BQ_QC", "3": "BQ_REGIN"}, "FCX495TA")
    r(b, "10M 0603", "BQ_BREG", "GND")
    r(b, "10k 0805", "SENSE_TAP16", "BQ_PACK", "R0805")
    r(b, "10k", "BQ_LD", "GND")

    b = s.block("Coulomb counter shunt input J102",
                "Kelvin pair from the external low-side shunt (BAT- side to SRP). 100 R + 100 nF "
                "differential per TI. Shunt value is chosen per customer current class: 100 uOhm for up to "
                "1000 A, 250 uOhm for 400 A, 1 mOhm for 200 A (keep |Vshunt| < 200 mV).")
    add(b, Pt.MICROFIT(2, ["SHUNT_P", "SHUNT_N"], "SHUNT"), {"1": "SHUNT_P", "2": "SHUNT_N"}, "43045-0212")
    r(b, "100R 1%", "SHUNT_P", "BQ_SRP")
    r(b, "100R 1%", "SHUNT_N", "BQ_SRN")
    c(b, "100nF 50V C0G", "BQ_SRP", "BQ_SRN", "C0805")
    c(b, "100nF DNP", "BQ_SRP", "GND", dnp=True)
    c(b, "100nF DNP", "BQ_SRN", "GND", dnp=True)

    b = s.block("Temperature sensor harness J103",
                "Four cell NTCs on the BQ76952 (TS1, TS3, HDQ, CFETOFF; 10 k B3435, internal 18 k pull-up, "
                "filter < 4 nF) and two on the MCU (terminal / ambient). Recommended placement: one NTC per "
                "four cells on the cell surface, plus busbar and ambient.")
    add(b, Pt.MICROFIT(12, ["NTC1", "RTN", "NTC2", "RTN", "NTC3", "RTN", "NTC4", "RTN",
                            "NTC5", "RTN", "NTC6", "RTN"], "NTC"),
        {"1": "BQ_TS1", "2": "GND", "3": "BQ_TS3", "4": "GND", "5": "BQ_TS_HDQ", "6": "GND",
         "7": "BQ_TS_CFETOFF", "8": "GND", "9": "NTC_EXT1", "10": "GND", "11": "NTC_EXT2", "12": "GND"},
        "43045-1212")
    for n in ("BQ_TS1", "BQ_TS3", "BQ_TS_HDQ", "BQ_TS_CFETOFF"):
        c(b, "1nF 50V C0G", n, "GND")

    b = s.block("Host interface and hardware status",
                "I2C 400 kHz with 4.7 k pull-ups to +3V3 (CRC mode enabled in firmware). DDSG/DCHG pass "
                "through 1 k and have 100 k pull-downs so that a BQ76952 in SHUTDOWN, or an unpowered REG1, "
                "reads as 'not permitted'. TS2 is pulled to VSS through a diode by the HMI wake button.")
    r(b, "4.7k", "BQ_SCL", "+3V3")
    r(b, "4.7k", "BQ_SDA", "+3V3")
    r(b, "10k", "BQ_ALERT", "+3V3")
    r(b, "100k", "BQ_DFETOFF", "GND")
    r(b, "100k", "BQ_RST_SHUT", "GND")
    r(b, "1k", "BQ_DDSG_RAW", "BQ_DDSG")
    r(b, "100k", "BQ_DDSG", "GND")
    r(b, "1k", "BQ_DCHG_RAW", "BQ_DCHG")
    r(b, "100k", "BQ_DCHG", "GND")
    d(b, "BAT54HT1G", "HMI_WAKE_N", "BQ_TS2", "SOD323", "DS")
    for n in ("BQ_VC16", "BQ_VC8", "BQ_VC0"):
        add(b, Pt.TP(), {"1": n}, "TP")
    return s


# =====================================================================
def _ltc_device(s, k, cells, vneg, sectop, chain_in, chain_out, top, bottom, boost_next):
    """One LTC3300-1 and its channels. cells: list of (channel_no, cell_index) active."""
    U = f"B{k}"
    vreg = f"{U}_VREG"
    b = s.block(f"LTC3300-1 #{k} (cells {cells[0][1]}-{cells[-1][1]})",
                f"V- = {vneg}. Secondary windings return to {sectop}. "
                + ("Bottom device: VMODE=VREG (voltage-mode SPI from the MCU through SN74LV1T125 buffers "
                   "powered from VREG, because V_IH = VREG-0.5 V). " if bottom else
                   "Upper device: VMODE=V-, current-mode daisy-chain from the device below. ")
                + ("Top device: TOS=VREG, boost supply from C6 via Schottky + 6.8 R + 100 nF flying cap. "
                   if top else f"BOOST+ to the next cell up ({boost_next}), BOOST tied to V-. ")
                + ("Channels 1-2 unused (4-cell device): C1/C2 shorted to V- as the datasheet requires, "
                   "I1P/I2P/I1S/I2S tied to V- so their comparators see 0 V, G1x/G2x left open; firmware never "
                   "commands these channels (CRC still covers their bits). " if top else "")
                + "CTRL=V- (one transformer per cell). RTONP 20 k (7.2 us), RTONS 15 k (1.2 us). "
                  "WDT pulled to VREG with 1 M so the internal 1.2V/RTONS sink still asserts during balancing.")
    cmap = {}
    act = {ch for ch, _ in cells}
    for ch in range(1, 7):
        if ch in act:
            ci = dict(cells)[ch]
            cmap[ch] = f"BAL_T{ci}"
        else:
            cmap[ch] = vneg
    conns = {"39": cmap[6], "36": cmap[5], "33": cmap[4], "30": cmap[3], "27": cmap[2], "24": cmap[1],
             "21": vneg, "49": vneg,
             "16": chain_in[0], "17": chain_in[1], "18": chain_in[2],
             "19": "LTC_MISO" if bottom else NC,
             "45": chain_out[0] if not top else NC, "44": chain_out[1] if not top else NC,
             "43": chain_out[2] if not top else NC,
             "46": vreg if bottom else vneg, "47": vreg if top else vneg, "15": vneg,
             "42": vreg if top else vneg,
             "40": f"{U}_BSTP" if top else boost_next, "41": f"{U}_BSTM" if top else NC,
             "48": vreg, "14": f"{U}_RTONP", "13": f"{U}_RTONS", "20": f"{U}_WDT"}
    gp = {6: ("38", "37"), 5: ("35", "34"), 4: ("32", "31"), 3: ("29", "28"), 2: ("26", "25"), 1: ("23", "22")}
    gs = {6: ("1", "2"), 5: ("3", "4"), 4: ("5", "6"), 3: ("7", "8"), 2: ("9", "10"), 1: ("11", "12")}
    for ch in range(1, 7):
        if ch in act:
            conns[gp[ch][0]] = f"{U}_G{ch}P"
            conns[gp[ch][1]] = f"{U}_I{ch}P"
            conns[gs[ch][0]] = f"{U}_G{ch}S"
            conns[gs[ch][1]] = f"{U}_I{ch}S"
        else:
            conns[gp[ch][0]] = NC
            conns[gp[ch][1]] = vneg
            conns[gs[ch][0]] = NC
            conns[gs[ch][1]] = vneg
    add(b, Pt.LTC3300_1(), conns, "LTC3300ILXE-1#PBF", fields={"MPN": "LTC3300ILXE-1#PBF"})
    c(b, "10uF 10V X7R", vreg, vneg, "C0805")
    c(b, "100nF 10V X7R", vreg, vneg)
    r(b, "20.0k 1%", f"{U}_RTONP", vneg)
    r(b, "15.0k 1%", f"{U}_RTONS", vneg)
    r(b, "1M", f"{U}_WDT", vreg)
    if top:
        d(b, "BAT54HT1G", f"{U}_BSTD", cmap[6], "SOD323", "DS")
        r(b, "6.8R", f"{U}_BSTD", f"{U}_BSTP")
        c(b, "100nF 10V X7R", f"{U}_BSTP", f"{U}_BSTM")
    if bottom:
        r(b, "10k", f"{U}_WDT", "LTC_WDT")
        r(b, "10k", "LTC_MISO", "+3V3")
        for n_in, n_out in (("LTC_CS_N", chain_in[0]), ("LTC_SCK", chain_in[1]), ("LTC_MOSI", chain_in[2])):
            add(b, Pt.BUF1T125(), {"2": n_in, "1": "GND", "3": "GND", "5": vreg, "4": n_out}, "SN74LV1T125DBVR")
            c(b, "100nF", vreg, "GND")
        r(b, "100k", "LTC_CS_N", "+3V3")

    for ch, ci in cells:
        cell_p = f"BAL_T{ci}"
        cell_n = f"BAL_T{ci - 1}" if ci > 1 else "GND"
        b = s.block(f"Channel {ch} - cell {ci}",
                    None if ch != cells[0][0] else
                    "Primary: cell+ -> N1 dot (pads 1,2) -> N1 (9,10) -> drain; source -> 25 mOhm -> cell-. "
                    "Secondary: N2 dot (4,5) -> drain; N2 (6,7) -> secondary stack top. 25 mOhm sets 2 A peak "
                    "(50 mV / Rsense). Snubbers 330 R + 100 pF are DNP until ringing is measured. "
                    "Polarity decision: dots on pads 1/2 and 4/5 (both windings start on the pad-1 side of the "
                    "EP13 bobbin). First-article check: with the LTC3300 idle, pulse 1 V into pads 1-9 and confirm "
                    "pad 4 swings positive w.r.t. pad 6.")
        add(b, Pt.WE_750312504(), {"1": cell_p, "2": cell_p, "9": f"{U}_PD{ch}", "10": f"{U}_PD{ch}",
                                   "4": f"{U}_SD{ch}", "5": f"{U}_SD{ch}", "6": sectop, "7": sectop},
            "750312504")
        add(b, Pt.NMOS_PPAK(), {"4": f"{U}_G{ch}P", "1": f"{U}_I{ch}P", "2": f"{U}_I{ch}P", "3": f"{U}_I{ch}P",
                                "5": f"{U}_PD{ch}"}, "SiS892DN")
        r(b, "25mR 1% 1206", f"{U}_I{ch}P", cell_n, "R1206")
        add(b, Pt.NMOS_PPAK(), {"4": f"{U}_G{ch}S", "1": f"{U}_I{ch}S", "2": f"{U}_I{ch}S", "3": f"{U}_I{ch}S",
                                "5": f"{U}_SD{ch}"}, "SiS892DN")
        r(b, "25mR 1% 1206", f"{U}_I{ch}S", vneg, "R1206")
        c(b, "47uF 10V X5R", cell_p, cell_n, "C1210")
        r(b, "330R DNP", cell_p, f"{U}_PSN{ch}", dnp=True)
        c(b, "100pF 100V DNP", f"{U}_PSN{ch}", f"{U}_PD{ch}", dnp=True)
        r(b, "330R DNP", sectop, f"{U}_SSN{ch}", dnp=True)
        c(b, "100pF 100V DNP", f"{U}_SSN{ch}", f"{U}_SD{ch}", dnp=True)


def sheet_bal_a():
    s = Sheet("BALANCER_A", "balancer_a.kicad_sch", "Active balancer A - harness, fuses, LTC3300-1 #1 (cells 1-6)", 200)
    b = s.block("Balance harness J201 and tap fuses",
                "Separate high-current harness (Micro-Fit 3.0, 18 AWG). Each tap is fused at the board edge "
                "with a 125 VDC NANO2 fuse so a pinched harness cannot short a cell through the board. Tap 0 "
                "(stack negative) returns through the power connector J501 GND pins. Pins 17/18 = spare.")
    add(b, Pt.MICROFIT(18, [f"TAP{i}" for i in range(1, 17)] + ["NC", "NC"], "BALANCE"),
        {str(i): (f"BAL_TAP{i}" if i <= 16 else NC) for i in range(1, 19)}, "43045-1812")
    for i in range(1, 17):
        add(b, Pt.F(), {"1": f"BAL_TAP{i}", "2": f"BAL_T{i}"}, "4A 125VDC 0451004")
    _ltc_device(s, 1, [(i, i) for i in range(1, 7)], "GND", "BAL_T12",
                ("B1_CSBI", "B1_SCKI", "B1_SDI"), ("CH1_CSB", "CH1_SCK", "CH1_SD"),
                top=False, bottom=True, boost_next="BAL_T7")
    return s


def sheet_bal_b():
    s = Sheet("BALANCER_B", "balancer_b.kicad_sch", "Active balancer B - LTC3300-1 #2 (cells 7-12)", 300)
    _ltc_device(s, 2, [(i, i + 6) for i in range(1, 7)], "BAL_T6", "BAL_T16",
                ("CH1_CSB", "CH1_SCK", "CH1_SD"), ("CH2_CSB", "CH2_SCK", "CH2_SD"),
                top=False, bottom=False, boost_next="BAL_T13")
    return s


def sheet_bal_c():
    s = Sheet("BALANCER_C", "balancer_c.kicad_sch", "Active balancer C - LTC3300-1 #3 (cells 13-16, top)", 400)
    _ltc_device(s, 3, [(i, i + 10) for i in range(3, 7)], "BAL_T12", "BAL_T16",
                ("CH2_CSB", "CH2_SCK", "CH2_SD"), (None, None, None),
                top=True, bottom=False, boost_next=None)
    return s


# =====================================================================
def sheet_power():
    s = Sheet("POWER", "power.kicad_sch", "Pack-powered supplies (40-60 V in, 5 V and 3.3 V out)", 500)
    b = s.block("Pack power input J501",
                "The BMS core is powered from the pack it protects (works with no 12 V present, as in ESS "
                "and during charging). 1 A 125 VDC fuse, 100 V Schottky reverse protection, SMBJ64A clamp "
                "(stand-off 64 V > 58.4 V full 16S LFP). The J501 GND pins also carry the balance return of "
                "cell 1 (tap 0), so use two pins of 18 AWG.")
    add(b, Pt.MICROFIT(4, ["BAT+", "BAT+", "BAT-", "BAT-"], "PACK PWR"),
        {"1": "PACK_IN", "2": "PACK_IN", "3": "GND", "4": "GND"}, "43045-0412")
    add(b, Pt.F(), {"1": "PACK_IN", "2": "PACK_F"}, "1A 125VDC 0451001")
    d(b, "STPS1H100A", "VPACK", "PACK_F", "SMA", "DS")
    d(b, "SMBJ64A", "VPACK", "GND", "SMB", "TVS")
    add(b, Pt.CP(), {"1": "VPACK", "2": "GND"}, "47uF 100V")
    c(b, "2.2uF 100V X7R", "VPACK", "GND", "C1210")
    c(b, "2.2uF 100V X7R", "VPACK", "GND", "C1210")
    r(b, "1M 1%", "VPACK", "PWR_EN", "R0805")
    r(b, "52.3k 1%", "PWR_EN", "GND")
    c(b, "10nF", "PWR_EN", "GND")
    r(b, "1M 1% 1206", "PACK_F", "STACK_DIV", "R1206")
    r(b, "51k 1%", "STACK_DIV", "GND")
    add(b, Pt.TP(), {"1": "VPACK"}, "TP")

    for name, out, ron, lval, rfb2, ra, cout_v, ref in (
            ("5 V rail (LM5164-Q1, 300 kHz)", "+5V", "41.2k 1%", "39uH SRN6045TA-390M", "31.6k 1%", "470k", "16V", "5"),
            ("3.3 V rail (LM5164-Q1, 300 kHz)", "+3V3", "27.4k 1%", "22uH SRN6045TA-220M", "57.6k 1%", "330k", "10V", "3")):
        b = s.block(name, "UVLO on at 30 V / off at 28 V (1 M / 52.3 k, shared). Type-3 ripple injection "
                          "(RA from SW, CA to VOUT, CB to FB). tON(min) margin checked at 100 V input. "
                          "PGOOD to the MCU for supply supervision." if ref == "5" else None)
        u = f"P{ref}"
        add(b, Pt.LM5164(), {"2": "VPACK", "3": "PWR_EN", "4": f"{u}_RON", "1": "GND", "9": "GND",
                             "7": f"{u}_BST", "8": f"{u}_SW", "5": f"{u}_FB", "6": f"PG_{'5V' if ref == '5' else '3V3'}"},
            "LM5164QDDARQ1", fields={"MPN": "LM5164QDDARQ1"})
        c(b, "2.2uF 100V X7R", "VPACK", "GND", "C1210")
        r(b, ron, f"{u}_RON", "GND")
        c(b, "2.2nF 50V X7R", f"{u}_BST", f"{u}_SW")
        add(b, Pt.L(), {"1": f"{u}_SW", "2": out}, lval)
        r(b, "100k 1%", out, f"{u}_FB")
        r(b, rfb2, f"{u}_FB", "GND")
        r(b, ra, f"{u}_SW", f"{u}_RAMP")
        c(b, "1.5nF 50V X7R", f"{u}_RAMP", out)
        c(b, "270pF 50V C0G", f"{u}_RAMP", f"{u}_FB")
        c(b, f"22uF {cout_v} X7R", out, "GND", "C1210")
        c(b, f"22uF {cout_v} X7R", out, "GND", "C1210")
        r(b, "100k", f"PG_{'5V' if ref == '5' else '3V3'}", "+3V3")
        add(b, Pt.TP(), {"1": out}, "TP")

    b = s.block("Analog supply", "+3V3A for VDDA/VREF+ and NTC dividers: 600 R @ 100 MHz bead plus 1 uF + 100 nF.")
    add(b, Pt.FB(), {"1": "+3V3", "2": "+3V3A"}, "600R@100MHz")
    c(b, "1uF", "+3V3A", "GND")
    c(b, "100nF", "+3V3A", "GND")
    add(b, Pt.TP(), {"1": "GND"}, "TP")
    for i in range(4):
        add(b, Pt.MH(), {}, "M3 NPTH")
    return s


# =====================================================================
MCU_PINS = {
    "20": "STACK_ADC", "21": "LINK_ADC", "22": "HALL1_ADC", "25": "HALL2_ADC", "26": "LTC_CS_N",
    "27": "LTC_SCK", "28": "LTC_MISO", "29": "LTC_MOSI", "69": "LTC_WDT", "70": "USB_PIN_EN",
    "71": "PG_5V", "72": "USB_DM", "73": "USB_DP", "76": "SWDIO", "77": "SWCLK", "78": "PG_3V3",
    "32": "NTC_BOARD_ADC", "33": "NTC_EXT1_ADC", "34": "BQ_RST_SHUT", "90": "SWO", "91": "BQ_DFETOFF",
    "92": "BQ_ALERT", "93": "BQ_DDSG", "94": "BQ_DCHG", "95": "MCU_BOOT0", "96": "PERMIT_MAIN",
    "47": "WD_WDI", "50": "NTC_EXT2_ADC", "51": "CAN2_RXD", "52": "CAN2_TXD", "53": "PERMIT_CHG",
    "54": "HMI_WAKE_R", "15": "RF_EN", "16": "RF_BOOT", "17": "ADDR0", "18": "ADDR1", "30": "DBG_TX",
    "31": "DBG_RX", "65": "CAN2_STB", "66": "CAN2_EN", "67": "BQ_SCL", "68": "BQ_SDA", "79": "MEM_SCK",
    "80": "MEM_MISO", "81": "MEM_MOSI", "7": "CAN1_EN", "8": "OSC32_IN", "9": "OSC32_OUT",
    "82": "CAN1_RXD", "83": "CAN1_TXD", "84": "FLASH_CS_N", "85": "FRAM_CS_N", "86": "RS485_DE",
    "87": "RS485_TXD", "88": "RS485_RXD", "89": "CAN1_TERM", "55": "RF_TXD", "56": "RF_RXD",
    "57": "CAN2_TERM", "58": "CAN1_STB", "59": "HMI_LED1_D", "60": "HMI_LED2_D", "61": "HMI_LED3_D",
    "62": "HMI_LED4_D", "97": "HMI_LED5_D", "98": "ADDR3", "1": "REQ1", "2": "REQ2", "3": "REQ3",
    "4": "REQ4", "5": "HSD_DEN", "38": "FB1", "39": "FB2", "40": "FB3", "41": "DIN1",
    "42": "LED_RUN_D", "43": "LED_FAULT_D", "44": "LED_COMM_D", "45": "DIN2", "46": "HSD_FAULT_N",
    "12": "OSC_IN", "13": "OSC_OUT", "19": "DRY1_D", "10": "DRY2_D", "11": "ADDR2", "14": "MCU_NRST",
    # power
    "24": "+3V3", "49": "+3V3", "64": "+3V3", "75": "+3V3", "100": "+3V3", "6": "+3V3",
    "37": "+3V3A", "36": "+3V3A", "23": "GND", "48": "GND", "63": "GND", "74": "GND", "99": "GND", "35": "GND",
}


def sheet_mcu():
    s = Sheet("MCU", "mcu.kicad_sch", "Controller (STM32G474VET3), memory, HMI, watchdog", 600)
    b = s.block("STM32G474VET3 (LQFP-100, -40..125 C)",
                "3x FDCAN (CAN1 vehicle, CAN2 inverter/charger, FDCAN3 free), USB FS device through the "
                "ADuM4160 isolator, I2C3 to BQ76952, SPI1 to the LTC3300 chain, SPI3 to flash + FRAM, "
                "USART2 RS-485 with hardware DE, USART3 wireless module, USART1 debug. Pin map is in "
                "design.py MCU_PINS; strapping: BOOT0 (PB8) pulled low, nBOOT0 option byte recommended.")
    add(b, Pt.STM32G474VET(), dict(MCU_PINS), "STM32G474VET3", fields={"MPN": "STM32G474VET3"})

    b = s.block("Decoupling and reference",
                "One 100 nF per VDD pin + 4.7 uF bulk. VREF+ tied to VDDA (+3V3A); firmware may instead "
                "enable VREFBUF only after cutting this tie (DNP option not fitted).")
    for _ in range(5):
        c(b, "100nF", "+3V3", "GND", "C0402")
    c(b, "4.7uF 10V", "+3V3", "GND", "C0805")
    c(b, "100nF", "+3V3A", "GND", "C0402")
    c(b, "1uF", "+3V3A", "GND")

    b = s.block("Clocks", "8 MHz HSE crystal (required for CAN FD bit timing), 32.768 kHz LSE for the RTC "
                          "used to time-stamp the event log. Load caps for CL = 8 pF / 6 pF crystals.")
    add(b, Pt.XTAL4(), {"1": "OSC_IN", "3": "OSC_OUT", "2": "GND", "4": "GND"}, "8MHz 3225 CL=8pF")
    c(b, "12pF C0G", "OSC_IN", "GND", "C0402")
    c(b, "12pF C0G", "OSC_OUT", "GND", "C0402")
    add(b, Pt.XTAL2(), {"1": "OSC32_IN", "2": "OSC32_OUT"}, "32.768kHz CL=6pF")
    c(b, "10pF C0G", "OSC32_IN", "GND", "C0402")
    c(b, "10pF C0G", "OSC32_OUT", "GND", "C0402")

    b = s.block("Reset, boot and external watchdog",
                "TPS3823-33: 1.6 s watchdog + 2.93 V supervisor. Its push-pull RESET drives the permit AND "
                "gates directly (removes contactor permit on firmware hang) and pulls NRST through a Schottky "
                "so the MCU's own reset source still works (NRST is open-drain).")
    add(b, Pt.TPS3823(), {"5": "+3V3", "4": "WD_WDI", "3": "+3V3", "2": "GND", "1": "WD_RST_N"},
        "TPS3823-33QDBVRQ1")
    c(b, "100nF", "+3V3", "GND")
    d(b, "BAT54HT1G", "WD_RST_N", "MCU_NRST", "SOD323", "DS")
    c(b, "100nF", "MCU_NRST", "GND")
    add(b, Pt.BUTTON(), {"1": "MCU_NRST", "2": "GND"}, "RESET")
    r(b, "10k", "MCU_BOOT0", "GND")
    r(b, "100k", "WD_RST_N", "+3V3")

    b = s.block("Debug connectors", "J601 = 10-pin Cortex debug (SWD + SWO). J602 = 3.3 V UART console.")
    add(b, Pt.HEADER(10, ["VTREF", "SWDIO", "GND", "SWCLK", "GND", "SWO", "KEY", "NC", "GNDDET", "~RESET"],
                     "SWD", "Connector_PinHeader_1.27mm:PinHeader_2x05_P1.27mm_Vertical_SMD"),
        {"1": "+3V3", "2": "SWDIO", "3": "GND", "4": "SWCLK", "5": "GND", "6": "SWO", "7": NC, "8": NC,
         "9": "GND", "10": "MCU_NRST"}, "FTSH-105-01-L-DV-K")
    add(b, Pt.HEADER(4, ["GND", "TX", "RX", "3V3"], "UART",
                     "Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical"),
        {"1": "GND", "2": "DBG_TX", "3": "DBG_RX", "4": "+3V3"}, "DEBUG UART")

    b = s.block("Non-volatile memory",
                "FRAM for SOC/SOH, coulomb counters and fault counters (no wear-out); 128 Mbit NOR flash for "
                "the time-stamped event and history log required by AIS-156 / IEC 62619 style reporting.")
    add(b, Pt.W25Q128(), {"8": "+3V3", "1": "FLASH_CS_N", "6": "MEM_SCK", "5": "MEM_MOSI", "2": "MEM_MISO",
                          "4": "GND", "3": "FLASH_WP", "7": "FLASH_HOLD"}, "W25Q128JVSIQ")
    add(b, Pt.MB85RS2MT(), {"8": "+3V3", "1": "FRAM_CS_N", "6": "MEM_SCK", "5": "MEM_MOSI", "2": "MEM_MISO",
                            "4": "GND", "3": "FRAM_WP", "7": "FRAM_HOLD"}, "MB85RS2MTAPNF")
    c(b, "100nF", "+3V3", "GND")
    c(b, "100nF", "+3V3", "GND")
    for n in ("FLASH_CS_N", "FRAM_CS_N", "FLASH_WP", "FLASH_HOLD", "FRAM_WP", "FRAM_HOLD"):
        r(b, "10k", n, "+3V3")

    b = s.block("Analog front-ends for MCU ADC",
                "Every ADC input: 1 k series + 10 nF + BAT54S clamp to +3V3A/GND. STACK_DIV is an independent "
                "stack voltage measurement (diverse from the BQ76952) for plausibility checks; LINK_DIV is "
                "the load-side DC-link voltage used to end precharge.")
    for src, dst in (("STACK_DIV", "STACK_ADC"), ("LINK_DIV", "LINK_ADC"), ("HALL1_DIV", "HALL1_ADC"),
                     ("HALL2_DIV", "HALL2_ADC"), ("NTC_EXT1", "NTC_EXT1_ADC"), ("NTC_EXT2", "NTC_EXT2_ADC"),
                     ("NTC_BOARD", "NTC_BOARD_ADC")):
        r(b, "1k", src, dst)
        c(b, "10nF", dst, "GND")
        clamp(b, dst, "+3V3A", "GND")
    for n in ("NTC_EXT1", "NTC_EXT2", "NTC_BOARD"):
        r(b, "10k 0.1%", "+3V3A", n)
    add(b, Pt.NTC(), {"1": "NTC_BOARD", "2": "GND"}, "10k B3435 NCP18XH103")

    b = s.block("Status LEDs, address switch, HMI connector",
                "J603 drives an optional front panel (4 SOC LEDs + alarm LED + wake button). The wake button "
                "also wakes the BQ76952 from SHUTDOWN through TS2. DIP switch sets the pack address for "
                "parallel ESS packs (0-15).")
    for led in ("LED_RUN", "LED_FAULT", "LED_COMM"):
        r(b, "1k", f"{led}_D", f"{led}_A")
        d(b, {"LED_RUN": "Green", "LED_FAULT": "Red", "LED_COMM": "Yellow"}[led], "GND", f"{led}_A", kind="LED")
    for i in range(1, 6):
        r(b, "470R", f"HMI_LED{i}_D", f"HMI_LED{i}")
    add(b, Pt.MICROFIT(10, ["3V3", "GND", "LED1", "LED2", "LED3", "LED4", "LED5", "WAKE_N", "GND", "GND"], "HMI"),
        {"1": "+3V3", "2": "GND", "3": "HMI_LED1", "4": "HMI_LED2", "5": "HMI_LED3", "6": "HMI_LED4",
         "7": "HMI_LED5", "8": "HMI_WAKE_N", "9": "GND", "10": "GND"}, "43045-1012")
    r(b, "10k", "HMI_WAKE_N", "+3V3")
    r(b, "1k", "HMI_WAKE_N", "HMI_WAKE_R")
    c(b, "10nF", "HMI_WAKE_N", "GND")
    add(b, Pt.DIP4(), {"1": "ADDR0", "2": "ADDR1", "3": "ADDR2", "4": "ADDR3",
                       "8": "GND", "7": "GND", "6": "GND", "5": "GND"}, "DIP4 address")
    for i in range(4):
        r(b, "10k", f"ADDR{i}", "+3V3")

    b = s.block("Wireless module header J604 (optional plug-in)",
                "Decision: Bluetooth/Wi-Fi is a separate plug-in module (e.g. ESP32-C3-MINI board) on a "
                "UART, not on the main board. Keeps radio certification (WPC/FCC/CE) off the BMS, lets "
                "automotive customers omit it, and lets ESS customers add app connectivity. EN defaults off.")
    add(b, Pt.HEADER(8, ["3V3", "GND", "TXD", "RXD", "EN", "BOOT", "5V", "GND"], "RF",
                     "Connector_PinHeader_2.54mm:PinHeader_1x08_P2.54mm_Vertical"),
        {"1": "+3V3", "2": "GND", "3": "RF_TXD", "4": "RF_RXD", "5": "RF_EN", "6": "RF_BOOT", "7": "+5V",
         "8": "GND"}, "WIRELESS")
    r(b, "100k", "RF_EN", "GND")
    r(b, "10k", "RF_BOOT", "+3V3")
    r(b, "100k", "USB_PIN_EN", "GND")
    return s


# =====================================================================
def _can(s, k, conn_on_rj45):
    b = s.block(f"CAN{k} - isolated CAN FD (ISOW1044, integrated DC-DC)",
                ("Vehicle / VCU CAN. " if k == 1 else "Inverter / charger CAN on the RJ45. ")
                + "5 kVrms isolation, own isolated supply. Software-switchable 120 R termination through a "
                  "photoMOS driven by the ISOW1044 GPIO channel (OUT). STB pulled high: transceiver stays in "
                  "standby until firmware is ready. 4 mm keep-out around VISOOUT/GND2 per TI layout guide.")
    n = f"CAN{k}"
    add(b, Pt.ISOW1044(), {"1": "+3V3", "9": "+5V", "3": f"{n}_TXD", "5": f"{n}_RXD", "4": f"{n}_STB",
                           "8": f"{n}_EN_R", "2": f"{n}_TERM", "6": "GND", "10": "GND", "7": NC,
                           "12": f"{n}_VISO", "13": f"{n}_VISO", "20": f"{n}_VISO", "19": f"{n}_H",
                           "18": f"{n}_L", "14": f"{n}_TERM_ISO", "11": f"GND_{n}", "15": f"GND_{n}",
                           "16": f"GND_{n}", "17": f"GND_{n}"}, "ISOW1044DFMR", fields={"MPN": "ISOW1044DFMR"})
    r(b, "10k", f"{n}_STB", "+3V3")
    r(b, "1k", f"{n}_EN", f"{n}_EN_R")
    c(b, "10nF", "+5V", "GND", "C0402")
    c(b, "22uF 10V", "+5V", "GND", "C1206")
    c(b, "100nF", "+3V3", "GND")
    c(b, "10nF", f"{n}_VISO", f"GND_{n}", "C0402")
    c(b, "22uF 10V", f"{n}_VISO", f"GND_{n}", "C1206")
    c(b, "100nF", f"{n}_VISO", f"GND_{n}")
    r(b, "1k", f"{n}_TERM_ISO", f"{n}_TLED")
    add(b, Pt.CPC1017N(), {"1": f"{n}_TLED", "2": f"GND_{n}", "4": f"{n}_TA", "3": f"{n}_L"}, "CPC1017NTR")
    r(b, "120R 1% 1206", f"{n}_H", f"{n}_TA", "R1206")
    add(b, Pt.NUP2105L(), {"1": f"{n}_L", "2": f"{n}_H", "3": f"GND_{n}"}, "SZNUP2105LT1G")
    if not conn_on_rj45:
        add(b, Pt.MICROFIT(4, ["CANH", "CANL", "CAN_GND", "SHIELD"], "CAN1"),
            {"1": f"{n}_H", "2": f"{n}_L", "3": f"GND_{n}", "4": f"{n}_SHLD"}, "43045-0412")
        r(b, "1M 1206", f"{n}_SHLD", f"GND_{n}", "R1206")
        c(b, "4.7nF 2kV", f"{n}_SHLD", f"GND_{n}", "C1812")


def sheet_comms():
    s = Sheet("COMMS", "comms.kicad_sch", "Isolated communications: 2x CAN FD, RS-485, USB", 700)
    _can(s, 1, False)
    _can(s, 2, True)

    b = s.block("RS-485 - isolated (ADM2587E, isoPower)",
                "Half duplex (A=Y, B=Z), hardware DE from USART2 (RE tied to DE). 120 R termination by solder "
                "jumper, fail-safe bias DNP, SM712 asymmetric TVS. Used for inverter protocols, parallel-pack "
                "link and PC tools.")
    add(b, Pt.ADM2587E(), {"2": "+3V3", "8": "+3V3", "7": "RS485_TXD", "4": "RS485_RXD", "6": "RS485_DE",
                           "5": "RS485_DE", "1": "GND", "3": "GND", "9": "GND", "10": "GND",
                           "12": "RS485_VISO", "19": "RS485_VISO", "18": "RS485_A", "13": "RS485_A",
                           "17": "RS485_B", "15": "RS485_B", "11": "GND_485", "14": "GND_485",
                           "16": "GND_485", "20": "GND_485"}, "ADM2587EBRWZ", fields={"MPN": "ADM2587EBRWZ"})
    c(b, "10uF 10V", "+3V3", "GND", "C0805")
    c(b, "100nF", "+3V3", "GND")
    c(b, "100nF", "+3V3", "GND")
    c(b, "10uF 10V", "RS485_VISO", "GND_485", "C0805")
    c(b, "100nF", "RS485_VISO", "GND_485")
    r(b, "10k", "RS485_RXD", "+3V3")
    r(b, "120R 1% 1206", "RS485_A", "RS485_TA", "R1206")
    add(b, Pt.SJ(), {"1": "RS485_TA", "2": "RS485_B"}, "TERM 485")
    r(b, "680R DNP", "RS485_VISO", "RS485_A", dnp=True)
    r(b, "680R DNP", "RS485_B", "GND_485", dnp=True)
    add(b, Pt.SM712(), {"1": "RS485_A", "2": "RS485_B", "3": "GND_485"}, "SM712.TCT")

    b = s.block("Inverter / parallel-pack port J703 (RJ45)",
                "Carries CAN2 and RS-485, each in its own isolation domain. RS-485 is present on both 1/2 and "
                "7/8 so the common inverter pin-outs work without a custom cable; CAN on 4/5. Confirm the "
                "target inverter's pin-out (Pylontech-compatible protocol in firmware).")
    add(b, Pt.RJ45(["RS485_B", "RS485_A", "GND_485", "CANH", "CANL", "GND_CAN", "RS485_B", "RS485_A"]),
        {"1": "RS485_B", "2": "RS485_A", "3": "GND_485", "4": "CAN2_H", "5": "CAN2_L", "6": "GND_CAN2",
         "7": "RS485_B", "8": "RS485_A"}, "RJ45 54602-908")

    b = s.block("USB service port - galvanically isolated (fixes the old non-isolated USB)",
                "ADuM4160 (5 kVrms) between the USB-C connector and the MCU: a grounded laptop can now be "
                "connected while the pack is live. USB side is powered from the host VBUS; MCU side from +5V. "
                "Full speed (SPU/SPD high), 24 R series on both sides, enumeration controlled by MCU (PIN). "
                "USB-C sink: 5.1 k on CC1/CC2.")
    add(b, Pt.USB_C(), {"A4": "USB_VBUS", "A9": "USB_VBUS", "B4": "USB_VBUS", "B9": "USB_VBUS",
                        "A6": "USB_CDP", "B6": "USB_CDP", "A7": "USB_CDM", "B7": "USB_CDM",
                        "A5": "USB_CC1", "B5": "USB_CC2", "A1": "GND_USB", "A12": "GND_USB", "B1": "GND_USB",
                        "B12": "GND_USB", "A8": NC, "B8": NC, "S1": "USB_SHLD"}, "USB4105-GF-A")
    r(b, "5.1k", "USB_CC1", "GND_USB")
    r(b, "5.1k", "USB_CC2", "GND_USB")
    r(b, "1M 1206", "USB_SHLD", "GND_USB", "R1206")
    c(b, "4.7nF 2kV", "USB_SHLD", "GND_USB", "C1812")
    add(b, Pt.USBLC6(), {"1": "USB_CDP", "6": "USB_CDP", "3": "USB_CDM", "4": "USB_CDM", "5": "USB_VBUS",
                         "2": "GND_USB"}, "USBLC6-2SC6")
    add(b, Pt.FB(), {"1": "USB_VBUS", "2": "USB_VBUS_F"}, "600R@100MHz 1A")
    c(b, "4.7uF 10V", "USB_VBUS_F", "GND_USB", "C0805")
    c(b, "100nF", "USB_VBUS_F", "GND_USB")
    r(b, "24R 1%", "USB_CDP", "USB_UDP")
    r(b, "24R 1%", "USB_CDM", "USB_UDM")
    add(b, Pt.ADUM4160(), {"1": "USB_VBUS_F", "3": "USB_VDD1", "7": "USB_UDP", "6": "USB_UDM",
                           "4": "USB_VDD1", "5": "USB_VDD1", "2": "GND_USB", "8": "GND_USB",
                           "16": "+5V", "14": "USB_VDD2", "10": "USB_DDP", "11": "USB_DDM",
                           "12": "USB_PIN_EN", "13": "USB_VDD2", "9": "GND", "15": "GND"},
        "ADuM4160BRWZ", fields={"MPN": "ADuM4160BRWZ"})
    c(b, "1uF", "USB_VDD1", "GND_USB")
    c(b, "100nF", "+5V", "GND")
    c(b, "1uF", "USB_VDD2", "GND")
    r(b, "24R 1%", "USB_DDP", "USB_DP")
    r(b, "24R 1%", "USB_DDM", "USB_DM")
    return s


# =====================================================================
def sheet_io():
    s = Sheet("CONTACTOR_IO", "contactor_io.kicad_sch",
              "Hardware permit, isolated contactor drivers, vehicle I/O, DC-link and Hall inputs", 800)
    b = s.block("Hardware permit (pack side, independent of firmware)",
                "PERMIT_MAIN = DDSG AND watchdog-OK AND OPT. OPT is pulled high by default; fit the 0 R "
                "(DNP) and remove the 10 k to also require DCHG (charge-fault opens the main contactors). "
                "PERMIT_CHG = DCHG AND watchdog-OK for a separate charge contactor. Every enable = MCU request "
                "AND permit, so neither firmware alone nor a stuck GPIO can close a contactor. 100 k "
                "pull-downs hold requests low during reset/boot.")
    add(b, Pt.AND3(), {"1": "BQ_DDSG", "3": "WD_RST_N", "6": "PERMIT_OPT", "2": "GND", "5": "+3V3",
                       "4": "PERMIT_MAIN"}, "SN74LVC1G11DCKR")
    r(b, "10k", "PERMIT_OPT", "+3V3")
    r(b, "0R DNP", "BQ_DCHG", "PERMIT_OPT", dnp=True)
    add(b, Pt.AND2(), {"1": "BQ_DCHG", "2": "WD_RST_N", "3": "GND", "5": "+3V3", "4": "PERMIT_CHG"},
        "SN74LVC1G08QDCKRQ1")
    for k in range(1, 5):
        perm = "PERMIT_CHG" if k == 4 else "PERMIT_MAIN"
        add(b, Pt.AND2(), {"1": f"REQ{k}", "2": perm, "3": "GND", "5": "+3V3", "4": f"EN{k}"},
            "SN74LVC1G08QDCKRQ1")
        r(b, "100k", f"REQ{k}", "GND")
    for _ in range(6):
        c(b, "100nF", "+3V3", "GND", "C0402")

    b = s.block("Digital isolation to the vehicle domain (2x ISO7763F, 5 kVrms, fail-safe LOW)",
                "The whole vehicle side (12 V aux, coil drivers, feedback and key inputs) is galvanically "
                "isolated from the pack-referenced BMS core. Outputs default LOW when the pack side is "
                "unpowered, so all coils de-energise.")
    add(b, Pt.ISO7763F(), {"1": "+3V3", "2": "EN1", "3": "EN2", "4": "EN3", "5": "FB1", "6": "FB2", "7": "FB3",
                           "8": "GND", "16": "+5V_VEH", "15": "VEH_EN1", "14": "VEH_EN2", "13": "VEH_EN3",
                           "12": "VEH_FB1", "11": "VEH_FB2", "10": "VEH_FB3", "9": "GND_VEH"}, "ISO7763FDWR")
    add(b, Pt.ISO7763F(), {"1": "+3V3", "2": "EN4", "3": "HSD_DEN", "4": "GND", "5": "DIN1", "6": "DIN2",
                           "7": "HSD_FAULT_N", "8": "GND", "16": "+5V_VEH", "15": "VEH_EN4", "14": "VEH_DEN",
                           "13": NC, "12": "VEH_DIN1", "11": "VEH_DIN2", "10": "VEH_FAULT_N", "9": "GND_VEH"},
        "ISO7763FDWR")
    for _ in range(2):
        c(b, "100nF", "+3V3", "GND")
        c(b, "100nF", "+5V_VEH", "GND_VEH")

    b = s.block("Vehicle power input J801 (12 V aux)",
                "Product decision: 12 V auxiliary systems only (9-16 V operating), which covers 48 V e-2W/3W, "
                "golf-cart/forklift and ESS installations. 24 V vehicles are out of scope for rev A1 (TPS1H200A-Q1 "
                "is 40 V abs max). 5 A NANO2 fuse, SMBJ24CA clamp (38.9 V max clamp < 40 V), LM74700-Q1 ideal "
                "diode with 60 V LFPAK56 FET for reverse battery, LM2936-Q1 5 V for the isolator/input side.")
    add(b, Pt.MICROFIT(10, ["AUX12V", "AUX12V", "GND", "GND", "COIL1", "COIL2", "COIL3", "COIL4", "GND", "GND"],
                       "VEHICLE PWR"),
        {"1": "AUX_IN", "2": "AUX_IN", "3": "GND_VEH", "4": "GND_VEH", "5": "COIL1", "6": "COIL2", "7": "COIL3",
         "8": "COIL4", "9": "GND_VEH", "10": "GND_VEH"}, "43045-1012")
    add(b, Pt.F(), {"1": "AUX_IN", "2": "AUX_F"}, "5A 125VDC 0451005")
    add(b, Pt.TVSbi(), {"1": "AUX_F", "2": "GND_VEH"}, "SMBJ24CA")
    add(b, Pt.LM74700(), {"6": "AUX_F", "3": "AUX_F", "2": "GND_VEH", "4": "+12V_VEH", "5": "VEH_GATE",
                          "1": "VEH_VCAP"}, "LM74700QDBVRQ1")
    c(b, "100nF 25V", "VEH_VCAP", "AUX_F")
    add(b, Pt.NMOS_LFPAK(), {"4": "VEH_GATE", "1": "AUX_F", "2": "AUX_F", "3": "AUX_F", "5": "+12V_VEH"},
        "BUK9Y6R0-60E")
    c(b, "10uF 50V X7R", "+12V_VEH", "GND_VEH", "C1210")
    c(b, "10uF 50V X7R", "+12V_VEH", "GND_VEH", "C1210")
    add(b, Pt.CP(), {"1": "+12V_VEH", "2": "GND_VEH"}, "220uF 35V")
    add(b, Pt.LM2936_5(), {"1": "+12V_VEH", "2": "GND_VEH", "3": "+5V_VEH"}, "LM2936QMPX-5.0")
    c(b, "1uF 50V", "+12V_VEH", "GND_VEH", "C0805")
    c(b, "10uF 10V", "+5V_VEH", "GND_VEH", "C0805")

    b = s.block("Coil drivers (4x TPS1H200A-Q1)",
                "COIL1 MAIN+, COIL2 MAIN-, COIL3 PRECHARGE, COIL4 CHARGE contactor / heater relay. Current "
                "limit 2.5 A (806 R), latch-off after ~220 ms (680 nF). IN may be PWM'd by firmware for coil "
                "economising after pull-in. SMBJ24CA on each output clamps the coil to about -27 V for fast "
                "drop-out. FAULT outputs wired-OR to one isolated status line.")
    for k in range(1, 5):
        add(b, Pt.TPS1H200A(), {"8": "+12V_VEH", "1": f"VEH_IN{k}", "2": f"VEH_DIAG{k}", "4": f"VEH_CL{k}",
                                "5": f"VEH_DLY{k}", "6": "GND_VEH", "9": "GND_VEH", "7": f"COIL{k}",
                                "3": "VEH_FAULT_N"}, "TPS1H200AQDGNRQ1")
        r(b, "10k", f"VEH_EN{k}", f"VEH_IN{k}")
        r(b, "10k", "VEH_DEN", f"VEH_DIAG{k}")
        r(b, "806R 1%", f"VEH_CL{k}", "GND_VEH")
        c(b, "680nF 16V", f"VEH_DLY{k}", "GND_VEH")
        add(b, Pt.TVSbi(), {"1": f"COIL{k}", "2": "GND_VEH"}, "SMBJ24CA")
        c(b, "100nF 50V", "+12V_VEH", "GND_VEH")
    r(b, "10k", "VEH_FAULT_N", "+5V_VEH")

    b = s.block("Contactor feedback and key/charger inputs J802",
                "FB1-3: auxiliary contacts to GND_VEH (closed = LOW), 4.7 k wetting to 5 V. DIN1 = KEY/IGN, "
                "DIN2 = charger present: 12 V active-high, 10 k/10 k divider. All inputs: RC filter and "
                "BAT54S clamp.")
    add(b, Pt.MICROFIT(8, ["FB1", "FB2", "FB3", "DIN1", "DIN2", "GND", "GND", "GND"], "VEHICLE SIG"),
        {"1": "FB1_IN", "2": "FB2_IN", "3": "FB3_IN", "4": "DIN1_IN", "5": "DIN2_IN", "6": "GND_VEH",
         "7": "GND_VEH", "8": "GND_VEH"}, "43045-0812")
    for k in range(1, 4):
        r(b, "4.7k", f"FB{k}_IN", "+5V_VEH")
        r(b, "10k", f"FB{k}_IN", f"VEH_FB{k}")
        c(b, "10nF", f"VEH_FB{k}", "GND_VEH")
        clamp(b, f"VEH_FB{k}", "+5V_VEH", "GND_VEH")
    for k in range(1, 3):
        r(b, "10k", f"DIN{k}_IN", f"VEH_DIN{k}")
        r(b, "10k", f"VEH_DIN{k}", "GND_VEH")
        c(b, "10nF", f"VEH_DIN{k}", "GND_VEH")
        clamp(b, f"VEH_DIN{k}", "+5V_VEH", "GND_VEH")

    b = s.block("DC-link sense and Hall current sensor J803 (pack domain)",
                "LINK+ (load side of MAIN+) through 1 M / 51 k: 60 V -> 2.9 V. Optional dual-range Hall "
                "sensor (e.g. LEM DHAB) powered from +5V, outputs 0.5-4.5 V divided by 10 k / 20 k. The "
                "Hall input gives a second, independent current path for plausibility (functional safety).")
    add(b, Pt.MICROFIT(8, ["LINK+", "NC", "HALL_5V", "GND", "HALL1", "HALL2", "GND", "NC"], "ANALOG"),
        {"1": "LINK_PLUS", "2": NC, "3": "+5V", "4": "GND", "5": "HALL1_OUT", "6": "HALL2_OUT", "7": "GND",
         "8": NC}, "43045-0812")
    r(b, "1M 1% 1206", "LINK_PLUS", "LINK_DIV", "R1206")
    r(b, "51k 1%", "LINK_DIV", "GND")
    c(b, "100nF", "+5V", "GND")
    for k in (1, 2):
        r(b, "10k 0.1%", f"HALL{k}_OUT", f"HALL{k}_DIV")
        r(b, "20k 0.1%", f"HALL{k}_DIV", "GND")

    b = s.block("Alarm dry contacts J804 (photoMOS, 60 V / 100 mA)",
                "Two isolated normally-open contacts for ESS alarm / generator start / inverter enable.")
    for k in (1, 2):
        r(b, "390R", f"DRY{k}_D", f"DRY{k}_LED")
        add(b, Pt.CPC1017N(), {"1": f"DRY{k}_LED", "2": "GND", "4": f"DRY{k}_A", "3": f"DRY{k}_B"}, "CPC1017NTR")
    add(b, Pt.MICROFIT(4, ["DRY1_A", "DRY1_B", "DRY2_A", "DRY2_B"], "DRY CONTACT"),
        {"1": "DRY1_A", "2": "DRY1_B", "3": "DRY2_A", "4": "DRY2_B"}, "43045-0412")
    return s


def build_sheets():
    return [sheet_afe(), sheet_bal_a(), sheet_bal_b(), sheet_bal_c(), sheet_power(), sheet_mcu(),
            sheet_comms(), sheet_io()]
