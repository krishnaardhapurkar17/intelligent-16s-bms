from __future__ import annotations

import argparse
import ctypes
import os
import re
import sys
from pathlib import Path
from typing import List, Optional


_CALLBACK = ctypes.CFUNCTYPE(
    ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_void_p
)


def main() -> int:
    default_bin = os.environ.get("KICAD_BIN", r"D:\Kicad\bin")
    parser = argparse.ArgumentParser(description="Run the passive BMS testbench.")
    parser.add_argument("--kicad-bin", type=Path, default=Path(default_bin))
    args = parser.parse_args()

    library_path = args.kicad_bin / "ngspice.dll"
    if not library_path.is_file():
        parser.error(f"KiCad ngspice library not found: {library_path}")

    dll_directory = os.add_dll_directory(str(args.kicad_bin))
    messages: List[str] = []

    @_CALLBACK
    def send_char(message: Optional[bytes], _ident: int, _userdata: int) -> int:
        if message:
            messages.append(message.decode("utf-8", errors="replace"))
        return 0

    ngspice = ctypes.CDLL(str(library_path))
    ngspice.ngSpice_Init.argtypes = [ctypes.c_void_p] * 7
    ngspice.ngSpice_Init.restype = ctypes.c_int
    ngspice.ngSpice_Command.argtypes = [ctypes.c_char_p]
    ngspice.ngSpice_Command.restype = ctypes.c_int

    if ngspice.ngSpice_Init(send_char, None, None, None, None, None, None) != 0:
        print("Failed to initialize KiCad's ngspice library.", file=sys.stderr)
        return 1

    simulation_dir = Path(__file__).resolve().parent
    original_directory = Path.cwd()
    try:
        os.chdir(simulation_dir)
        result = ngspice.ngSpice_Command(b"source passive_networks.cir")
    finally:
        os.chdir(original_directory)
        dll_directory.close()

    log = "\n".join(messages)
    failures = re.findall(
        r"(?im)^.*(?:\bError:|\bfailed!|\bsimulation aborted\b).*$", log
    )
    if result != 0 or failures:
        print("\n".join(failures) or "ngspice failed to run the testbench.", file=sys.stderr)
        return 1

    measurements = re.findall(
        r"(?is)stdout\s+(cell8_final|cell8_99pct|shunt_final|shunt_99pct|"
        r"stack_adc_final|stack_adc_99pct|pwr_en_final|pwr_en_1v5)\s*=\s*"
        r"([+-]?\d+(?:\.\d*)?(?:e[+-]?\d+)?)",
        log,
    )
    if len(measurements) != 8:
        print("ngspice did not produce all expected measurements.", file=sys.stderr)
        return 1

    print("KiCad ngspice simulation completed.")
    for name, value in measurements:
        print(f"{name}: {value}")
    print("Trace: results/passive_networks.csv")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
