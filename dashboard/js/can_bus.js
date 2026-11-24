/**
 * Industry-Grade 16S BMS Digital Twin - CAN Communication Engine
 * ==============================================================
 * 
 * Implements an automotive-grade 500 kbit/s Classic CAN network monitor
 * reflecting the hardware design (ESP32-S3 TWAI + TI ISO1042DWRQ1 isolated transceiver).
 * 
 * Message Matrix:
 * - 0x100: BMS_Pack_Summary (10 Hz, 8 bytes)
 * - 0x101: BMS_Cell_Voltages_1_4 (10 Hz, 8 bytes)
 * - 0x102: BMS_Cell_Voltages_5_8 (10 Hz, 8 bytes)
 * - 0x103: BMS_Cell_Voltages_9_12 (10 Hz, 8 bytes)
 * - 0x104: BMS_Cell_Voltages_13_16 (10 Hz, 8 bytes)
 * - 0x105: BMS_Temperatures (10 Hz, 8 bytes)
 * - 0x106: BMS_Power_Limits_SOP (10 Hz, 8 bytes)
 * - 0x107: BMS_BDU_Contactors (10 Hz, 8 bytes)
 * - 0x108: BMS_Diagnostics_DTC (10 Hz, 8 bytes)
 * - 0x180: VCU_Heartbeat_Rx (Incoming supervisory command from Vehicle Control Unit)
 */

class BMSCANBusMonitor {
    constructor(engine) {
        this.engine = engine;
        this.baudRate = 500000; // 500 kbit/s
        this.busLoadPercent = 28.4; // Realistic ~28% bus load at 10 Hz broadcast
        this.busStatus = "OPERATIONAL"; // OPERATIONAL, BUS_OFF, ERROR_WARNING, ERROR_PASSIVE
        this.history = [];
        this.maxHistory = 80;
        this.filterId = "ALL";
        this.paused = false;

        // Connected Network Nodes
        this.nodes = [
            { id: "NODE_CMU", name: "CMU (TI BQ76952 AFE)", type: "Sensor Node", status: "ONLINE", rate: "10 Hz", txCount: 0 },
            { id: "NODE_PMU", name: "PMU (Kelvin Shunt)", type: "Measurement", status: "ONLINE", rate: "10 Hz", txCount: 0 },
            { id: "NODE_BMU", name: "BMU (ESP32-S3 Core)", type: "Supervisory Master", status: "ONLINE", rate: "10 Hz", txCount: 0 },
            { id: "NODE_BDU", name: "BDU (Contactor Driver)", type: "Actuator Node", status: "ONLINE", rate: "10 Hz", txCount: 0 },
            { id: "NODE_VCU", name: "VCU / External Load", type: "Vehicle Master", status: "ONLINE", rate: "10 Hz", txCount: 0 }
        ];

        this.lastBroadcastTime = 0.0;
    }

    /**
     * Serializes 16-bit unsigned integers into big-endian byte pairs.
     */
    _encodeU16(val, scale = 1.0) {
        const raw = Math.max(0, Math.min(65535, Math.round(val * scale)));
        return [(raw >> 8) & 0xFF, raw & 0xFF];
    }

    /**
     * Serializes 16-bit signed integers into big-endian byte pairs.
     */
    _encodeI16(val, scale = 1.0) {
        let raw = Math.round(val * scale);
        if (raw < 0) raw = 65536 + raw;
        raw = Math.max(0, Math.min(65535, raw));
        return [(raw >> 8) & 0xFF, raw & 0xFF];
    }

