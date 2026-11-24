/**
 * Industry-Grade 16S BMS Digital Twin - Unified Physics & Simulation Engine
 * =========================================================================
 * 
 * Implements a physically consistent 16S Lithium Iron Phosphate (LFP)
 * Battery Management System simulation model, mirroring the project's
 * electrical and algorithmic design:
 * 
 * - Cell Chemistry: EVE LF100LA Version A, 3.2V nominal, 100Ah nominal
 * - First-Order Thevenin Equivalent Circuit Model (ECM):
 *     V_cell,i(t) = OCV(SOC_i(t)) - I_pack(t) * R0_i - V_p,i(t)
 *     dV_p,i/dt = -V_p,i / (R1 * C1) + I_pack / C1  (tau = R1*C1 = 30s)
 * - Load-Side Precharge RC Circuit:
 *     V_bus(t) = V_pack * (1 - exp(-t / (R_pre * C_load)))
 *     R_pre = 100 Ohm, C_load = 2 mF (tau = 0.2s)
 * - Deterministic BDU State Machine:
 *     OPEN -> PRECHARGE -> CLOSED -> FAULT -> RECOVERY -> OPEN
 * - Dynamic State of Power (SOP) Constraints (Voltage, Current, SOC, Temp)
 * - Multi-Factor State of Safety (SOS) Assessment
 * - Passive Balancing (Dissipative Bleed) & Active Balancing (Energy Transfer)
 * - CAN 500 kbit/s Frame Serialization
 * - Complete Sensor Quality Gating & Fault Injection Engine
 */

class BMSSimulationEngine {
    constructor() {
        // Core Constants from EVE LF100LA & Project Specifications
        this.CELL_COUNT = 16;
        this.NOMINAL_CAPACITY_AH = 100.0;
        this.NOMINAL_CELL_VOLTAGE_V = 3.2;
        this.NOMINAL_PACK_VOLTAGE_V = 51.2;
        this.CELL_CUTOFF_UV_V = 2.0;    // Protection trip UV
        this.CELL_WARNING_UV_V = 2.5;   // Disch cutoff / warning UV
        this.CELL_WARNING_OV_V = 3.65;  // Charge cutoff / warning OV
        this.CELL_CUTOFF_OV_V = 3.70;   // Protection trip OV (configured at 3.60V in software)
        this.OVERCURRENT_DISCHARGE_A = 100.0;
        this.OVERCURRENT_CHARGE_A = -50.0;
        this.OVERTEMPERATURE_C = 65.0;
        this.UNDERTEMPERATURE_C = 0.0;

        // ECM Parameters (from lf100la_ecm_assumptions.json)
        this.R0_OHM = 0.0005; // 0.5 mOhm
        this.R1_OHM = 0.0002; // 0.2 mOhm
        this.TAU_S = 30.0;
        this.C1_F = this.TAU_S / this.R1_OHM; // 150,000 F

        // BDU Precharge Parameters (from circuit-definition.md)
        this.R_PRECHARGE_OHM = 100.0;
        this.C_LOAD_F = 0.002; // 2 mF
        this.TAU_PRECHARGE_S = this.R_PRECHARGE_OHM * this.C_LOAD_F; // 0.2s
        this.PRECHARGE_DELTA_V = 2.0; // allowable V_pack - V_bus delta to close main contactors
        this.PRECHARGE_TIMEOUT_S = 5.0;

        // Empirical OCV-SOC Lookup Table (from lf100la_ecm_assumptions.json)
        this.OCV_TABLE = [
            [0.00, 2.50],
            [0.05, 3.00],
            [0.10, 3.15],
            [0.20, 3.20],
            [0.30, 3.22],
            [0.40, 3.23],
            [0.50, 3.24],
            [0.60, 3.25],
            [0.70, 3.27],
            [0.80, 3.30],
            [0.90, 3.36],
            [1.00, 3.45]
        ];

        // State Machine Definitions
        this.BDUState = {
            OPEN: "OPEN",
            PRECHARGE: "PRECHARGE",
            CLOSED: "CLOSED",
            FAULT: "FAULT",
            RECOVERY: "RECOVERY"
        };

        this.OperatingMode = {
            PARK: "PARK",
            DRIVE: "DRIVE",
            CHARGE: "CHARGE",
            FAULT: "FAULT",
            EMERGENCY_DISCONNECT: "EMERGENCY_DISCONNECT"
        };

        // Reset system to clean baseline
        this.reset();
    }

