"""Project symbol set. Pin numbers are taken from manufacturer datasheets
(cross-checked where noted) and every footprint is checked against its pads
by erc.run()."""
from .symlib import (box, sym_R, sym_C, sym_CP, sym_L, sym_FB, sym_F, sym_NTC, sym_D, sym_DS,
                     sym_TVS, sym_TVSbi, sym_LED, sym_Xtal2, sym_Xtal4, sym_mos, sym_bjt, conn,
                     SymDef, Pin, _rect, _poly, _text, P)

FP = {
    "R0402": "Resistor_SMD:R_0402_1005Metric", "R0603": "Resistor_SMD:R_0603_1608Metric",
    "R0805": "Resistor_SMD:R_0805_2012Metric", "R1206": "Resistor_SMD:R_1206_3216Metric",
    "R2010": "Resistor_SMD:R_2010_5025Metric", "R2512": "Resistor_SMD:R_2512_6332Metric",
    "C0402": "Capacitor_SMD:C_0402_1005Metric", "C0603": "Capacitor_SMD:C_0603_1608Metric",
    "C0805": "Capacitor_SMD:C_0805_2012Metric", "C1206": "Capacitor_SMD:C_1206_3216Metric",
    "C1210": "Capacitor_SMD:C_1210_3225Metric", "C1812": "Capacitor_SMD:C_1812_4532Metric",
    "CPE10": "Capacitor_SMD:CP_Elec_10x10.5",
    "L6045": "Inductor_SMD:L_Bourns_SRN6045TA", "FB0603": "Inductor_SMD:L_0603_1608Metric",
    "FB0805": "Inductor_SMD:L_0805_2012Metric",
    "F1206": "Fuse:Fuse_1206_3216Metric", "NANO2": "Fuse:Fuse_Littelfuse-NANO2-451_453",
    "SOD123": "Diode_SMD:D_SOD-123", "SOD323": "Diode_SMD:D_SOD-323", "SMA": "Diode_SMD:D_SMA",
    "SMB": "Diode_SMD:D_SMB", "LED0603": "LED_SMD:LED_0603_1608Metric",
    "SOT23": "Package_TO_SOT_SMD:SOT-23", "SOT23-5": "Package_TO_SOT_SMD:SOT-23-5",
    "SOT23-6": "Package_TO_SOT_SMD:SOT-23-6", "SOT353": "Package_TO_SOT_SMD:SOT-353_SC-70-5",
    "SOT363": "Package_TO_SOT_SMD:SOT-363_SC-70-6", "SOT89": "Package_TO_SOT_SMD:SOT-89-3",
    "SOT223": "Package_TO_SOT_SMD:SOT-223-3_TabPin2",
    "PPAK1212": "Package_SO:Vishay_PowerPAK_1212-8_Single", "LFPAK56": "Package_TO_SOT_SMD:LFPAK56",
    "X3225": "Crystal:Crystal_SMD_3225-4Pin_3.2x2.5mm", "X3215": "Crystal:Crystal_SMD_3215-2Pin_3.2x1.5mm",
    "SOIC8": "Package_SO:SOIC-8_3.9x4.9mm_P1.27mm", "SOIC8W": "Custom:SOIC-8_5.23x5.23mm_P1.27mm",
    "SOIC16W": "Package_SO:SOIC-16W_7.5x10.3mm_P1.27mm", "SOIC20W": "Package_SO:SOIC-20W_7.5x12.8mm_P1.27mm",
    "SOP4": "Package_SO:SOP-4_3.8x4.1mm_P2.54mm", "TP": "TestPoint:TestPoint_Pad_D1.0mm",
}


# ----------------------------------------------------------------- passives
def R(fp="R0603"):
    return _cache(("R", fp), lambda: sym_R(f"R_{fp[1:]}", FP[fp], f"Resistor {fp[1:]}"))


def C(fp="C0603"):
    return _cache(("C", fp), lambda: sym_C(f"C_{fp[1:]}", FP[fp], f"Ceramic capacitor {fp[1:]}"))