    /**
     * Converts a byte array into a hex string (e.g. "0A 3F 00 FF ...").
     */
    _toHex(bytes) {
        return bytes.map(b => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
    }

    /**
     * Generates standard periodic CAN frames from current simulation state.
     */
    update(simTime_s) {
        if (this.paused) return;

        // Check if CAN communication has been faulted
        if (!this.engine.canBusActive || this.engine.canDropFault || this.engine.injectedFaults.canLoss) {
            this.busStatus = "BUS_OFF";
            this.busLoadPercent = 0.0;
            this.nodes.forEach(n => {
                if (n.id !== "NODE_VCU") n.status = "TIMEOUT_OFFLINE";
            });
            return;
        } else {
            this.busStatus = "OPERATIONAL";
            this.busLoadPercent = 28.5 + (Math.sin(simTime_s * 2) * 1.5);
            this.nodes.forEach(n => n.status = "ONLINE");
        }

        // Broadcast at 10 Hz (every 100 ms)
        if (simTime_s - this.lastBroadcastTime < 0.10) {
            return;
        }
        this.lastBroadcastTime = simTime_s;

        const telemetry = this.engine.getTelemetry();
        const p = telemetry.pack;
        const b = telemetry.bdu;
        const cells = telemetry.cells;
        const frames = [];

        // 1. Frame 0x100: BMS_Pack_Summary
        // Bytes 0-1: Pack Voltage (0.1 V/bit)
        // Bytes 2-3: Pack Current (0.1 A/bit, signed)
        // Byte 4: SOC (0.5 %/bit)
        // Byte 5: SOH (0.5 %/bit)
        // Byte 6: BDU State Enum
        // Byte 7: State of Safety (SOS) Enum
        const vBytes = this._encodeU16(p.voltage_v, 10.0);
        const iBytes = this._encodeI16(p.current_a, 10.0);
        const socByte = Math.round(p.soc_percent * 2.0);
        const sohByte = Math.round(p.soh_percent * 2.0);
        const bduByte = ["OPEN", "PRECHARGE", "CLOSED", "FAULT", "RECOVERY"].indexOf(b.state);
        const sosByte = ["NORMAL", "WARNING", "FAULT", "UNKNOWN"].indexOf(telemetry.sos.state);

        const payload100 = [vBytes[0], vBytes[1], iBytes[0], iBytes[1], socByte, sohByte, bduByte, sosByte];
        frames.push({
            id: "0x100",
            name: "BMS_Pack_Summary",
            sender: "NODE_BMU",
            dlc: 8,
            payload: payload100,
            hex: this._toHex(payload100),
            decode: `V_pack: ${p.voltage_v.toFixed(1)}V, I: ${p.current_a.toFixed(1)}A, SOC: ${p.soc_percent.toFixed(1)}%, State: ${b.state}`
        });

        // 2. Cell Voltage Frames (0x101 - 0x104): 4 cells per frame, 1 mV/bit
        for (let group = 0; group < 4; group++) {
            const startIdx = group * 4;
            const groupCells = cells.slice(startIdx, startIdx + 4);
            const payload = [];

            groupCells.forEach(c => {
                const rawV = isNaN(c.voltage_v) ? 0 : this._encodeU16(c.voltage_v, 1000.0);
                payload.push(rawV[0], rawV[1]);
            });

            const frameId = "0x" + (0x101 + group).toString(16).toUpperCase();
            frames.push({
                id: frameId,
                name: `BMS_Cell_Voltages_${startIdx + 1}_${startIdx + 4}`,
                sender: "NODE_CMU",
                dlc: 8,
                payload: payload,
                hex: this._toHex(payload),
                decode: groupCells.map(c => `C${c.index}:${isNaN(c.voltage_v) ? "ERR" : c.voltage_v.toFixed(3)}V`).join(", ")
            });
        }

        // 3. Frame 0x105: BMS_Temperatures
        // TS1, TS2, TS3, BoardTemp (0.5 °C offset -40 °C)
        const t1 = Math.round((telemetry.stackTemperatures_c[0] + 40.0) * 2.0);
        const t2 = isNaN(telemetry.stackTemperatures_c[1]) ? 0xFF : Math.round((telemetry.stackTemperatures_c[1] + 40.0) * 2.0);
        const t3 = Math.round((telemetry.stackTemperatures_c[2] + 40.0) * 2.0);
        const tb = Math.round((telemetry.boardTemperature_c + 40.0) * 2.0);
        const payload105 = [t1, t2, t3, tb, 0x00, 0x00, 0x00, 0x00];
        frames.push({
            id: "0x105",
            name: "BMS_Temperatures",
            sender: "NODE_CMU",
            dlc: 8,
            payload: payload105,
            hex: this._toHex(payload105),
            decode: `TS1: ${telemetry.stackTemperatures_c[0].toFixed(1)}°C, TS2: ${isNaN(telemetry.stackTemperatures_c[1]) ? "FAULT" : telemetry.stackTemperatures_c[1].toFixed(1) + "°C"}, TS3: ${telemetry.stackTemperatures_c[2].toFixed(1)}°C`
        });

        // 4. Frame 0x106: BMS_Power_Limits_SOP
        const sop = telemetry.sop;
        const dischPwrKw = this._encodeU16(sop.maxDischargePower_w / 1000.0, 100.0);
        const chgPwrKw = this._encodeU16(sop.maxChargePower_w / 1000.0, 100.0);
        const derate = Math.round(sop.deratingFactor * 100.0);
        const payload106 = [dischPwrKw[0], dischPwrKw[1], chgPwrKw[0], chgPwrKw[1], derate, 0x00, 0x00, 0x00];
        frames.push({
            id: "0x106",
            name: "BMS_Power_Limits_SOP",
            sender: "NODE_BMU",
            dlc: 8,
            payload: payload106,
            hex: this._toHex(payload106),
            decode: `Max Disch: ${(sop.maxDischargePower_w / 1000).toFixed(1)} kW, Max Chg: ${(sop.maxChargePower_w / 1000).toFixed(1)} kW, Derate: ${(sop.deratingFactor * 100).toFixed(0)}%`
        });

        // 5. Frame 0x107: BMS_BDU_Contactors
        const c = b.contactors;
        const coilBits = (c.mainPositive ? 1 : 0) | ((c.mainNegative ? 1 : 0) << 1) | ((c.precharge ? 1 : 0) << 2);
        const fbBits = (c.feedbackPos ? 1 : 0) | ((c.feedbackNeg ? 1 : 0) << 1) | ((c.feedbackPre ? 1 : 0) << 2);
        const permitBit = b.bmsPermit ? 1 : 0;
        const vBusBytes = this._encodeU16(b.busVoltage_v, 10.0);
        const payload107 = [coilBits, fbBits, permitBit, vBusBytes[0], vBusBytes[1], 0x00, 0x00, 0x00];
        frames.push({
            id: "0x107",
            name: "BMS_BDU_Contactors",
            sender: "NODE_BDU",
            dlc: 8,
            payload: payload107,
            hex: this._toHex(payload107),
            decode: `Coils[+:${c.mainPositive ? 1 : 0}, -:${c.mainNegative ? 1 : 0}, Pre:${c.precharge ? 1 : 0}], Permit:${permitBit}, V_bus:${b.busVoltage_v.toFixed(1)}V`
        });

        // 6. Frame 0x108: BMS_Diagnostics_DTC
        const activeFaults = telemetry.diagnostics.activeFaults;
        const faultCount = activeFaults.length;
        const dtc1 = faultCount > 0 ? activeFaults[0].charCodeAt(0) : 0;
        const dtc2 = faultCount > 1 ? activeFaults[1].charCodeAt(0) : 0;
        const payload108 = [faultCount, dtc1, dtc2, 0x00, 0x00, 0x00, 0x00, 0x00];
        frames.push({
            id: "0x108",
            name: "BMS_Diagnostics_DTC",
            sender: "NODE_BMU",
            dlc: 8,
            payload: payload108,
            hex: this._toHex(payload108),
            decode: `Active Faults: ${faultCount} (${activeFaults.join(", ") || "NO_FAULTS"})`
        });

        // Add timestamps and store in history
        const timestamp = new Date().toISOString().substring(11, 23);
        frames.forEach(f => {
            f.time_s = simTime_s.toFixed(2);
            f.timestamp = timestamp;
            this.history.unshift(f);

            // Increment sender node counter
            const node = this.nodes.find(n => n.id === f.sender);
            if (node) node.txCount++;
        });

        if (this.history.length > this.maxHistory) {
            this.history.length = this.maxHistory;
        }
    }

    /**
     * Returns filtered message history.
     */
    getMessages() {
        if (this.filterId === "ALL") {
            return this.history;
        }
        return this.history.filter(m => m.id === this.filterId);
    }

    clear() {
        this.history = [];
    }
}

// Export for Node and Browser environments
if (typeof module !== "undefined" && module.exports) {
    module.exports = { BMSCANBusMonitor };
}
if (typeof window !== "undefined") {
    window.BMSCANBusMonitor = BMSCANBusMonitor;
}