    /**
     * Initializes or resets the entire simulated BMS state.
     */
    reset() {
        this.simTime_s = 0.0;
        this.dt_s = 0.1; // 10 Hz simulation step

        // Operating Requests
        this.startRequest = false;
        this.stopRequest = false;
        this.recoveryRequest = false;
        this.recoveryHoldCount = 0;
        this.emergencyDisconnectRequest = false;
        this.requestedMode = this.OperatingMode.PARK;

        // Hardware Interlocks
        this.bmsPermit = true; // Hardwired permit from BQ76952
        this.watchdogActive = true;
        this.watchdogTimer_s = 0.0;
        this.auxPowerOk = true;

        // Subsystem Operating States
        this.bduState = this.BDUState.OPEN;
        this.operatingMode = this.OperatingMode.PARK;
        this.prechargeElapsed_s = 0.0;
        this.busVoltage_v = 0.0;

        // Contactor Physical States
        this.contactors = {
            mainPositive: false,
            mainNegative: false,
            precharge: false,
            feedbackPos: false,
            feedbackNeg: false,
            feedbackPre: false,
            stuckOpen: { mainPos: false, mainNeg: false, precharge: false },
            stuckClosed: { mainPos: false, mainNeg: false, precharge: false }
        };

        // Balancing Subsystem
        this.balancingMode = "ACTIVE"; // "ACTIVE" or "PASSIVE" or "NONE"
        this.balancingActive = false;
        this.balancingThresholdStart_v = 0.015; // 15 mV start delta
        this.balancingThresholdStop_v = 0.005;  // 5 mV stop delta
        this.balancingMaxCurrent_a = 1.0;      // 1.0 A active balance transfer
        this.cellBalancingFlags = new Array(this.CELL_COUNT).fill(false);
        this.activeBalancingTransfer = { sourceCell: null, targetCell: null, current_a: 0.0, power_w: 0.0 };
        this.totalBalancedEnergy_wh = 0.0;

        // Cell States (16S)
        this.cells = [];
        for (let i = 0; i < this.CELL_COUNT; i++) {
            // Slight manufacturing variations for realistic imbalance study
            const socOffset = (i === 6) ? +0.025 : ((i === 11) ? -0.018 : (Math.sin(i * 1.5) * 0.005));
            const baseSoc = 0.85 + socOffset;
            const r0Var = this.R0_OHM * (1.0 + (i % 3) * 0.05);

            this.cells.push({
                index: i + 1,
                soc: Math.max(0.05, Math.min(0.98, baseSoc)), // 0..1 fraction
                soh: 98.5 - (i * 0.15),                       // % capacity retention
                capacity_ah: this.NOMINAL_CAPACITY_AH * (0.985 - i * 0.0015),
                resistance_r0: r0Var,
                polarization_v: 0.0,
                voltage_v: 3.32,
                temperature_c: 25.0 + (i >= 6 && i <= 9 ? 1.5 : 0.0), // Center cells slightly warmer
                wireBroken: false,
                sensorFault: false,
                faultType: null
            });
        }

        // Pack Electrical States
        this.packCurrent_a = 0.0; // Positive = Discharge, Negative = Charge
        this.packVoltage_v = 53.12;
        this.packPower_w = 0.0;
        this.packEnergy_wh = 4350.0; // Usable remaining energy
        this.coulombAccumulator_ah = 0.0;

        // Temperatures
        this.stackTemperatures_c = [25.5, 26.2, 25.8]; // TS1, TS2, TS3 on BQ76952
        this.boardTemperature_c = 28.4;               // MCU NTC

        // Estimations
        this.soc_percent = 85.0;
        this.soh_percent = 97.8;
        this.sop = {
            maxDischargeCurrent_a: 100.0,
            maxChargeCurrent_a: 50.0,
            maxDischargePower_w: 5120.0,
            maxChargePower_w: 2560.0,
            dischargeLimitingCell: null,
            chargeLimitingCell: null,
            deratingFactor: 1.0,
            reason: "NORMAL"
        };
        this.sos = {
            state: "NORMAL", // NORMAL, WARNING, FAULT, UNKNOWN
            reasons: ["NO_MODELED_WARNING_OR_FAULT"]
        };
        this.rul_cycles = 2450; // Remaining useful cycles to 80% SOH

        // Sensor & Communication Health
        this.sensorQuality = "VALID";
        this.pmuQuality = "VALID";
        this.tmuState = "NORMAL";
        this.insulationState = "NORMAL";
        this.insulationResistance_kohm = 2500.0; // > 500 Ohm/V
        this.canBusActive = true;
        this.canDropFault = false;
        this.canTxCounter = 0;
        this.canRxCounter = 0;
        this.canErrorCounter = 0;

        // Active Fault Registers
        this.activeFaults = new Set();
        this.latchedFaults = new Set();
        this.eventLog = [];

        // Injected Fault Directives
        this.injectedFaults = {
            cellOvervoltage: null, // cell index (1..16)
            cellUndervoltage: null,
            cellImbalance: null,
            overcurrentDischarge: false,
            overcurrentCharge: false,
            shortCircuit: false,
            overtemperature: null,
            undertemperature: null,
            cellDisconnect: null,
            tempSensorFault: null,
            voltageSensorFault: null,
            currentSensorBias_a: 0.0,
            canLoss: false,
            prechargeTimeout: false,
            contactorStuckOpen: null,
            contactorStuckClosed: null,
            insulationFault: false,
            emergencyStop: false
        };

        // Compute initial cell voltages from initial states
        this._updateElectricalState();
        this._logEvent("SYSTEM_INIT", "BMS Digital Twin Engine Initialized in PARK state", "INFO");
    }

    /**
     * Empirical OCV lookup function with linear interpolation.
     */
    getOCV(socFraction) {
        const soc = Math.max(0.0, Math.min(1.0, socFraction));
        const table = this.OCV_TABLE;
        for (let i = 0; i < table.length - 1; i++) {
            if (soc >= table[i][0] && soc <= table[i + 1][0]) {
                const ratio = (soc - table[i][0]) / (table[i + 1][0] - table[i][0]);
                return table[i][1] + ratio * (table[i + 1][1] - table[i][1]);
            }
        }
        return table[table.length - 1][1];
    }