def CP(fp="CPE10"):
    return _cache(("CP", fp), lambda: sym_CP("CP_Elec_10x10", FP[fp], "Aluminium electrolytic, 100 V"))


def L(fp="L6045"):
    return _cache(("L", fp), lambda: sym_L("L_SRN6045", FP[fp], "Power inductor 6x6 mm"))


def FB(fp="FB0603"):
    return _cache(("FB", fp), lambda: sym_FB(f"FB_{fp[2:]}", FP[fp], "Ferrite bead"))


def F(fp="NANO2"):
    return _cache(("F", fp), lambda: sym_F(f"Fuse_{fp}", FP[fp], "SMD fuse, 125 VDC rated"))


def NTC():
    return _cache("NTC", lambda: sym_NTC("NTC_0603", "Resistor_SMD:R_0603_1608Metric", "NTC 10k B3435"))


def D(fp="SOD123"):
    return _cache(("D", fp), lambda: sym_D(f"D_{fp}", FP[fp], "Diode (pin 1 = cathode)"))


def DS(fp="SMA"):
    return _cache(("DS", fp), lambda: sym_DS(f"D_Schottky_{fp}", FP[fp], "Schottky diode (pin 1 = cathode)"))


def TVS(fp="SMB"):
    return _cache(("TVS", fp), lambda: sym_TVS(f"TVS_{fp}", FP[fp], "Unidirectional TVS (pin 1 = cathode)"))


def TVSbi(fp="SMB"):
    return _cache(("TVSbi", fp), lambda: sym_TVSbi(f"TVS_Bi_{fp}", FP[fp], "Bidirectional TVS"))


def LED():
    return _cache("LED", lambda: sym_LED("LED_0603", FP["LED0603"], "LED 0603 (pin 1 = cathode)"))


def XTAL4():
    return _cache("X4", lambda: sym_Xtal4("Crystal_3225_4P", FP["X3225"]))


def XTAL2():
    return _cache("X2", lambda: sym_Xtal2("Crystal_3215_2P", FP["X3215"], "32.768 kHz crystal"))


def NMOS_SOT23():
    return _cache("Q23", lambda: sym_mos("NMOS_SOT23", FP["SOT23"], ["1"], ["2"], ["3"]))


def NMOS_PPAK():
    return _cache("QPP", lambda: sym_mos("NMOS_PowerPAK1212", FP["PPAK1212"], ["4"], ["1", "2", "3"], ["5"],
                                         desc="N-MOSFET 100 V, PowerPAK 1212-8 (S=1-3, G=4, D=5)"))


def NMOS_LFPAK():
    return _cache("QLF", lambda: sym_mos("NMOS_LFPAK56", FP["LFPAK56"], ["4"], ["1", "2", "3"], ["5"],
                                         desc="N-MOSFET LFPAK56 (S=1-3, G=4, D=5/tab)"))


def NPN_SOT89():
    return _cache("NPN89", lambda: sym_bjt("NPN_SOT89", FP["SOT89"], "1", "2", "3",
                                           desc="NPN BJT SOT-89 (B=1, C=2/tab, E=3)"))


def BAT54S():
    def mk():
        pins = [Pin("1", "A", "passive", -5.08, 0, 0), Pin("2", "K", "passive", 5.08, 0, 180),
                Pin("3", "IO", "passive", 0, 5.08, 270)]
        body = [_poly([(-2.54, 0), (2.54, 0)]), _poly([(-2.032, 0.762), (-2.032, -0.762), (-1.016, 0), (-2.032, 0.762)]),
                _poly([(-1.016, 0.762), (-1.016, -0.762)]), _poly([(1.016, 0.762), (1.016, -0.762), (2.032, 0), (1.016, 0.762)]),
                _poly([(2.032, 0.762), (2.032, -0.762)]), _poly([(0, 0), (0, 2.54)])]
        return SymDef("BAT54S", "D", pins, body, FP["SOT23"], "", "Dual series Schottky clamp (1=A1, 2=K2, 3=K1/A2)",
                      pin_names=False)
    return _cache("BAT54S", mk)


def TP():
    def mk():
        pins = [Pin("1", "TP", "passive", 0, -2.54, 90, 2.54)]
        body = [_rect(-0.762, 0.762, 0.762, -0.762, "none")]
        # pin pointing down: treat as bottom side
        s = SymDef("TestPoint", "TP", pins, body, FP["TP"], "", "Test point", pin_names=False, pin_numbers=False)
        return s
    return _cache("TP", mk)


def MH():
    def mk():
        body = [f'(circle (center 0 0) (radius 1.6) (stroke (width 0.254) (type default)) (fill (type none)))']
        return SymDef("MountingHole", "H", [], body, "MountingHole:MountingHole_3.2mm_M3", "",
                      "M3 mounting hole, NPTH, no copper (keeps chassis isolated)", pin_names=False)
    return _cache("MH", mk)


_C = {}


def _cache(k, fn):
    if k not in _C:
        _C[k] = fn()
    return _C[k]


def all_symbols():
    return list(_C.values())


# ----------------------------------------------------------------- ICs
def BQ76952():
    def mk():
        L = [("48", "VC16", "input"), ("1", "VC15", "input"), ("2", "VC14", "input"), ("3", "VC13", "input"),
             ("4", "VC12", "input"), ("5", "VC11", "input"), ("6", "VC10", "input"), ("7", "VC9", "input"),
             ("8", "VC8", "input"), ("9", "VC7", "input"), ("10", "VC6", "input"), ("11", "VC5", "input"),
             ("12", "VC4", "input"), ("13", "VC3", "input"), ("14", "VC2", "input"), ("15", "VC1", "input"),
             ("16", "VC0", "input"), None, ("47", "BAT", "power_in"), ("46", "CP1", "passive"),
             ("17", "VSS", "power_in"), None, ("18", "SRP", "input"), ("20", "SRN", "input"),
             ("19", "NC", "no_connect"), ("44", "NC", "no_connect")]
        R_ = [("24", "REG18", "power_out"), ("35", "REG1", "power_out"), ("34", "REG2", "power_out"),
              ("36", "REGIN", "power_in"), ("37", "BREG", "output"), None,
              ("21", "TS1", "input"), ("22", "TS2/WAKE", "input"), ("23", "TS3", "input"),
              ("28", "HDQ/TS", "bidirectional"), ("29", "CFETOFF/TS", "bidirectional"), None,
              ("26", "SCL", "input"), ("27", "SDA", "bidirectional"), ("25", "ALERT", "bidirectional"),
              ("30", "DFETOFF", "bidirectional"), ("31", "DCHG", "output"), ("32", "DDSG", "output"),
              ("33", "RST_SHUT", "input"), None, ("42", "PACK", "input"), ("41", "LD", "input"),
              ("38", "FUSE", "bidirectional"), ("45", "CHG", "output"), ("43", "DSG", "output"),
              ("40", "PCHG", "output"), ("39", "PDSG", "output")]
        return box("BQ76952PFB", "U", L, R_, "Package_QFP:TQFP-48_7x7mm_P0.5mm",
                   "https://www.ti.com/lit/ds/symlink/bq76952.pdf",
                   "TI BQ76952 3S-16S battery monitor/protector, TQFP-48", title="BQ76952PFBR")
    return _cache("BQ76952", mk)