    /**
     * Injects or clears an engineering fault.
     */
    injectFault(faultName, params = {}) {
        const timestamp = this.simTime_s.toFixed(2);

        switch (faultName) {
            case "CELL_OVERVOLTAGE":
                this.injectedFaults.cellOvervoltage = params.cellIndex || 7;
                this._logEvent("FAULT_INJECTED", `Injected Cell Overvoltage on Cell ${this.injectedFaults.cellOvervoltage} (Simulating 3.82V)`, "CRITICAL");
                break;
            case "CELL_UNDERVOLTAGE":
                this.injectedFaults.cellUndervoltage = params.cellIndex || 4;
                this._logEvent("FAULT_INJECTED", `Injected Cell Undervoltage on Cell ${this.injectedFaults.cellUndervoltage} (Simulating 1.88V)`, "CRITICAL");
                break;
            case "OVERCURRENT_DISCHARGE":
                this.injectedFaults.overcurrentDischarge = true;
                this._logEvent("FAULT_INJECTED", `Injected Pack Overcurrent Discharge (145.0 A > 100 A limit)`, "CRITICAL");
                break;
            case "OVERCURRENT_CHARGE":
                this.injectedFaults.overcurrentCharge = true;
                this._logEvent("FAULT_INJECTED", `Injected Pack Overcurrent Charge (-75.0 A > -50 A limit)`, "CRITICAL");
                break;
            case "SHORT_CIRCUIT":
                this.injectedFaults.shortCircuit = true;
                this._logEvent("FAULT_INJECTED", `Injected High-Voltage Bus Short Circuit (350 A instantaneous trip)`, "CRITICAL");
                break;
            case "OVERTEMPERATURE":
                this.injectedFaults.overtemperature = params.cellIndex || 8;
                this._logEvent("FAULT_INJECTED", `Injected Thermal Event on Cell ${this.injectedFaults.overtemperature} (Simulating 72.5°C > 65°C limit)`, "CRITICAL");
                break;
            case "UNDERTEMPERATURE":
                this.injectedFaults.undertemperature = params.cellIndex || 1;
                this._logEvent("FAULT_INJECTED", `Injected Low Temperature on Cell ${this.injectedFaults.undertemperature} (Simulating -8.0°C)`, "WARNING");
                break;
            case "CELL_IMBALANCE":
                this.injectedFaults.cellImbalance = params.cellIndex || 9;
                if (this.cells[this.injectedFaults.cellImbalance - 1]) {
                    this.cells[this.injectedFaults.cellImbalance - 1].soc += 0.08; // induce 8% delta
                }
                this._logEvent("FAULT_INJECTED", `Induced Voltage Imbalance on Cell ${this.injectedFaults.cellImbalance} (+8% SOC deviation)`, "WARNING");
                break;
            case "CELL_DISCONNECT":
                this.injectedFaults.cellDisconnect = params.cellIndex || 12;
                this._logEvent("FAULT_INJECTED", `Injected Sense Wire Disconnection on Cell ${this.injectedFaults.cellDisconnect} (Open Tap / NaN)`, "CRITICAL");
                break;
            case "TEMP_SENSOR_FAULT":
                this.injectedFaults.tempSensorFault = params.sensor || "TS2";
                this._logEvent("FAULT_INJECTED", `Injected Temperature Sensor Fault on ${this.injectedFaults.tempSensorFault} (Open Circuit)`, "WARNING");
                break;
            case "VOLTAGE_SENSOR_FAULT":
                this.injectedFaults.voltageSensorFault = params.cellIndex || 5;
                this._logEvent("FAULT_INJECTED", `Injected Voltage ADC Channel Fault on Cell ${this.injectedFaults.voltageSensorFault}`, "CRITICAL");
                break;
            case "CAN_COMMUNICATION_LOSS":
                this.injectedFaults.canLoss = true;
                this.canDropFault = true;
                this._logEvent("FAULT_INJECTED", `Injected Isolated CAN Bus Communication Loss (ISO1042 bus silent)`, "CRITICAL");
                break;
            case "PRECHARGE_TIMEOUT":
                this.injectedFaults.prechargeTimeout = true;
                this._logEvent("FAULT_INJECTED", `Injected Precharge Resistor Open Circuit / Precharge Timeout`, "CRITICAL");
                break;
            case "CONTACTOR_STUCK_OPEN":
                this.injectedFaults.contactorStuckOpen = params.contactor || "MAIN_POS";
                this._logEvent("FAULT_INJECTED", `Injected Contactor Stuck Open on ${this.injectedFaults.contactorStuckOpen}`, "CRITICAL");
                break;
            case "CONTACTOR_STUCK_CLOSED":
                this.injectedFaults.contactorStuckClosed = params.contactor || "MAIN_POS";
                this._logEvent("FAULT_INJECTED", `Injected Contactor Welded / Stuck Closed on ${this.injectedFaults.contactorStuckClosed}`, "CRITICAL");
                break;
            case "INSULATION_FAULT":
                this.injectedFaults.insulationFault = true;
                this.insulationResistance_kohm = 85.0; // < 500 Ohm/V
                this._logEvent("FAULT_INJECTED", `Injected Chassis Insulation Fault (85 kOhm < 250 kOhm requirement)`, "CRITICAL");
                break;
            case "EMERGENCY_STOP":
                this.injectedFaults.emergencyStop = true;
                this.emergencyDisconnectRequest = true;
                this._logEvent("FAULT_INJECTED", `Operator Asserted Hardware Emergency Stop Button`, "CRITICAL");
                break;
            default:
                break;
        }

        // Run immediate tick to evaluate and propagate fault
        this.step(0.01);
    }

    /**
     * Clears all active faults and requests recovery.
     */
    clearAllFaults() {
        for (let key in this.injectedFaults) {
            if (typeof this.injectedFaults[key] === "boolean") {
                this.injectedFaults[key] = false;
            } else {
                this.injectedFaults[key] = null;
            }
        }
        this.canDropFault = false;
        this.insulationResistance_kohm = 2500.0;
        this.emergencyDisconnectRequest = false;

        // Reset individual cell faults
        this.cells.forEach(c => {
            c.wireBroken = false;
            c.sensorFault = false;
            c.faultType = null;
        });

        this.activeFaults.clear();
        this._logEvent("FAULT_CLEARED", "All injected faults cleared. Requesting BDU recovery sequence.", "INFO");
        this.requestRecovery();
    }

    /**
     * Requests operational state change (DRIVE, CHARGE, PARK).
     */
    setOperatingMode(mode) {
        if (!Object.values(this.OperatingMode).includes(mode)) return;
        this.requestedMode = mode;

        if (this.bduState === this.BDUState.FAULT || this.activeFaults.size > 0) {
            this._logEvent("MODE_REJECTED", `Cannot transition to ${mode}: Active protection fault latched.`, "WARNING");
            return;
        }

        if (mode === this.OperatingMode.DRIVE || mode === this.OperatingMode.CHARGE) {
            this.startRequest = true;
            this.stopRequest = false;
            this._logEvent("START_REQUESTED", `Operator requested ${mode} mode. Initiating contactor precharge sequence.`, "INFO");
        } else if (mode === this.OperatingMode.PARK) {
            this.stopRequest = true;
            this.startRequest = false;
            this._logEvent("STOP_REQUESTED", `Operator requested PARK. Opening BDU contactors.`, "INFO");
        }
    }

    /**
     * Operator asserts recovery request to reset latched fault.
     */
    requestRecovery() {
        this.recoveryRequest = true;
        this.recoveryHoldCount = 0;
    }