def LTC3300_1():
    def mk():
        L = [("39", "C6", "power_in"), ("36", "C5", "passive"), ("33", "C4", "passive"), ("30", "C3", "passive"),
             ("27", "C2", "passive"), ("24", "C1", "passive"), ("21", "V-", "power_in"), ("49", "V-(EP)", "power_in"),
             None, ("16", "CSBI", "input"), ("17", "SCKI", "input"), ("18", "SDI", "bidirectional"),
             ("19", "SDO", "open_collector"), ("45", "CSBO", "output"), ("44", "SCKO", "output"),
             ("43", "SDOI", "bidirectional"), None, ("46", "VMODE", "input"), ("47", "TOS", "input"),
             ("15", "CTRL", "input"), ("42", "BOOST", "input"), ("40", "BOOST+", "passive"),
             ("41", "BOOST-", "passive"), ("48", "VREG", "power_out"), ("14", "RTONP", "passive"),
             ("13", "RTONS", "passive"), ("20", "WDT", "passive")]
        R_ = []
        for n, (g, i) in zip((6, 5, 4, 3, 2, 1), ((38, 37), (35, 34), (32, 31), (29, 28), (26, 25), (23, 22))):
            R_ += [(str(g), f"G{n}P", "output"), (str(i), f"I{n}P", "input")]
        R_.append(None)
        for n, (g, i) in zip((6, 5, 4, 3, 2, 1), ((1, 2), (3, 4), (5, 6), (7, 8), (9, 10), (11, 12))):
            R_ += [(str(g), f"G{n}S", "output"), (str(i), f"I{n}S", "input")]
        return box("LTC3300-1_LXE", "U", L, R_, "Package_QFP:LQFP-48-1EP_7x7mm_P0.5mm_EP3.6x3.6mm",
                   "https://www.analog.com/media/en/technical-documentation/data-sheets/LTC3300-1.pdf",
                   "ADI LTC3300-1 bidirectional flyback active balancer, 6 cells, daisy-chain SPI, LQFP-48 EP",
                   title="LTC3300ILXE-1")
    return _cache("LTC3300", mk)


def WE_750312504():
    def mk():
        # N1 = pads 1,2 (dot) -> 9,10 ; N2 = pads 4,5 (dot, assumed) -> 6,7  (Wurth datasheet: 1+2, 9+10, 4+5, 6+7 tied)
        L = [("1", "N1_DOT", "passive"), ("2", "N1_DOT", "passive"), None, ("9", "N1", "passive"), ("10", "N1", "passive")]
        R_ = [("4", "N2_DOT", "passive"), ("5", "N2_DOT", "passive"), None, ("6", "N2", "passive"), ("7", "N2", "passive")]
        return box("WE_750312504", "T", L, R_, "Custom:750312504",
                   "https://www.we-online.com/components/products/datasheet/750312504.pdf",
                   "Wurth WE-FLYLT 750312504 1:1 flyback transformer for LTC3300, 3.46 uH, 10.2 A Isat",
                   min_hw=5.08, title="1:1")
    return _cache("WE750", mk)


def STM32G474VET():
    def mk():
        import re
        rows = [l.split(None, 3) for l in open(__file__.replace("parts.py", "stm32g474v_pins.txt")).read().splitlines()]
        pins = {}
        for r in rows:
            num, et, name = r[0], r[1], r[2]
            if name == "PG10":
                name = "PG10-NRST"
            if name == "PB8":
                name = "PB8-BOOT0"
            if name in ("VSS", "VSSA", "VDD", "VDDA", "VBAT", "VREF+"):
                et = "power_in"
            else:
                et = "bidirectional"
            pins[num] = (num, name, et)

        def key(p):
            m = re.match(r"P([A-G])(\d+)", p[1])
            return (m.group(1), int(m.group(2))) if m else ("Z", 0)
        pw_l = [pins[n] for n in ("24", "49", "64", "75", "100", "37", "36", "6")]
        pw_r = [pins[n] for n in ("23", "48", "63", "74", "99", "35")]
        io = sorted([p for p in pins.values() if p[1].startswith("P")], key=key)
        a = [p for p in io if key(p)[0] in "AB"]
        b = [p for p in io if key(p)[0] not in "AB"]
        L = pw_l + [None] + a
        R_ = pw_r + [None] + b
        return box("STM32G474VETx", "U", L, R_, "Package_QFP:LQFP-100_14x14mm_P0.5mm",
                   "https://www.st.com/resource/en/datasheet/stm32g474ve.pdf",
                   "STM32G474VET6/VET3 Cortex-M4F 170 MHz, 512 KB flash, 3x FDCAN, USB FS, LQFP-100",
                   title="STM32G474VET3")
    return _cache("STM32", mk)