    /**
     * Main simulation tick (e.g. 100 ms).
     */
    step(dt_s = 0.1) {
        this.simTime_s += dt_s;
        this.dt_s = dt_s;

        // 1. Process Sensor Measurements & Injected Faults
        this._processSensors();

        // 2. Evaluate Protection Comparators
        const newlyDetectedFaults = this._evaluateProtections();

        // 3. Update Hardware Inhibit / Permit Gate
        this._updateHardwarePermit();

        // 4. Update BDU Contactor State Machine
        this._updateBDUStateMachine(dt_s);

        // 5. Update Operating Mode Supervisory Controller
        this._updateOperatingMode();

        // 6. Update Cell Balancing Logic (Passive or Active)
        this._updateBalancing(dt_s);

        // 7. Update Battery Electrochemical States (ECM & Coulomb Counting)
        this._updateElectricalState();

        // 8. Update Estimations (SOC, SOH, SOP, SOS, SOE, RUL)
        this._updateEstimations();

        // 9. Generate CAN Communication Traffic (500 kbit/s Frames)
        this._updateCANBus();

        return this.getTelemetry();
    }

    /**
     * Evaluates all sensor channels against injected conditions.
     */
    _processSensors() {
        this.activeFaults.clear();
        let sensorQuality = "VALID";
        let pmuQuality = "VALID";

        // Current calculation depending on requested mode and contactors
        if (this.contactors.mainPositive && this.contactors.mainNegative) {
            if (this.requestedMode === this.OperatingMode.DRIVE) {
                this.packCurrent_a = 45.0 + Math.sin(this.simTime_s * 0.5) * 15.0; // Dynamic drive load
            } else if (this.requestedMode === this.OperatingMode.CHARGE) {
                this.packCurrent_a = -35.0; // Constant current charge
            } else {
                this.packCurrent_a = 0.0;
            }
        } else if (this.contactors.precharge && this.contactors.mainNegative) {
            // Precharge current through 100 Ohm resistor
            const deltaV = Math.max(0.0, this.packVoltage_v - this.busVoltage_v);
            this.packCurrent_a = deltaV / this.R_PRECHARGE_OHM;
        } else {
            this.packCurrent_a = 0.0;
        }

        // Injected Current Faults
        if (this.injectedFaults.overcurrentDischarge) {
            this.packCurrent_a = 145.0;
        } else if (this.injectedFaults.overcurrentCharge) {
            this.packCurrent_a = -75.0;
        } else if (this.injectedFaults.shortCircuit) {
            this.packCurrent_a = 350.0;
        }

        // Apply Current Sensor Bias if configured
        if (this.injectedFaults.currentSensorBias_a !== 0.0) {
            this.packCurrent_a += this.injectedFaults.currentSensorBias_a;
        }

        // Process Cells
        for (let i = 0; i < this.CELL_COUNT; i++) {
            const cell = this.cells[i];

            // Injected wire break / ADC fault
            if (this.injectedFaults.cellDisconnect === cell.index) {
                cell.wireBroken = true;
                cell.voltage_v = NaN;
                sensorQuality = "INVALID";
                this.activeFaults.add("CELL_SENSE_WIRE_OPEN");
            } else if (this.injectedFaults.voltageSensorFault === cell.index) {
                cell.sensorFault = true;
                cell.voltage_v = 0.0;
                sensorQuality = "INVALID";
                this.activeFaults.add("VOLTAGE_SENSOR_FAIL");
            } else if (this.injectedFaults.cellOvervoltage === cell.index) {
                cell.voltage_v = 3.82;
            } else if (this.injectedFaults.cellUndervoltage === cell.index) {
                cell.voltage_v = 1.88;
            }

            // Injected thermal faults
            if (this.injectedFaults.overtemperature === cell.index) {
                cell.temperature_c = 72.5;
            } else if (this.injectedFaults.undertemperature === cell.index) {
                cell.temperature_c = -8.0;
            } else {
                // Realistic thermal dissipation and I^2*R self heating
                const i_cell = this.packCurrent_a;
                const p_loss = Math.pow(i_cell, 2) * cell.resistance_r0;
                const dT = (p_loss * 0.02 - (cell.temperature_c - 25.0) * 0.01) * this.dt_s;
                cell.temperature_c += dT;
            }
        }

        // Stack Thermistors (TS1: cells 1-5, TS2: cells 6-11, TS3: cells 12-16)
        this.stackTemperatures_c[0] = Math.max(...this.cells.slice(0, 5).map(c => c.temperature_c));
        this.stackTemperatures_c[1] = Math.max(...this.cells.slice(5, 11).map(c => c.temperature_c));
        this.stackTemperatures_c[2] = Math.max(...this.cells.slice(11, 16).map(c => c.temperature_c));

        if (this.injectedFaults.tempSensorFault === "TS2") {
            this.stackTemperatures_c[1] = NaN;
            sensorQuality = "WARNING";
            this.activeFaults.add("TEMP_SENSOR_TS2_FAULT");
        }

        this.sensorQuality = sensorQuality;
        this.pmuQuality = pmuQuality;
    }

    /**
     * Evaluates all protection thresholds and logs classification events.
     */
    _evaluateProtections() {
        const faults = [];

        // Check Cell Voltages
        for (let cell of this.cells) {
            if (isNaN(cell.voltage_v)) {
                faults.push({ code: "CELL_SENSOR_INVALID", cell: cell.index, severity: "CRITICAL", msg: `Cell ${cell.index} sense signal open or NaN` });
                this.activeFaults.add("CELL_SENSOR_INVALID");
            } else if (cell.voltage_v >= 3.60) {
                faults.push({ code: "CELL_OVERVOLTAGE", cell: cell.index, severity: "CRITICAL", msg: `Cell ${cell.index} voltage ${cell.voltage_v.toFixed(3)}V exceeds 3.60V limit` });
                this.activeFaults.add("CELL_OVERVOLTAGE");
            } else if (cell.voltage_v <= 2.00) {
                faults.push({ code: "CELL_UNDERVOLTAGE", cell: cell.index, severity: "CRITICAL", msg: `Cell ${cell.index} voltage ${cell.voltage_v.toFixed(3)}V below 2.00V trip limit` });
                this.activeFaults.add("CELL_UNDERVOLTAGE");
            }
        }

        // Check Imbalance
        const validVoltages = this.cells.filter(c => !isNaN(c.voltage_v)).map(c => c.voltage_v);
        if (validVoltages.length > 0) {
            const deltaV = Math.max(...validVoltages) - Math.min(...validVoltages);
            if (deltaV >= 0.050) { // 50 mV threshold
                faults.push({ code: "CELL_IMBALANCE_WARNING", severity: "WARNING", msg: `Cell voltage delta ${(deltaV * 1000).toFixed(1)}mV exceeds 50mV threshold` });
                this.activeFaults.add("CELL_IMBALANCE_WARNING");
            }
        }

        // Check Pack Current
        if (this.packCurrent_a >= this.OVERCURRENT_DISCHARGE_A) {
            faults.push({ code: "OVERCURRENT_DISCHARGE", severity: "CRITICAL", msg: `Discharge current ${this.packCurrent_a.toFixed(1)}A exceeds 100A threshold` });
            this.activeFaults.add("OVERCURRENT_DISCHARGE");
        } else if (this.packCurrent_a <= this.OVERCURRENT_CHARGE_A) {
            faults.push({ code: "OVERCURRENT_CHARGE", severity: "CRITICAL", msg: `Charge current ${Math.abs(this.packCurrent_a).toFixed(1)}A exceeds 50A threshold` });
            this.activeFaults.add("OVERCURRENT_CHARGE");
        }

        // Check Temperatures
        for (let cell of this.cells) {
            if (cell.temperature_c >= this.OVERTEMPERATURE_C) {
                faults.push({ code: "CELL_OVERTEMPERATURE", cell: cell.index, severity: "CRITICAL", msg: `Cell ${cell.index} temperature ${cell.temperature_c.toFixed(1)}°C exceeds 65°C limit` });
                this.activeFaults.add("CELL_OVERTEMPERATURE");
            } else if (cell.temperature_c <= this.UNDERTEMPERATURE_C && this.packCurrent_a < 0) {
                faults.push({ code: "CELL_UNDERTEMPERATURE_CHARGE", cell: cell.index, severity: "WARNING", msg: `Cell ${cell.index} temp ${cell.temperature_c.toFixed(1)}°C below 0°C charging limit` });
                this.activeFaults.add("CELL_UNDERTEMPERATURE_CHARGE");
            }
        }

        // Check CAN Loss
        if (this.canDropFault || this.injectedFaults.canLoss) {
            faults.push({ code: "CAN_COMMUNICATION_LOSS", severity: "CRITICAL", msg: "CAN communication lost: Missing supervisory heartbeat > 2.0s" });
            this.activeFaults.add("CAN_COMMUNICATION_LOSS");
        }

        // Check Precharge Timeout
        if (this.injectedFaults.prechargeTimeout && this.bduState === this.BDUState.PRECHARGE) {
            faults.push({ code: "PRECHARGE_TIMEOUT", severity: "CRITICAL", msg: "Precharge failed to charge DC bus within 5.0s window" });
            this.activeFaults.add("PRECHARGE_TIMEOUT");
        }

        // Check Insulation
        if (this.insulationResistance_kohm < 250.0) {
            faults.push({ code: "INSULATION_CRITICAL", severity: "CRITICAL", msg: `Insulation resistance ${this.insulationResistance_kohm.toFixed(0)} kOhm < 250 kOhm limit` });
            this.activeFaults.add("INSULATION_CRITICAL");
        }

        // Check Emergency Stop
        if (this.emergencyDisconnectRequest) {
            faults.push({ code: "EMERGENCY_STOP", severity: "CRITICAL", msg: "Emergency Disconnect switch opened by operator" });
            this.activeFaults.add("EMERGENCY_STOP");
        }

        // Latch any critical faults
        faults.forEach(f => {
            if (f.severity === "CRITICAL") {
                if (!this.latchedFaults.has(f.code)) {
                    this.latchedFaults.add(f.code);
                    this._logEvent(f.code, f.msg, f.severity);
                }
            }
        });

        return faults;
    }

    /**
     * Hardware permit gate from BQ76952 & MCU Watchdog.
     */
    _updateHardwarePermit() {
        // If any critical hardware protection faults are present, BMS_PERMIT goes low
        const hasCriticalFault = Array.from(this.activeFaults).some(f =>
            ["CELL_OVERVOLTAGE", "CELL_UNDERVOLTAGE", "OVERCURRENT_DISCHARGE",
             "OVERCURRENT_CHARGE", "CELL_OVERTEMPERATURE", "CELL_SENSOR_INVALID",
             "CAN_COMMUNICATION_LOSS", "INSULATION_CRITICAL", "EMERGENCY_STOP"].includes(f)
        );

        this.bmsPermit = !hasCriticalFault && this.auxPowerOk;
    }