def ISOW1044():
    def mk():
        L = [("1", "VIO", "power_in"), ("9", "VDD", "power_in"), ("3", "TXD", "input"), ("5", "RXD", "output"),
             ("4", "STB", "input"), ("8", "EN/FLT", "bidirectional"), ("2", "IN", "input"), None,
             ("6", "GNDIO", "power_in"), ("10", "GND1", "power_in"), ("7", "NC", "no_connect")]
        R_ = [("12", "VISOOUT", "power_out"), ("13", "VSIN", "power_in"), ("20", "VISOIN", "power_in"),
              ("19", "CANH", "bidirectional"), ("18", "CANL", "bidirectional"), ("14", "OUT", "output"), None,
              ("11", "GND2", "power_in"), ("15", "GISOIN", "power_in"), ("16", "GISOIN", "power_in"),
              ("17", "GISOIN", "power_in")]
        return box("ISOW1044", "U", L, R_, FP["SOIC20W"], "https://www.ti.com/lit/ds/symlink/isow1044.pdf",
                   "TI ISOW1044 5 kVrms isolated CAN FD transceiver with integrated DC-DC", title="ISOW1044DFMR")
    return _cache("ISOW1044", mk)


def ADM2587E():
    def mk():
        L = [("2", "VCC", "power_in"), ("8", "VCC", "power_in"), ("7", "TxD", "input"), ("4", "RxD", "output"),
             ("6", "DE", "input"), ("5", "~{RE}", "input"), None, ("1", "GND1", "power_in"), ("3", "GND1", "power_in"),
             ("9", "GND1", "power_in"), ("10", "GND1", "power_in")]
        R_ = [("12", "VISOOUT", "power_out"), ("19", "VISOIN", "power_in"), ("18", "A", "input"),
              ("17", "B", "input"), ("13", "Y", "output"), ("15", "Z", "output"), None,
              ("11", "GND2", "power_in"), ("14", "GND2", "power_in"), ("16", "GND2", "power_in"), ("20", "GND2", "power_in")]
        return box("ADM2587E", "U", L, R_, FP["SOIC20W"],
                   "https://www.analog.com/media/en/technical-documentation/data-sheets/ADM2582E_2587E.pdf",
                   "ADI ADM2587E 2.5 kVrms isolated RS-485 transceiver with isoPower, 500 kbps", title="ADM2587EBRWZ")
    return _cache("ADM2587E", mk)


def ADUM4160():
    def mk():
        L = [("1", "VBUS1", "power_in"), ("3", "VDD1", "power_out"), ("7", "UD+", "bidirectional"),
             ("6", "UD-", "bidirectional"), ("4", "PDEN", "input"), ("5", "SPU", "input"), None,
             ("2", "GND1", "power_in"), ("8", "GND1", "power_in")]
        R_ = [("16", "VBUS2", "power_in"), ("14", "VDD2", "power_out"), ("10", "DD+", "bidirectional"),
              ("11", "DD-", "bidirectional"), ("12", "PIN", "input"), ("13", "SPD", "input"), None,
              ("9", "GND2", "power_in"), ("15", "GND2", "power_in")]
        return box("ADuM4160", "U", L, R_, FP["SOIC16W"],
                   "https://www.analog.com/media/en/technical-documentation/data-sheets/ADuM4160.pdf",
                   "ADI ADuM4160 5 kVrms full/low-speed USB isolator", title="ADuM4160BRWZ")
    return _cache("ADUM4160", mk)


def ISO7763F():
    def mk():
        L = [("1", "VCC1", "power_in"), ("2", "INA", "input"), ("3", "INB", "input"), ("4", "INC", "input"),
             ("5", "OUTD", "output"), ("6", "OUTE", "output"), ("7", "OUTF", "output"), ("8", "GND1", "power_in")]
        R_ = [("16", "VCC2", "power_in"), ("15", "OUTA", "output"), ("14", "OUTB", "output"), ("13", "OUTC", "output"),
              ("12", "IND", "input"), ("11", "INE", "input"), ("10", "INF", "input"), ("9", "GND2", "power_in")]
        return box("ISO7763FDW", "U", L, R_, FP["SOIC16W"], "https://www.ti.com/lit/ds/symlink/iso776x.pdf",
                   "TI ISO7763F 5 kVrms 6-ch digital isolator, 3 fwd/3 rev, fail-safe LOW", title="ISO7763FDWR")
    return _cache("ISO7763F", mk)


def TPS1H200A():
    def mk():
        L = [("8", "VS", "power_in"), ("1", "IN", "input"), ("2", "DIAG_EN", "input"), ("4", "CL", "passive"),
             ("5", "DELAY", "passive"), ("6", "GND", "power_in"), ("9", "EP", "power_in")]
        R_ = [("7", "OUT", "output"), ("3", "FAULT", "open_collector")]
        return box("TPS1H200A-Q1", "U", L, R_, "Package_SO:HVSSOP-8-1EP_3x3mm_P0.65mm_EP1.57x1.89mm",
                   "https://www.ti.com/lit/ds/symlink/tps1h200a-q1.pdf",
                   "TI TPS1H200A-Q1 40 V 200 mOhm smart high-side switch, adjustable current limit",
                   title="TPS1H200AQDGNRQ1")
    return _cache("TPS1H200A", mk)


def LM5164():
    def mk():
        L = [("2", "VIN", "power_in"), ("3", "EN/UVLO", "input"), ("4", "RON", "passive"), ("1", "GND", "power_in"),
             ("9", "EP", "power_in")]
        R_ = [("7", "BST", "passive"), ("8", "SW", "power_out"), ("5", "FB", "input"), ("6", "PGOOD", "open_collector")]
        return box("LM5164-Q1", "U", L, R_, "Package_SO:HSOP-8-1EP_3.9x4.9mm_P1.27mm_EP2.41x3.1mm_ThermalVias",
                   "https://www.ti.com/lit/ds/symlink/lm5164.pdf", "TI LM5164-Q1 100 V 1 A synchronous COT buck",
                   title="LM5164QDDARQ1")
    return _cache("LM5164", mk)


def LM74700():
    def mk():
        L = [("6", "ANODE", "power_in"), ("3", "EN", "input"), ("2", "GND", "power_in")]
        R_ = [("4", "CATHODE", "input"), ("5", "GATE", "output"), ("1", "VCAP", "passive")]
        return box("LM74700-Q1", "U", L, R_, FP["SOT23-6"], "https://www.ti.com/lit/ds/symlink/lm74700-q1.pdf",
                   "TI LM74700-Q1 ideal-diode controller", title="LM74700QDBVRQ1")
    return _cache("LM74700", mk)


def LM2936_5():
    def mk():
        L = [("1", "VI", "power_in"), ("2", "GND", "power_in")]
        R_ = [("3", "VO", "power_out")]
        return box("LM2936MP-5.0", "U", L, R_, FP["SOT223"], "https://www.ti.com/lit/ds/symlink/lm2936.pdf",
                   "TI LM2936-Q1 5 V 50 mA LDO, 40 V operating / 60 V transient", title="LM2936QMPX-5.0")
    return _cache("LM2936", mk)


def TPS3823():
    def mk():
        L = [("5", "VDD", "power_in"), ("4", "WDI", "input"), ("3", "~{MR}", "input"), ("2", "GND", "power_in")]
        R_ = [("1", "~{RESET}", "output")]
        return box("TPS3823-33", "U", L, R_, FP["SOT23-5"], "https://www.ti.com/lit/ds/symlink/tps3823.pdf",
                   "TI TPS3823-33 supervisor + 1.6 s watchdog, push-pull RESET", title="TPS3823-33QDBVRQ1")
    return _cache("TPS3823", mk)


def AND2():
    def mk():
        L = [("1", "A", "input"), ("2", "B", "input"), ("3", "GND", "power_in")]
        R_ = [("5", "VCC", "power_in"), ("4", "Y", "output")]
        return box("74LVC1G08", "U", L, R_, FP["SOT353"], "https://www.ti.com/lit/ds/symlink/sn74lvc1g08-q1.pdf",
                   "Single 2-input AND gate", title="SN74LVC1G08QDCKRQ1")
    return _cache("AND2", mk)