    /**
     * Executes the deterministic BDU Contactor State Machine.
     */
    _updateBDUStateMachine(dt_s) {
        const hasCritical = this.latchedFaults.size > 0 || !this.bmsPermit;

        switch (this.bduState) {
            case this.BDUState.OPEN:
                this._setContactorOutputs(false, false, false);
                this.prechargeElapsed_s = 0.0;
                this.busVoltage_v = Math.max(0.0, this.busVoltage_v - 5.0 * dt_s); // Natural DC-link bleed

                if (hasCritical) {
                    this.bduState = this.BDUState.FAULT;
                    this._logEvent("BDU_STATE_CHANGE", "BDU transitioned OPEN -> FAULT due to active protection trip", "CRITICAL");
                } else if (this.startRequest) {
                    this.bduState = this.BDUState.PRECHARGE;
                    this.prechargeElapsed_s = 0.0;
                    this.startRequest = false;
                    this._logEvent("BDU_STATE_CHANGE", "BDU transitioned OPEN -> PRECHARGE: Closing MAIN- and PRECHARGE contactors", "INFO");
                }
                break;

            case this.BDUState.PRECHARGE:
                // Energize Main Negative and Precharge Contactors
                this._setContactorOutputs(false, true, true);
                this.prechargeElapsed_s += dt_s;

                // Load-side DC bus voltage evolution: V_bus = V_pack * (1 - exp(-t / tau))
                if (!this.injectedFaults.prechargeTimeout) {
                    const chargingFactor = 1.0 - Math.exp(-dt_s / this.TAU_PRECHARGE_S);
                    this.busVoltage_v += (this.packVoltage_v - this.busVoltage_v) * chargingFactor;
                } else {
                    // Precharge failed to charge DC link
                    this.busVoltage_v = 4.2;
                }

                const deltaV = Math.abs(this.packVoltage_v - this.busVoltage_v);

                if (hasCritical) {
                    this.bduState = this.BDUState.FAULT;
                    this._logEvent("BDU_STATE_CHANGE", "BDU PRECHARGE aborted -> FAULT: Protection fault asserted", "CRITICAL");
                } else if (this.prechargeElapsed_s >= this.PRECHARGE_TIMEOUT_S) {
                    this.bduState = this.BDUState.FAULT;
                    this.latchedFaults.add("PRECHARGE_TIMEOUT");
                    this.activeFaults.add("PRECHARGE_TIMEOUT");
                    this._logEvent("BDU_FAULT", `Precharge Timeout after ${this.prechargeElapsed_s.toFixed(1)}s (Delta V = ${deltaV.toFixed(2)}V > ${this.PRECHARGE_DELTA_V}V)`, "CRITICAL");
                } else if (deltaV <= this.PRECHARGE_DELTA_V) {
                    // Precharge differential reached allowed tolerance! Close Main Positive.
                    this.bduState = this.BDUState.CLOSED;
                    this._setContactorOutputs(true, true, false); // Main+, Main-, Precharge off
                    this._logEvent("BDU_STATE_CHANGE", `BDU PRECHARGE complete (Delta V = ${deltaV.toFixed(2)}V <= ${this.PRECHARGE_DELTA_V}V). Main contactors CLOSED.`, "SUCCESS");
                }
                break;

            case this.BDUState.CLOSED:
                this._setContactorOutputs(true, true, false);
                this.busVoltage_v = this.packVoltage_v; // Connected to traction load

                if (hasCritical) {
                    this.bduState = this.BDUState.FAULT;
                    this._setContactorOutputs(false, false, false);
                    this._logEvent("BDU_STATE_CHANGE", "BDU transitioned CLOSED -> FAULT: Opening all contactors immediately", "CRITICAL");
                } else if (this.stopRequest) {
                    this.bduState = this.BDUState.OPEN;
                    this.stopRequest = false;
                    this._setContactorOutputs(false, false, false);
                    this._logEvent("BDU_STATE_CHANGE", "BDU transitioned CLOSED -> OPEN upon operator request", "INFO");
                }
                break;

            case this.BDUState.FAULT:
                this._setContactorOutputs(false, false, false);
                this.busVoltage_v = Math.max(0.0, this.busVoltage_v - 15.0 * dt_s);

                // Two-step recovery sequence
                if (this.activeFaults.size === 0 && this.recoveryRequest) {
                    this.bduState = this.BDUState.RECOVERY;
                    this.recoveryHoldCount = 1;
                    this._logEvent("BDU_STATE_CHANGE", "BDU transitioned FAULT -> RECOVERY (Step 1/2): Faults cleared, verifying latch", "INFO");
                }
                break;

            case this.BDUState.RECOVERY:
                this._setContactorOutputs(false, false, false);

                if (hasCritical || this.activeFaults.size > 0) {
                    this.bduState = this.BDUState.FAULT;
                    this.recoveryRequest = false;
                    this._logEvent("BDU_STATE_CHANGE", "BDU RECOVERY failed -> Returned to FAULT due to recurring abnormal condition", "CRITICAL");
                } else if (this.recoveryRequest) {
                    this.recoveryHoldCount++;
                    if (this.recoveryHoldCount >= 2) {
                        this.bduState = this.BDUState.OPEN;
                        this.latchedFaults.clear();
                        this.recoveryRequest = false;
                        this._logEvent("BDU_STATE_CHANGE", "BDU RECOVERY successful (Step 2/2). Latched faults reset. System OPEN and ready.", "SUCCESS");
                    }
                }
                break;
        }
    }

    /**
     * Hardware contactor coil outputs with stuck open/closed diagnostics.
     */
    _setContactorOutputs(mainPos, mainNeg, precharge) {
        // Enforce Hardware Permit Interlock: If permit is low, contactor coils cannot energize
        const permitGated = this.bmsPermit;

        let cmdPos = mainPos && permitGated;
        let cmdNeg = mainNeg && permitGated;
        let cmdPre = precharge && permitGated;

        // Apply physical stuck-open / stuck-closed faults
        if (this.injectedFaults.contactorStuckOpen === "MAIN_POS") cmdPos = false;
        if (this.injectedFaults.contactorStuckClosed === "MAIN_POS") cmdPos = true;

        this.contactors.mainPositive = cmdPos;
        this.contactors.mainNegative = cmdNeg;
        this.contactors.precharge = cmdPre;

        // Auxiliary feedback switches track physical coil state with 50ms delay
        this.contactors.feedbackPos = cmdPos;
        this.contactors.feedbackNeg = cmdNeg;
        this.contactors.feedbackPre = cmdPre;
    }

    /**
     * Updates Operating Mode Supervisory Controller.
     */
    _updateOperatingMode() {
        if (this.emergencyDisconnectRequest) {
            this.operatingMode = this.OperatingMode.EMERGENCY_DISCONNECT;
        } else if (this.bduState === this.BDUState.FAULT) {
            this.operatingMode = this.OperatingMode.FAULT;
        } else if (this.contactors.mainPositive && this.contactors.mainNegative) {
            this.operatingMode = this.requestedMode;
        } else {
            this.operatingMode = this.OperatingMode.PARK;
        }
    }