def AND3():
    def mk():
        L = [("1", "A", "input"), ("3", "B", "input"), ("6", "C", "input"), ("2", "GND", "power_in")]
        R_ = [("5", "VCC", "power_in"), ("4", "Y", "output")]
        return box("74LVC1G11", "U", L, R_, FP["SOT363"], "https://www.ti.com/lit/ds/symlink/sn74lvc1g11.pdf",
                   "Single 3-input AND gate", title="SN74LVC1G11DCKR")
    return _cache("AND3", mk)


def BUF1T125():
    def mk():
        L = [("2", "A", "input"), ("1", "~{OE}", "input"), ("3", "GND", "power_in")]
        R_ = [("5", "VCC", "power_in"), ("4", "Y", "output")]
        return box("SN74LV1T125", "U", L, R_, FP["SOT23-5"], "https://www.ti.com/lit/ds/symlink/sn74lv1t125.pdf",
                   "Single-supply level-translating buffer, 3.3 V in -> VCC out", title="SN74LV1T125DBVR")
    return _cache("BUF1T125", mk)


def W25Q128():
    def mk():
        L = [("8", "VCC", "power_in"), ("1", "~{CS}", "input"), ("6", "CLK", "input"), ("5", "DI", "bidirectional"),
             ("2", "DO", "bidirectional"), ("4", "GND", "power_in")]
        R_ = [("3", "~{WP}/IO2", "bidirectional"), ("7", "~{HOLD}/IO3", "bidirectional")]
        return box("W25Q128JVS", "U", L, R_, FP["SOIC8W"], "https://www.winbond.com/resource-files/w25q128jv%20revf%2003272018%20plus.pdf",
                   "Winbond 128 Mbit SPI NOR flash (event/history log)", title="W25Q128JVSIQ")
    return _cache("W25Q128", mk)


def MB85RS2MT():
    def mk():
        L = [("8", "VDD", "power_in"), ("1", "~{CS}", "input"), ("6", "SCK", "input"), ("5", "SI", "input"),
             ("2", "SO", "output"), ("4", "VSS", "power_in")]
        R_ = [("3", "~{WP}", "input"), ("7", "~{HOLD}", "input")]
        return box("MB85RS2MT", "U", L, R_, FP["SOIC8"], "https://www.fujitsu.com/uk/Images/MB85RS2MTA-DS501-00023-1v0-E.pdf",
                   "2 Mbit SPI FRAM (SOC/SOH/counters, 10^13 writes)", title="MB85RS2MTAPNF")
    return _cache("MB85RS2MT", mk)


def USBLC6():
    def mk():
        L = [("1", "IO1", "passive"), ("6", "IO1", "passive"), ("5", "VBUS", "passive")]
        R_ = [("3", "IO2", "passive"), ("4", "IO2", "passive"), ("2", "GND", "passive")]
        return box("USBLC6-2SC6", "D", L, R_, FP["SOT23-6"], "https://www.st.com/resource/en/datasheet/usblc6-2.pdf",
                   "USB ESD protection", title="USBLC6-2SC6")
    return _cache("USBLC6", mk)


def NUP2105L():
    def mk():
        L = [("1", "K1", "passive"), ("2", "K2", "passive")]
        R_ = [("3", "A", "passive")]
        return box("SZNUP2105L", "D", L, R_, FP["SOT23"], "https://www.onsemi.com/pdf/datasheet/nup2105l-d.pdf",
                   "Dual bidirectional CAN bus TVS (24 V)", title="SZNUP2105LT1G", min_hw=2.54)
    return _cache("NUP2105L", mk)


def SM712():
    def mk():
        L = [("1", "IO1", "passive"), ("2", "IO2", "passive")]
        R_ = [("3", "GND", "passive")]
        return box("SM712", "D", L, R_, FP["SOT23"], "https://www.semtech.com/products/circuit-protection/tvs-diodes/sm712",
                   "Asymmetric RS-485 TVS (-7/+12 V)", title="SM712.TCT", min_hw=2.54)
    return _cache("SM712", mk)