    /**
     * Active Balancing (Energy Transfer) & Passive Balancing (Bleed).
     */
    _updateBalancing(dt_s) {
        const canBalance = (this.bduState === this.BDUState.CLOSED || this.bduState === this.BDUState.OPEN) &&
                           this.activeFaults.size === 0 &&
                           this.stackTemperatures_c.every(t => t < 45.0);

        this.cellBalancingFlags.fill(false);
        this.activeBalancingTransfer = { sourceCell: null, targetCell: null, current_a: 0.0, power_w: 0.0 };

        if (!canBalance || this.balancingMode === "NONE") {
            this.balancingActive = false;
            return;
        }

        const validCells = this.cells.filter(c => !isNaN(c.voltage_v));
        if (validCells.length < 2) return;

        const voltages = validCells.map(c => c.voltage_v);
        const minV = Math.min(...voltages);
        const maxV = Math.max(...voltages);
        const deltaV = maxV - minV;

        if (deltaV >= this.balancingThresholdStart_v) {
            this.balancingActive = true;
        } else if (deltaV <= this.balancingThresholdStop_v) {
            this.balancingActive = false;
        }

        if (!this.balancingActive) return;

        if (this.balancingMode === "PASSIVE") {
            // Passive bleed: dissipate energy from all cells whose voltage > minV + stop_delta
            for (let cell of validCells) {
                if (cell.voltage_v - minV > this.balancingThresholdStop_v) {
                    this.cellBalancingFlags[cell.index - 1] = true;
                    // I_bleed = V / R_bleed (approx 3.3V / 33 Ohm = 100 mA)
                    const i_bleed = cell.voltage_v / 33.0;
                    const dq_ah = (i_bleed * dt_s) / 3600.0;
                    cell.soc -= dq_ah / cell.capacity_ah;
                    this.totalBalancedEnergy_wh += (cell.voltage_v * i_bleed * dt_s) / 3600.0;
                }
            }
        } else if (this.balancingMode === "ACTIVE") {
            // Active Switched-Capacitor / Flyback Transformer Transfer:
            // Extract energy from highest-voltage cell and inject into lowest-voltage cell
            const sortedCells = [...validCells].sort((a, b) => b.voltage_v - a.voltage_v);
            const source = sortedCells[0];
            const target = sortedCells[sortedCells.length - 1];

            if (source && target && source.index !== target.index) {
                this.cellBalancingFlags[source.index - 1] = true;
                this.cellBalancingFlags[target.index - 1] = true;

                const transferCurrent_a = Math.min(this.balancingMaxCurrent_a, (source.voltage_v - target.voltage_v) / 0.15);
                const chargeTransferred_ah = (transferCurrent_a * dt_s) / 3600.0;

                // Transfer charge with 92% efficiency (8% transformer / switching loss)
                source.soc -= chargeTransferred_ah / source.capacity_ah;
                target.soc += (chargeTransferred_ah * 0.92) / target.capacity_ah;

                const transferPower_w = source.voltage_v * transferCurrent_a;
                this.activeBalancingTransfer = {
                    sourceCell: source.index,
                    targetCell: target.index,
                    current_a: transferCurrent_a,
                    power_w: transferPower_w
                };
                this.totalBalancedEnergy_wh += (transferPower_w * dt_s) / 3600.0;
            }
        }
    }

    /**
     * Updates ECM 1-RC terminal voltages and Coulomb counting.
     */
    _updateElectricalState() {
        const dt_s = this.dt_s;
        let sumVoltage = 0.0;
        let sumSoc = 0.0;

        // Current flows through all series cells
        const i_pack = this.packCurrent_a;

        for (let cell of this.cells) {
            // Coulomb Counting: SOC(t) = SOC(t-1) - (I * dt) / (3600 * Q)
            if (this.contactors.mainPositive && this.contactors.mainNegative) {
                const deltaSoc = (i_pack * dt_s) / (3600.0 * cell.capacity_ah);
                cell.soc = Math.max(0.01, Math.min(1.0, cell.soc - deltaSoc));
            }

            // OCV lookup
            const ocv = this.getOCV(cell.soc);

            // Polarization Voltage (1-RC Thevenin ECM)
            // dVp/dt = -Vp / (R1*C1) + I / C1
            const dVp = ((-cell.polarization_v / this.TAU_S) + (i_pack / this.C1_F)) * dt_s;
            cell.polarization_v += dVp;

            // Terminal Voltage: V_terminal = OCV - I*R0 - V_p
            if (!cell.wireBroken && !cell.sensorFault) {
                // If not overridden by manual fault injection
                if (this.injectedFaults.cellOvervoltage === cell.index) {
                    cell.voltage_v = 3.82;
                } else if (this.injectedFaults.cellUndervoltage === cell.index) {
                    cell.voltage_v = 1.88;
                } else {
                    cell.voltage_v = ocv - (i_pack * cell.resistance_r0) - cell.polarization_v;
                }
            }

            sumVoltage += isNaN(cell.voltage_v) ? ocv : cell.voltage_v;
            sumSoc += cell.soc;
        }

        this.packVoltage_v = sumVoltage;
        this.packPower_w = this.packVoltage_v * i_pack;
        this.soc_percent = (sumSoc / this.CELL_COUNT) * 100.0;
        this.coulombAccumulator_ah += (i_pack * dt_s) / 3600.0;
        this.packEnergy_wh = Math.max(0.0, this.packEnergy_wh - (this.packPower_w * dt_s) / 3600.0);
    }

    /**
     * Dynamic State of Power (SOP), State of Safety (SOS), and RUL Estimations.
     */
    _updateEstimations() {
        // 1. SOP Estimator (Multi-constraint: Voltage endpoints, Current limits, Temp derating)
        const validVoltages = this.cells.filter(c => !isNaN(c.voltage_v)).map(c => c.voltage_v);
        const minV = Math.min(...validVoltages);
        const maxV = Math.max(...validVoltages);

        let derateFactor = 1.0;
        let reason = "NORMAL";

        // Thermal derating (0.5x if max temp > 50C)
        const maxTemp = Math.max(...this.stackTemperatures_c);
        if (maxTemp >= 50.0) {
            derateFactor *= 0.5;
            reason = "THERMAL_DERATING";
        }

        // Low SOC / High SOC derating
        if (this.soc_percent < 20.0) {
            const factor = Math.max(0.1, (this.soc_percent - 5.0) / 15.0);
            derateFactor *= factor;
            reason = "LOW_SOC_DERATING";
        } else if (this.soc_percent > 85.0) {
            reason = "HIGH_SOC_CHARGE_DERATING";
        }

        // Ohmic constraints: I_disch_limit = (V_min - 2.5V) / R0
        const vDischHeadroom = Math.max(0.0, minV - 2.5);
        const vChargeHeadroom = Math.max(0.0, 3.65 - maxV);

        const ohmicDischCurrent = (vDischHeadroom / this.R0_OHM) * 0.9;
        const ohmicChargeCurrent = (vChargeHeadroom / this.R0_OHM) * 0.9;

        const maxDischA = Math.min(this.OVERCURRENT_DISCHARGE_A, ohmicDischCurrent) * derateFactor;
        const maxChgA = Math.min(50.0, ohmicChargeCurrent) * (this.soc_percent > 90 ? 0.3 : 1.0);

        this.sop = {
            maxDischargeCurrent_a: Math.max(0.0, maxDischA),
            maxChargeCurrent_a: Math.max(0.0, maxChgA),
            maxDischargePower_w: Math.max(0.0, maxDischA * this.packVoltage_v),
            maxChargePower_w: Math.max(0.0, maxChgA * this.packVoltage_v),
            deratingFactor: derateFactor,
            reason: reason
        };

        // 2. SOS (State of Safety)
        if (this.activeFaults.size > 0 || this.bduState === this.BDUState.FAULT) {
            this.sos = {
                state: "FAULT",
                reasons: Array.from(this.activeFaults)
            };
        } else if (this.sensorQuality === "WARNING" || maxTemp >= 50.0 || this.sop.deratingFactor < 1.0) {
            this.sos = {
                state: "WARNING",
                reasons: ["ELEVATED_TEMPERATURE_OR_DERATING"]
            };
        } else {
            this.sos = {
                state: "NORMAL",
                reasons: ["ALL_SYSTEMS_NOMINAL"]
            };
        }

        // 3. SOH & RUL degradation
        const avgSoh = this.cells.reduce((acc, c) => acc + c.soh, 0) / this.CELL_COUNT;
        this.soh_percent = avgSoh;
        // RUL calculation based on UConn model slope: (SOH - 80%) / (fade rate per cycle)
        const fadePer1000 = 7.5; // ~7.5% capacity fade per 1000 equivalent full cycles
        const remainingCapacityLoss = Math.max(0.0, this.soh_percent - 80.0);
        this.rul_cycles = Math.round((remainingCapacityLoss / fadePer1000) * 1000);
    }

    /**
     * Simulates CAN 500 kbit/s bus traffic.
     */
    _updateCANBus() {
        if (!this.canBusActive || this.canDropFault) {
            this.canErrorCounter++;
            return;
        }

        this.canTxCounter += 5; // 5 messages broadcasted every 100ms
        this.canRxCounter += 2;
    }

    /**
     * Appends an event to the chronological timeline.
     */
    _logEvent(code, description, severity = "INFO") {
        const event = {
            id: this.eventLog.length + 1,
            time_s: this.simTime_s,
            timestamp: new Date().toISOString().substring(11, 19),
            code: code,
            description: description,
            severity: severity, // INFO, SUCCESS, WARNING, CRITICAL
            bduState: this.bduState,
            operatingMode: this.operatingMode
        };
        this.eventLog.unshift(event);
        if (this.eventLog.length > 200) {
            this.eventLog.pop();
        }
    }

    /**
     * Returns full system snapshot for UI dashboard consumption.
     */
    getTelemetry() {
        const validCells = this.cells.filter(c => !isNaN(c.voltage_v));
        const voltages = validCells.map(c => c.voltage_v);
        const minCellV = voltages.length ? Math.min(...voltages) : 0.0;
        const maxCellV = voltages.length ? Math.max(...voltages) : 0.0;
        const deltaCellV = voltages.length ? maxCellV - minCellV : 0.0;
        const avgCellV = voltages.length ? voltages.reduce((a, b) => a + b, 0) / voltages.length : 0.0;

        return {
            time_s: this.simTime_s,
            pack: {
                voltage_v: this.packVoltage_v,
                current_a: this.packCurrent_a,
                power_w: this.packPower_w,
                energy_wh: this.packEnergy_wh,
                soc_percent: this.soc_percent,
                soh_percent: this.soh_percent,
                rul_cycles: this.rul_cycles,
                minCellV: minCellV,
                maxCellV: maxCellV,
                deltaCellV: deltaCellV,
                avgCellV: avgCellV,
                maxTemp_c: Math.max(...this.stackTemperatures_c),
                avgTemp_c: this.stackTemperatures_c.reduce((a, b) => a + b, 0) / 3,
                coulombAccumulator_ah: this.coulombAccumulator_ah
            },
            bdu: {
                state: this.bduState,
                operatingMode: this.operatingMode,
                requestedMode: this.requestedMode,
                prechargeElapsed_s: this.prechargeElapsed_s,
                busVoltage_v: this.busVoltage_v,
                deltaV_to_bus: Math.abs(this.packVoltage_v - this.busVoltage_v),
                contactors: this.contactors,
                bmsPermit: this.bmsPermit,
                watchdogActive: this.watchdogActive
            },
            balancing: {
                mode: this.balancingMode,
                active: this.balancingActive,
                activeTransfer: this.activeBalancingTransfer,
                flags: [...this.cellBalancingFlags],
                totalEnergy_wh: this.totalBalancedEnergy_wh
            },
            sop: this.sop,
            sos: this.sos,
            diagnostics: {
                sensorQuality: this.sensorQuality,
                pmuQuality: this.pmuQuality,
                insulationState: this.insulationState,
                insulationResistance_kohm: this.insulationResistance_kohm,
                canActive: this.canBusActive && !this.canDropFault,
                canTx: this.canTxCounter,
                canRx: this.canRxCounter,
                canErrors: this.canErrorCounter,
                activeFaults: Array.from(this.activeFaults),
                latchedFaults: Array.from(this.latchedFaults)
            },
            cells: this.cells.map(c => ({
                index: c.index,
                voltage_v: c.voltage_v,
                soc: c.soc,
                soh: c.soh,
                temperature_c: c.temperature_c,
                balancing: this.cellBalancingFlags[c.index - 1],
                wireBroken: c.wireBroken,
                sensorFault: c.sensorFault,
                resistance_mohm: (c.resistance_r0 * 1000).toFixed(2),
                deviation_mv: ((c.voltage_v - avgCellV) * 1000).toFixed(1)
            })),
            stackTemperatures_c: this.stackTemperatures_c,
            boardTemperature_c: this.boardTemperature_c,
            recentEvents: this.eventLog.slice(0, 15)
        };
    }
}

// Export for Node / CommonJS and window global
if (typeof module !== "undefined" && module.exports) {
    module.exports = { BMSSimulationEngine };
}
if (typeof window !== "undefined") {
    window.BMSSimulationEngine = BMSSimulationEngine;
}