def CPC1017N():
    def mk():
        L = [("1", "LED+", "passive"), ("2", "LED-", "passive")]
        R_ = [("4", "SW", "passive"), ("3", "SW", "passive")]
        return box("CPC1017N", "K", L, R_, FP["SOP4"], "https://www.ixysic.com/home/pdfs.nsf/www/CPC1017N.pdf/$file/CPC1017N.pdf",
                   "IXYS CPC1017N 60 V 100 mA 1-form-A photoMOS relay", title="CPC1017NTR", min_hw=2.54)
    return _cache("CPC1017N", mk)


# ----------------------------------------------------------- connectors
def MICROFIT(n, names, title):
    fp = f"Connector_Molex:Molex_Micro-Fit_3.0_43045-{n:02d}12_2x{n // 2:02d}_P3.00mm_Vertical"
    key = ("MF", n, tuple(names))
    return _cache(key, lambda: _conn_box(f"MicroFit_2x{n // 2:02d}_{title}", n, fp, names, title))


def _conn_box(name, n, fp, names, title, ref="J"):
    left = [(str(i + 1), names[i], "passive") for i in range(n)]
    return box(name, ref, left, [], fp, description=f"{title} connector", min_hw=5.08, title=title)


def HEADER(n, names, title, fp):
    return _cache(("HDR", n, title), lambda: _conn_box(f"Header_{title}", n, fp, names, title))


def USB_C():
    def mk():
        L = [("A4", "VBUS", "passive"), ("A9", "VBUS", "passive"), ("B4", "VBUS", "passive"), ("B9", "VBUS", "passive"),
             ("A6", "D+", "passive"), ("B6", "D+", "passive"), ("A7", "D-", "passive"), ("B7", "D-", "passive"),
             ("A5", "CC1", "passive"), ("B5", "CC2", "passive")]
        R_ = [("A1", "GND", "passive"), ("A12", "GND", "passive"), ("B1", "GND", "passive"), ("B12", "GND", "passive"),
              ("A8", "SBU1", "passive"), ("B8", "SBU2", "passive"), ("S1", "SHIELD", "passive")]
        return box("USB_C_USB2.0_16P", "J", L, R_,
                   "Custom:USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal",
                   description="USB-C receptacle, USB 2.0 (service port)", title="USB4105-GF-A")
    return _cache("USBC", mk)


def RJ45(names):
    return _cache(("RJ45", tuple(names)), lambda: _conn_box("RJ45_INV", 8, "Connector_RJ:RJ45_Amphenol_54602-x08_Horizontal",
                                                            names, "RJ45 INVERTER"))


def DIP4():
    def mk():
        L = [(str(i), f"S{i}a", "passive") for i in (1, 2, 3, 4)]
        R_ = [(str(9 - i), f"S{i}b", "passive") for i in (1, 2, 3, 4)]
        return box("SW_DIP_x04", "SW", L, R_,
                   "Button_Switch_SMD:SW_DIP_SPSTx04_Slide_6.7x11.72mm_W8.61mm_P2.54mm_LowProfile",
                   description="4-position DIP switch (pack address)", title="DIP4", min_hw=2.54)
    return _cache("DIP4", mk)


def BUTTON():
    def mk():
        L = [("1", "1", "passive")]
        R_ = [("2", "2", "passive")]
        return box("SW_Push", "SW", L, R_, "Button_Switch_SMD:Panasonic_EVQPUL_EVQPUC",
                   description="Tactile switch", title="EVQ-PUL", min_hw=2.54)
    return _cache("BTN", mk)


def SJ():
    def mk():
        L = [("1", "1", "passive")]
        R_ = [("2", "2", "passive")]
        return box("SolderJumper_2_Open", "JP", L, R_, "Jumper:SolderJumper-2_P1.3mm_Open_RoundedPad1.0x1.5mm",
                   description="Solder jumper, open by default", title="SJ", min_hw=2.54)
    return _cache("SJ", mk)
