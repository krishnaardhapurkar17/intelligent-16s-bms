
/**
 * INTELLIGENT 16S BMS
 * Synthetic Digital Twin / Demonstration Engine
 *
 * MODE:
 *   - SIMULATION: Generates realistic, internally consistent
 *                 16S LFP battery telemetry.
 *   - EXTERNAL:   Accepts externally supplied measurements.
 *
 * IMPORTANT:
 *   All generated telemetry is explicitly labelled SYNTHETIC.
 *   Protection responses are simulated logic only.
 *   AI predictions are advisory and RESEARCH_ONLY.
 *   This engine does not control physical hardware.
 */

class BMSSimulationEngine {

    constructor(options = {}) {

        // --------------------------------------------------
        // CONFIGURATION
        // --------------------------------------------------

        this.cellCount = options.cellCount || 16;
        this.chemistry = "LFP";

        this.nominalCellVoltage = 3.2;
        this.maxCellVoltage = 3.65;
        this.minCellVoltage = 2.5;

        this.nominalCapacityAh = options.capacityAh || 100;

        this.nominalPackVoltage =
            this.cellCount * this.nominalCellVoltage;

        this.nominalPackEnergyWh =
            this.nominalPackVoltage * this.nominalCapacityAh;

        this.maxDischargeCurrentA = 150;
        this.maxChargeCurrentA = 80;

        this.aiEstimators = options.aiEstimators || null;

        this.maxHistory = options.maxHistory || 10000;

        // --------------------------------------------------
        // SIMULATION STATE
        // --------------------------------------------------

        this.dataMode = "SIMULATION";
        this.simulationEnabled = true;
        this.isPaused = true;

        this.simulationTime = 0;
        this.lastWallClock = Date.now();

        this.operatingMode = "IDLE";

        this.measurements = null;
        this.measurementHistory = [];

        this.measurementCount = 0;
        this.sessionStartedAt = new Date().toISOString();

        this.events = [];
        this.faults = new Map();

        this.lastError = null;

        this.totalDischargedAh = 0;
        this.totalChargedAh = 0;

        this.dischargeEnergyWh = 0;
        this.chargeEnergyWh = 0;

        this.equivalentFullCycles = 0;

        this.packSOC = options.initialSOC ?? 0.78;
        this.packSOH = options.initialSOH ?? 97.8;

        this.packCurrent = 0;
        this.packVoltage = 0;
        this.packPower = 0;

        this.aiLastInferenceTime = 0;
        this.aiInferenceInFlight = false;
        this.predictionInputs = null;

        this.inferenceResults = {
            soc: {
                status: "INPUTS_UNAVAILABLE",
                predictions: [],
                errors: [],
                error: "AI inference has not started."
            },

            soh: {
                status: "INPUTS_UNAVAILABLE",
                prediction: null,
                error: "Model feature mapping has not been supplied."
            },

            rul: {
                status: "INPUTS_UNAVAILABLE",
                prediction: null,
                error: "Model feature mapping has not been supplied."
            }
        };

        this.lastInferenceTime = {};

        this.balancingMode = "PASSIVE";

        this.bduState = "CLOSED";

        this.contactors = {
            mainPositive: true,
            mainNegative: true,
            precharge: false,

            feedbackPos: true,
            feedbackNeg: true,
            feedbackPre: false
        };

        this.bmsPermit = true;

        // --------------------------------------------------
        // CELL INITIALIZATION
        // --------------------------------------------------

        this.cells = [];

        for (let i = 0; i < this.cellCount; i++) {

            const initialSOC = Math.max(
                0.05,
                Math.min(
                    0.98,
                    this.packSOC + ((i % 5) - 2) * 0.0015
                )
            );
            const initialCapacityAh =
                this.nominalCapacityAh *
                (0.985 + (i % 7) * 0.0025);

            this.cells.push({

                index: i + 1,

                soc: initialSOC,

                soh: this.packSOH - (i % 4) * 0.05,

                capacityAh: initialCapacityAh,

                resistanceOhm:
                    0.0008 + (i % 10) * 0.000045,

                voltage_v: 0,

                previousVoltage_v: 0,

                temperature_c:
                    24 + (i % 5) * 0.25,

                balancing: false,

                wireBroken: false,

                sensorFault: false,

                voltageOffset: 0,

                temperatureOffset: 0,

                removedAh: (1 - initialSOC) * initialCapacityAh,

                chargedAh: 0,

                history: [],

                resistance_mohm: null
            });
        }

        this._refreshCellVoltages(0);

        this.packVoltage = this._calculatePackVoltage();

        this._recordEvent(
            "DIGITAL_TWIN_STARTED",
            "16S LFP digital twin initialized.",
            "INFO"
        );

        this._restoreState();
        this._persistState();
    }

    static get STORAGE_KEY() {
        return "intelligent-16s-bms.condition.v4";
    }

    static get LEGACY_STORAGE_KEY() {
        return "intelligent-16s-bms.condition.v3";
    }

    _restoreState(stateOverride = null) {
        if (
            stateOverride === null &&
            typeof localStorage === "undefined"
        ) return false;

        try {
            let state = stateOverride;
            if (state === null) {
                const stored =
                    localStorage.getItem(BMSSimulationEngine.STORAGE_KEY) ||
                    localStorage.getItem(BMSSimulationEngine.LEGACY_STORAGE_KEY);
                if (!stored) return false;
                state = JSON.parse(stored);
            }
            const requiredNumbers = [
                "simulationTime",
                "packSOC",
                "packSOH",
                "totalDischargedAh",
                "totalChargedAh",
                "dischargeEnergyWh",
                "chargeEnergyWh",
                "equivalentFullCycles"
            ];

            if (
                ![3, 4].includes(state.version) ||
                !Array.isArray(state.cells) ||
                state.cells.length !== this.cellCount ||
                requiredNumbers.some(
                    key => !Number.isFinite(state[key])
                ) ||
                state.cells.some(
                    (cell, index) =>
                        cell.index !== index + 1 ||
                        !Number.isFinite(cell.soc) ||
                        !Number.isFinite(cell.temperature_c) ||
                        (
                            cell.voltage_v !== null &&
                            !Number.isFinite(cell.voltage_v)
                        )
                )
            ) {
                throw new Error("Stored battery condition is invalid.");
            }

            for (const key of requiredNumbers) {
                this[key] = state[key];
            }

            this.packCurrent = Number.isFinite(state.packCurrent)
                ? state.packCurrent
                : 0;
            this.packVoltage = Number.isFinite(state.packVoltage)
                ? state.packVoltage
                : this._calculatePackVoltage();
            this.packPower = Number.isFinite(state.packPower)
                ? state.packPower
                : 0;
            this.measurementCount = Number.isFinite(state.measurementCount)
                ? state.measurementCount
                : 0;
            this.operatingMode = state.operatingMode || "IDLE";
            this.dataMode = state.dataMode || "SIMULATION";
            this.simulationEnabled = state.simulationEnabled !== false;
            this.measurements = state.measurements || null;
            this.measurementHistory = Array.isArray(state.measurementHistory)
                ? state.measurementHistory.slice(-200)
                : [];
            this.cells = state.cells.map((cell, index) => ({
                ...this.cells[index],
                ...cell,
                history: Array.isArray(cell.history)
                    ? cell.history.slice(-100)
                    : []
            }));
            this.events = Array.isArray(state.events)
                ? state.events.slice(0, 200)
                : [];
            this.faults = new Map(
                Array.isArray(state.faults) ? state.faults : []
            );
            this.bduState = state.bduState || "CLOSED";
            this.bmsPermit = state.bmsPermit !== false;
            this.contactors = {
                ...this.contactors,
                ...(state.contactors || {})
            };
            this.inferenceResults =
                state.inferenceResults || this.inferenceResults;
            this.lastInferenceTime = state.lastInferenceTime || {};
            this.aiLastInferenceTime =
                Number.isFinite(state.aiLastInferenceTime)
                    ? state.aiLastInferenceTime
                    : 0;
            this.predictionInputs =
                state.predictionInputs &&
                typeof state.predictionInputs === "object"
                    ? state.predictionInputs
                    : null;
            this.isPaused = true;
            this.lastWallClock = Date.now();
            return true;
        } catch (error) {
            console.error(
                "[BMS Digital Twin] Unable to restore saved condition:",
                error
            );
            return false;
        }
    }

    restoreCheckpoint(checkpoint) {
        if (!checkpoint || checkpoint.version !== 4) {
            return false;
        }

        return this._restoreState(checkpoint);
    }

    _getPersistedState() {
        return {
            version: 4,
            simulationTime: this.simulationTime,
            packSOC: this.packSOC,
            packSOH: this.packSOH,
            packCurrent: this.packCurrent,
            packVoltage: this.packVoltage,
            packPower: this.packPower,
            totalDischargedAh: this.totalDischargedAh,
            totalChargedAh: this.totalChargedAh,
            dischargeEnergyWh: this.dischargeEnergyWh,
            chargeEnergyWh: this.chargeEnergyWh,
            equivalentFullCycles: this.equivalentFullCycles,
            measurementCount: this.measurementCount,
            operatingMode: this.operatingMode,
            dataMode: this.dataMode,
            simulationEnabled: this.simulationEnabled,
            measurements: this.measurements,
            measurementHistory: this.measurementHistory.slice(-200),
            cells: this.cells,
            events: this.events,
            faults: Array.from(this.faults.entries()),
            bduState: this.bduState,
            bmsPermit: this.bmsPermit,
            contactors: this.contactors,
            inferenceResults: this.inferenceResults,
            lastInferenceTime: this.lastInferenceTime,
            aiLastInferenceTime: this.aiLastInferenceTime,
            predictionInputs: this.predictionInputs
        };
    }

    getCheckpoint() {
        return structuredClone(this._getPersistedState());
    }

    _persistState() {
        if (typeof localStorage === "undefined") return false;

        try {
            localStorage.setItem(
                BMSSimulationEngine.STORAGE_KEY,
                JSON.stringify(this._getPersistedState())
            );
            return true;
        } catch (error) {
            console.error(
                "[BMS Digital Twin] Unable to save condition:",
                error
            );
            return false;
        }
    }

    // ======================================================
    // GENERAL HELPERS
    // ======================================================

    _isFinite(value) {

        return (
            typeof value === "number" &&
            Number.isFinite(value)
        );
    }

    _clamp(value, min, max) {

        return Math.max(min, Math.min(max, value));
    }

    _random(min, max) {

        return min + Math.random() * (max - min);
    }

    _round(value, decimals = 3) {

        if (!this._isFinite(value)) {
            return null;
        }

        const factor = Math.pow(10, decimals);

        return Math.round(value * factor) / factor;
    }

    _normaliseMode(mode) {

        const value = String(mode || "AUTO")
            .trim()
            .toUpperCase()
            .replace(/[\s-]+/g, "_");

        const aliases = {

            DRIVE: "DISCHARGE",

            DRIVING: "DISCHARGE",

            ACCELERATION: "ACCELERATION",

            REGENERATIVE: "REGEN",

            REGENERATIVE_BRAKING: "REGEN",

            CHARGING: "CHARGE",

            DISCHARGING: "DISCHARGE",

            STANDBY: "IDLE"
        };

        return aliases[value] || value;
    }

    // ======================================================
    // AI CONNECTION
    // ======================================================

    setAIEstimators(estimator) {

        if (!estimator) {
            throw new Error(
                "A valid AI estimator instance is required."
            );
        }

        this.aiEstimators = estimator;

        this._recordEvent(
            "AI_CONNECTED",
            "AI estimator connected to digital twin.",
            "INFO"
        );

        return true;
    }

    _validateAIResult(result) {

        if (
            !result ||
            typeof result.prediction !== "number" ||
            !Number.isFinite(result.prediction)
        ) {
            throw new Error("Invalid AI prediction.");
        }

        return true;
    }

    _getSOCPercent(result) {

        if (!result) {
            return null;
        }

        if (result.unit === "fraction") {
            return result.prediction * 100;
        }

        if (result.unit === "%") {
            return result.prediction;
        }

        return null;
    }

    getAIStatus() {

        return {

            soc: structuredClone(
                this.inferenceResults.soc
            ),

            soh: structuredClone(
                this.inferenceResults.soh
            ),

            rul: structuredClone(
                this.inferenceResults.rul
            ),

            lastInferenceTime: {
                ...this.lastInferenceTime
            },

            source: "TRAINED_MODEL_INFERENCE",

            quality: "RESEARCH_ONLY",

            safetyAuthorized: false
        };
    }

    // ======================================================
    // LFP CELL VOLTAGE MODEL
    // ======================================================

    _getOpenCircuitVoltage(soc) {

        const s = this._clamp(soc, 0, 1);

        // Simplified illustrative LFP OCV curve.
        // This is a demonstration approximation, not
        // a calibrated electrochemical cell model.

        if (s <= 0.05) {
            return 2.90 + (s / 0.05) * 0.15;
        }

        if (s <= 0.15) {
            return 3.05 + ((s - 0.05) / 0.10) * 0.17;
        }

        if (s <= 0.85) {
            return 3.22 + ((s - 0.15) / 0.70) * 0.11;
        }

        if (s <= 0.95) {
            return 3.33 + ((s - 0.85) / 0.10) * 0.15;
        }

        return 3.48 + ((s - 0.95) / 0.05) * 0.12;
    }

    _refreshCellVoltages(currentA) {

        for (const cell of this.cells) {

            cell.previousVoltage_v = cell.voltage_v;

            const ocv = this._getOpenCircuitVoltage(
                cell.soc
            );

            const temperatureFactor =
                1 + Math.max(0, 25 - cell.temperature_c) * 0.003;

            const effectiveResistance =
                cell.resistanceOhm * temperatureFactor;

            const polarization =
                currentA * effectiveResistance;

            let voltage =
                ocv - polarization;

            voltage += cell.voltageOffset;

            if (cell.sensorFault || cell.wireBroken) {
                voltage = null;
            }

            cell.voltage_v = voltage;

            cell.resistance_mohm =
                effectiveResistance * 1000;
        }
    }

    _calculatePackVoltage() {

        const valid = this.cells
            .map(cell => cell.voltage_v)
            .filter(value => this._isFinite(value));

        if (valid.length !== this.cellCount) {
            return null;
        }

        return valid.reduce(
            (sum, value) => sum + value,
            0
        );
    }

    // ======================================================
    // OPERATING PROFILE
    // ======================================================

    _getOperatingCurrent() {

        const t = this.simulationTime;

        switch (this.operatingMode) {

            case "IDLE":

                // Parked: BMS quiescent standby (~0.05 A), zero traction load.
                return 0.05;

            case "CHARGE": {

                // CC-CV LFP charging: 30 A CC below 90% SOC, smooth CV taper above 90%, 0 A at 100%.
                const soc = this.packSOC;
                if (soc >= 0.995) {
                    return 0.0;
                }
                if (soc >= 0.90) {
                    const taper = Math.max(0.05, (1.0 - soc) / 0.10);
                    return -this._round(30.0 * taper, 2);
                }
                return -30.0;
            }

            case "DISCHARGE": {

                // Deterministic drive cycle for repeatable demonstrations.
                const phase = t % 30;
                if (phase < 14) {
                    return 32.0 + 6.0 * Math.sin(t * 0.4);
                }
                if (phase < 22) {
                    return 62.0 + 10.0 * Math.sin(t * 0.6);
                }
                if (phase < 26) {
                    return -12.0;
                }
                return 18.0;
            }

            case "ACCELERATION":

                return Math.floor(t / 8) % 2 === 0
                    ? this._random(75, 105)
                    : this._random(30, 45);

            case "REGEN":

                return Math.floor(t / 6) % 2 === 0
                    ? -this._random(25, 40)
                    : -this._random(5, 12);

            case "AUTO":

            default:

                const cycle = t % 60;

                if (cycle < 10) {
                    return this._random(0, 3);
                }

                if (cycle < 32) {
                    return this._random(30, 48);
                }

                if (cycle < 42) {
                    return -this._random(22, 38);
                }

                if (cycle < 50) {
                    return this._random(55, 85);
                }

                return this._random(0, 4);
        }
    }

    setOperatingMode(mode) {

        const selected = this._normaliseMode(mode);

        const allowed = [
            "AUTO",
            "IDLE",
            "CHARGE",
            "DISCHARGE",
            "ACCELERATION",
            "REGEN"
        ];

        if (!allowed.includes(selected)) {

            return {
                accepted: false,
                reason: `Unsupported operating mode: ${selected}`
            };
        }

        this.operatingMode = selected;

        this.dataMode = "SIMULATION";

        this.simulationEnabled = true;

        this._recordEvent(
            "OPERATING_MODE_CHANGED",
            `Digital twin operating mode changed to ${selected}.`,
            "INFO"
        );
        this._persistState();

        return {
            accepted: true,
            mode: selected,
            source: "SYNTHETIC_DIGITAL_TWIN"
        };
    }

    // ======================================================
    // SIMULATION ADVANCEMENT
    // ======================================================

    step(dt = 0.1, force = false) {

        if (!this.simulationEnabled || (this.isPaused && !force)) {
            return this.getTelemetry();
        }

        const delta = this._clamp(
            Number(dt) || 0.1,
            0.01,
            2
        );

        this.lastWallClock = Date.now();

        this._advance(delta);

        return this.getTelemetry();
    }

    advanceCondition(seconds = 60) {
        if (
            !Number.isFinite(seconds) ||
            seconds <= 0 ||
            seconds > 3600
        ) {
            throw new RangeError(
                "Condition update duration must be between 0 and 3600 seconds."
            );
        }

        if (!this.simulationEnabled || this.dataMode !== "SIMULATION") {
            throw new Error(
                "Condition updates require simulation mode."
            );
        }

        let remaining = seconds;
        while (remaining > 0) {
            const delta = Math.min(2, remaining);
            this._advance(delta, {
                persistState: false,
                infer: false
            });
            remaining -= delta;
        }

        this.lastWallClock = Date.now();
        this._persistState();
        return this.getTelemetry();
    }

    _advance(dt, options = {}) {

        if (this.dataMode !== "SIMULATION") {
            return;
        }

        this.simulationTime += dt;

        let current = this._getOperatingCurrent();

        current = this._applyCurrentFaults(current);

        this.packCurrent = current;

        // ----------------------------------------------
        // Coulomb counting
        // Positive current = discharge.
        // Negative current = charge.
        // ----------------------------------------------

        for (const cell of this.cells) {

            const deltaAh =
                current * dt / 3600;

            if (current > 0) {

                cell.removedAh += deltaAh;

                cell.soc -=
                    deltaAh / cell.capacityAh;

            } else if (current < 0) {

                cell.chargedAh += Math.abs(deltaAh);

                cell.soc +=
                    Math.abs(deltaAh) / cell.capacityAh;
            }

            cell.soc = this._clamp(
                cell.soc,
                0,
                1
            );
        }

        if (current > 0) {

            this.totalDischargedAh +=
                current * dt / 3600;

        } else {

            this.totalChargedAh +=
                Math.abs(current) * dt / 3600;
        }

        // ----------------------------------------------
        // Cell thermal response
        // ----------------------------------------------

        for (const cell of this.cells) {

            const heatGeneration =
                current * current * cell.resistanceOhm;

            const cooling =
                (cell.temperature_c - 25) * 0.045;

            const thermalMass = 4200;

            const temperatureChange =
                (
                    heatGeneration -
                    cooling
                ) * dt / thermalMass;

            cell.temperature_c += temperatureChange;

            cell.temperature_c =
                this._clamp(
                    cell.temperature_c,
                    15,
                    85
                );

            cell.temperature_c +=
                cell.temperatureOffset;
        }

        // ----------------------------------------------
        // Cell balancing
        // ----------------------------------------------

        this._updateBalancing(current, dt);

        // ----------------------------------------------
        // Electrical measurements
        // ----------------------------------------------

        this._refreshCellVoltages(current);

        this.packVoltage = this._calculatePackVoltage();

        this.packPower =
            this._isFinite(this.packVoltage)
                ? this.packVoltage * current
                : null;

        if (this._isFinite(this.packPower)) {

            const energyChange =
                Math.abs(this.packPower) * dt / 3600;

            if (this.packPower > 0) {
                this.dischargeEnergyWh += energyChange;
            } else {
                this.chargeEnergyWh += energyChange;
            }
        }

        this.equivalentFullCycles =
            (
                this.totalDischargedAh +
                this.totalChargedAh
            ) / (2 * this.nominalCapacityAh);

        // Illustrative degradation reference.
        // This is not an AI prediction or a validated aging model.

        this.packSOH = Math.max(
            80,
            97.8 - this.equivalentFullCycles * 0.004
        );

        this.packSOC = this.cells.reduce(
            (sum, cell) => sum + cell.soc,
            0
        ) / this.cells.length;

        // ----------------------------------------------
        // BDU and protection demonstration logic
        // ----------------------------------------------

        this._updateProtectionState();

        // ----------------------------------------------
        // Store sensor histories
        // ----------------------------------------------

        this._recordCellHistory();

        // ----------------------------------------------
        // Automatic AI inference
        // ----------------------------------------------

        if (
            options.infer !== false &&
            this.aiEstimators &&
            this.simulationTime - this.aiLastInferenceTime >= 5 &&
            !this.aiInferenceInFlight
        ) {
            this._triggerAIInference();
        }

        this.measurementCount++;

        this._recordHistory();
        if (options.persistState !== false) {
            this._persistState();
        }
    }

    _recordCellHistory() {

        for (const cell of this.cells) {

            cell.history.push({

                time_s: this.simulationTime,

                voltage_v: cell.voltage_v,

                temperature_c: cell.temperature_c
            });

            if (cell.history.length > 100) {
                cell.history.shift();
            }
        }
    }

    // ======================================================
    // SOC AI FEATURE ENGINEERING
    // ======================================================

    _buildSOCFeatures(cell) {

        const history = cell.history;

        if (history.length < 10) {
            if (!this._isFinite(cell.voltage_v)) {
                return null;
            }

            return {
                voltage_v: cell.voltage_v,
                temperature_c: cell.temperature_c,
                dv_dt: 0,
                v_rolling_mean_10: cell.voltage_v,
                v_rolling_std_10: 0,
                t_elapsed_s: this.simulationTime,
                cap_removed_ah: cell.removedAh
            };
        }

        const validHistory = history.filter(
            item => this._isFinite(item.voltage_v)
        );

        if (validHistory.length < 10) {
            return null;
        }

        const recent = validHistory.slice(-10);

        const voltages = recent.map(
            item => item.voltage_v
        );

        const mean =
            voltages.reduce(
                (sum, value) => sum + value,
                0
            ) / voltages.length;

        const variance =
            voltages.reduce(
                (sum, value) =>
                    sum + Math.pow(value - mean, 2),
                0
            ) / voltages.length;

        const previous = validHistory[
            validHistory.length - 2
        ];

        const latest = validHistory[
            validHistory.length - 1
        ];

        const deltaTime =
            latest.time_s - previous.time_s;

        const dvDt =
            deltaTime > 0
                ? (
                    latest.voltage_v -
                    previous.voltage_v
                ) / deltaTime
                : 0;

        return {

            voltage_v: latest.voltage_v,

            temperature_c: cell.temperature_c,

            dv_dt: dvDt,

            v_rolling_mean_10: mean,

            v_rolling_std_10: Math.sqrt(variance),

            t_elapsed_s: this.simulationTime,

            cap_removed_ah: cell.removedAh
        };
    }

    _triggerAIInference() {

        if (!this.aiEstimators) {
            return;
        }

        this.aiInferenceInFlight = true;

        this.aiLastInferenceTime = this.simulationTime;

        const inputs = {

            soc_by_cell: this.cells.map(cell => ({

                cell_index: cell.index,

                features: this._buildSOCFeatures(cell)
            })).filter(item => item.features !== null)
        };

        this.aiInferencePromise = this.runAIInference(inputs)
            .catch(error => {

                this.lastError = error.message;

                console.error(
                    "[BMS Digital Twin] AI inference error:",
                    error
                );

            })
            .finally(() => {

                this.aiInferenceInFlight = false;
            });

        return this.aiInferencePromise;
    }

    async runAIInference(inputs = {}) {

        if (!this.aiEstimators) {

            this.inferenceResults.soc = {
                status: "AI_DISCONNECTED",
                predictions: [],
                errors: [],
                error: "AI estimator is not connected."
            };

            return this.getAIStatus();
        }

        if (!Array.isArray(inputs.soc_by_cell)) {
            const manualSOC = inputs.soc;
            inputs = {
                ...inputs,
                soc_by_cell: manualSOC
                    ? [{
                        cell_index: 1,
                        features: manualSOC
                    }]
                    : this.cells.map(cell => ({
                        cell_index: cell.index,
                        features: this._buildSOCFeatures(cell)
                    }))
            };
        }

        // ----------------------------------------------
        // SOC trained model
        // ----------------------------------------------

        if (Array.isArray(inputs.soc_by_cell)) {

            const predictions = [];
            const errors = [];

            const results = await Promise.all(
                inputs.soc_by_cell.map(async item => {

                    try {

                        if (!item.features) {
                            throw new Error(
                                "SOC features are unavailable."
                            );
                        }

                        const result =
                            await this.aiEstimators.predictLfpSOC(
                                item.features
                            );

                        this._validateAIResult(result);

                        return {
                            success: true,
                            value: {
                                cell_index: item.cell_index,

                                prediction: result.prediction,

                                unit: result.unit || null,

                                model_id: result.model_id || null,
                                input_features: { ...item.features },

                                timestamp: result.timestamp || null,

                                quality: "RESEARCH_ONLY",

                                source: "TRAINED_MODEL_INFERENCE",

                                safety_authorized: false
                            }
                        };

                    } catch (error) {

                        return {
                            success: false,
                            value: {
                                cell_index: item.cell_index,
                                error: error.message
                            }
                        };
                    }
                })
            );

            for (const result of results) {

                if (result.success) {
                    predictions.push(result.value);
                } else {
                    errors.push(result.value);
                }
            }

            this.inferenceResults.soc = {

                status:
                    predictions.length > 0
                        ? errors.length > 0
                            ? "PARTIAL"
                            : "AVAILABLE"
                        : "INFERENCE_FAILED",

                predictions,

                errors,

                error: errors.length ? errors : null
            };

            if (predictions.length > 0) {

                this.lastInferenceTime.soc =
                    new Date().toISOString();
            }
        }

        const sohModelId =
            BMSBatteryAIEstimators.MODEL_IDS.SOH;
        const rulModelId =
            BMSBatteryAIEstimators.MODEL_IDS.RUL;

        try {
            const model = this.aiEstimators.getModel(sohModelId);
            const defaults = model.feature_imputation || {};
            const sohInputs = {
                ...defaults,
                cumulative_cycles: this.equivalentFullCycles,
                ...(inputs.soh || {})
            };
            const result = await this.aiEstimators.predictLfpSOH(sohInputs);
            this._validateAIResult(result);
            this.inferenceResults.soh = {
                status: "AVAILABLE",
                prediction: result.prediction,
                unit: result.unit || "%",
                model_id: result.model_id || sohModelId,
                input_features: result.input_features || sohInputs,
                timestamp: result.timestamp || null,
                source: "TRAINED_MODEL_INFERENCE",
                quality: "RESEARCH_ONLY",
                safety_authorized: false,
                error: null
            };
            this.lastInferenceTime.soh = new Date().toISOString();
        } catch (error) {
            this.inferenceResults.soh = {
                status: "INFERENCE_FAILED",
                prediction: null,
                error: error.message
            };
        }

        try {
            if (this.inferenceResults.soh.status !== "AVAILABLE") {
                throw new Error("SOH model estimate is unavailable.");
            }

            const model = this.aiEstimators.getModel(rulModelId);
            const defaults = model.feature_imputation || {};
            const rulInputs = {
                ...defaults,
                cumulative_cycles: this.equivalentFullCycles,
                soh_pct: this.inferenceResults.soh.prediction,
                ...(inputs.rul || {})
            };
            const result = await this.aiEstimators.predictLfpRUL(rulInputs);
            this._validateAIResult(result);
            this.inferenceResults.rul = {
                status: "AVAILABLE",
                prediction: result.prediction,
                unit: result.unit || "cycles",
                model_id: result.model_id || rulModelId,
                input_features: result.input_features || rulInputs,
                timestamp: result.timestamp || null,
                source: "TRAINED_MODEL_INFERENCE",
                quality: "RESEARCH_ONLY",
                safety_authorized: false,
                error: null
            };
            this.lastInferenceTime.rul = new Date().toISOString();
        } catch (error) {
            this.inferenceResults.rul = {
                status: "INFERENCE_FAILED",
                prediction: null,
                error: error.message
            };
        }

        this.predictionInputs = {
            soc: inputs.soc || inputs.soc_by_cell[0]?.features || null,
            soh: this.inferenceResults.soh.input_features || null,
            rul: this.inferenceResults.rul.input_features || null
        };

        this._persistState();

        return this.getAIStatus();
    }

    // ======================================================
    // BALANCING
    // ======================================================

    _updateBalancing(current, dt) {

        const voltages = this.cells
            .map(cell => cell.voltage_v)
            .filter(value => this._isFinite(value));

        if (voltages.length !== this.cellCount) {

            this.cells.forEach(
                cell => cell.balancing = false
            );

            return;
        }

        const minimum = Math.min(...voltages);
        const maximum = Math.max(...voltages);

        const delta = maximum - minimum;

        const balancingAllowed =
            delta > 0.012 &&
            Math.abs(current) < 20 &&
            this._getCriticalFaults().length === 0;

        for (const cell of this.cells) {

            cell.balancing =
                balancingAllowed &&
                cell.voltage_v > minimum + 0.008;

            if (cell.balancing) {

                // Illustrative balancing bleed current.
                // Not a hardware switching model.

                const bleedCurrent = 0.08;

                cell.soc -=
                    bleedCurrent * dt /
                    (3600 * cell.capacityAh);

                cell.soc = this._clamp(
                    cell.soc,
                    0,
                    1
                );
            }
        }

        this.balancingMode =
            balancingAllowed ? "ACTIVE" : "STANDBY";
    }

    // ======================================================
    // FAULT INJECTION
    // ======================================================

    injectFault(type, options = {}) {

        if (type && typeof type === "object") {

            options = type;

            type =
                options.type ||
                options.code ||
                options.fault;
        }

        const faultType = String(type || "")
            .trim()
            .toUpperCase()
            .replace(/[\s-]+/g, "_");

        const aliases = {

            OVERVOLTAGE: "CELL_OVERVOLTAGE",

            UNDERVOLTAGE: "CELL_UNDERVOLTAGE",

            OVERTEMPERATURE: "CELL_OVERTEMPERATURE",

            OVERCURRENT: "PACK_OVERCURRENT",

            IMBALANCE: "CELL_IMBALANCE",

            CAN_LOSS: "CAN_COMMUNICATION_LOSS",

            SENSOR_FAILURE: "SENSOR_FAULT"
        };

        const code = aliases[faultType] || faultType;

        const allowed = [

            "CELL_OVERVOLTAGE",

            "CELL_UNDERVOLTAGE",

            "CELL_OVERTEMPERATURE",

            "PACK_OVERCURRENT",

            "CELL_IMBALANCE",

            "SENSOR_FAULT",

            "WIRE_BREAK",

            "CAN_COMMUNICATION_LOSS",

            "INSULATION_FAULT",

            "CONTACTOR_FAILURE"
        ];

        if (!allowed.includes(code)) {

            return {
                accepted: false,
                reason: `Unsupported fault: ${code}`
            };
        }

        const cellIndex = Number(
            options.cellIndex ||
            options.cell_index ||
            options.cell ||
            8
        );

        const fault = {

            code,

            cellIndex: this._clamp(
                Math.round(cellIndex),
                1,
                this.cellCount
            ),

            severity: "WARNING",

            timestamp: new Date().toISOString(),

            source: "SYNTHETIC_FAULT_INJECTION",

            active: true,

            latched: true
        };

        this.faults.set(code, fault);

        this._applyFaultCondition(fault);

        this._recordEvent(
            code,
            `${code} demonstration fault injected.`,
            "CRITICAL",
            {
                cellIndex: fault.cellIndex
            }
        );
        this._persistState();

        return {
            accepted: true,
            fault
        };
    }

    _applyFaultCondition(fault) {

        const cell = this.cells[
            fault.cellIndex - 1
        ];

        switch (fault.code) {

            case "CELL_OVERVOLTAGE":

                cell.voltageOffset = 0.42;

                break;

            case "CELL_UNDERVOLTAGE":

                cell.voltageOffset = -0.75;

                break;

            case "CELL_OVERTEMPERATURE":

                cell.temperatureOffset = 40;

                break;

            case "CELL_IMBALANCE":

                cell.voltageOffset = 0.08;

                break;

            case "SENSOR_FAULT":

                cell.sensorFault = true;

                break;

            case "WIRE_BREAK":

                cell.wireBroken = true;

                break;
        }
    }

    _applyCurrentFaults(current) {

        if (this.faults.has("PACK_OVERCURRENT")) {
            return 210;
        }

        return current;
    }

    clearAllFaults() {

        this.faults.clear();

        for (const cell of this.cells) {

            cell.voltageOffset = 0;

            cell.temperatureOffset = 0;

            cell.sensorFault = false;

            cell.wireBroken = false;
        }

        this._recordEvent(
            "DEMO_FAULTS_CLEARED",
            "Demonstration faults cleared.",
            "INFO"
        );

        this._updateProtectionState();

        return {
            accepted: true,
            source: "SYNTHETIC_DIGITAL_TWIN"
        };
    }

    requestRecovery() {

        const critical = this._getCriticalFaults();

        if (critical.length > 0) {

            return {
                accepted: false,
                reason: "Critical demonstration faults remain active."
            };
        }

        this.bduState = "CLOSED";

        this.contactors = {

            mainPositive: true,
            mainNegative: true,
            precharge: false,

            feedbackPos: true,
            feedbackNeg: true,
            feedbackPre: false
        };

        this.bmsPermit = true;

        this._recordEvent(
            "RECOVERY_COMPLETED",
            "Demonstration recovery sequence completed.",
            "INFO"
        );
        this._persistState();

        return {
            accepted: true,
            source: "SYNTHETIC_DIGITAL_TWIN"
        };
    }

    // ======================================================
    // PROTECTION AND BDU LOGIC
    // ======================================================

    _getCriticalFaults() {

        const criticalCodes = [

            "CELL_OVERVOLTAGE",

            "CELL_UNDERVOLTAGE",

            "CELL_OVERTEMPERATURE",

            "PACK_OVERCURRENT",

            "INSULATION_FAULT"
        ];

        return Array.from(this.faults.values())
            .filter(fault =>
                criticalCodes.includes(fault.code)
            );
    }

    _updateProtectionState() {

        const critical = this._getCriticalFaults();

        const contactorFault =
            this.faults.has("CONTACTOR_FAILURE");

        if (critical.length > 0) {

            this.bduState = "TRIPPED";

            this.bmsPermit = false;

            this.contactors.mainPositive = false;

            this.contactors.mainNegative = false;

            this.contactors.precharge = false;

            this.contactors.feedbackPos = false;

            this.contactors.feedbackNeg = false;

            this.contactors.feedbackPre = false;

            return;
        }

        if (contactorFault) {

            this.bduState = "CONTACTOR_FAULT";

            this.bmsPermit = false;

            this.contactors.feedbackPos = false;

            return;
        }

        this.bduState = "CLOSED";

        this.bmsPermit = true;

        this.contactors.mainPositive = true;

        this.contactors.mainNegative = true;

        this.contactors.precharge = false;

        this.contactors.feedbackPos = true;

        this.contactors.feedbackNeg = true;

        this.contactors.feedbackPre = false;
    }

    // ======================================================
    // EVENTS
    // ======================================================

    _recordEvent(code, description, severity = "INFO", extra = {}) {

        const event = {

            code,

            description,

            severity,

            timestamp: new Date().toISOString(),

            simulationTime_s: this.simulationTime,

            source: "SYNTHETIC_DIGITAL_TWIN",

            ...extra
        };

        this.events.unshift(event);

        this.events = this.events.slice(0, 200);

        return event;
    }

    // ======================================================
    // CELL STATISTICS
    // ======================================================

    _getCellStatistics(cells) {

        const valid = cells.filter(
            cell => this._isFinite(cell.voltage_v)
        );

        if (valid.length === 0) {

            return {
                min: null,
                max: null,
                average: null,
                delta: null
            };
        }

        const voltages = valid.map(
            cell => cell.voltage_v
        );

        const min = Math.min(...voltages);

        const max = Math.max(...voltages);

        const average = voltages.reduce(
            (sum, value) => sum + value,
            0
        ) / voltages.length;

        return {

            min,

            max,

            average,

            delta: max - min
        };
    }

    // ======================================================
    // AI CELL SOC LOOKUP
    // ======================================================

    _getCellAIPrediction(cellIndex) {

        const predictions =
            this.inferenceResults.soc.predictions || [];

        return predictions.find(
            item => item.cell_index === cellIndex
        ) || null;
    }

    _getPackAISOC() {

        const predictions =
            this.inferenceResults.soc.predictions || [];

        const values = predictions
            .map(item => this._getSOCPercent(item))
            .filter(value => this._isFinite(value));

        if (values.length === 0) {
            return null;
        }

        return values.reduce(
            (sum, value) => sum + value,
            0
        ) / values.length;
    }

    // ======================================================
    // PACK SOP
    // ======================================================

    _getSOP() {

        const temperature = Math.max(
            ...this.cells.map(cell => cell.temperature_c)
        );

        let dischargeLimit = this.maxDischargeCurrentA;

        let chargeLimit = this.maxChargeCurrentA;

        if (temperature > 45) {
            dischargeLimit *= 0.65;
            chargeLimit *= 0.55;
        }

        if (temperature > 55) {
            dischargeLimit *= 0.3;
            chargeLimit *= 0.2;
        }

        if (this.packSOC < 0.10) {
            dischargeLimit *= 0.35;
        }

        if (this.packSOC > 0.95) {
            chargeLimit *= 0.3;
        }

        if (!this.bmsPermit) {
            dischargeLimit = 0;
            chargeLimit = 0;
        }

        return {

            status: this.bmsPermit
                ? "AVAILABLE"
                : "RESTRICTED",

            chargeCurrentLimit_a:
                this._round(chargeLimit, 1),

            dischargeCurrentLimit_a:
                this._round(dischargeLimit, 1),

            chargePowerLimit_kw:
                this._round(
                    this.packVoltage * chargeLimit / 1000,
                    2
                ),

            dischargePowerLimit_kw:
                this._round(
                    this.packVoltage * dischargeLimit / 1000,
                    2
                ),

            source: "SIMULATED_BMS_LIMIT_LOGIC"
        };
    }

    // ======================================================
    // PACK SOS
    // ======================================================

    _getSOS() {

        const critical = this._getCriticalFaults();

        const warningFaults =
            Array.from(this.faults.values());

        if (critical.length > 0) {

            return {

                state: "CRITICAL",

                reasons: critical.map(
                    fault => fault.code
                ),

                source: "SIMULATED_PROTECTION_LOGIC"
            };
        }

        if (warningFaults.length > 0) {

            return {

                state: "WARNING",

                reasons: warningFaults.map(
                    fault => fault.code
                ),

                source: "SIMULATED_PROTECTION_LOGIC"
            };
        }

        return {

            state: "NORMAL",

            reasons: [],

            source: "SIMULATED_PROTECTION_LOGIC"
        };
    }

    // ======================================================
    // BDU TELEMETRY
    // ======================================================

    _getBDU() {

        return {

            state: this.bduState,

            operatingMode: this.operatingMode,

            requestedMode: this.operatingMode,

            prechargeElapsed_s: 0,

            busVoltage_v: this.packVoltage,

            deltaV_to_bus: 0,

            contactors: {
                ...this.contactors
            },

            bmsPermit: this.bmsPermit,

            watchdogActive: true,

            source: "SIMULATED_BDU_LOGIC"
        };
    }

    // ======================================================
    // BALANCING TELEMETRY
    // ======================================================

    _getBalancing() {

        const activeCells = this.cells
            .filter(cell => cell.balancing)
            .map(cell => cell.index);

        return {

            mode: this.balancingMode,

            active: activeCells.length > 0,

            activeCells,

            activeCellCount: activeCells.length,

            balancingCurrent_a: 0.08,

            source: "SIMULATED_BALANCING_LOGIC"
        };
    }

    // ======================================================
    // DIAGNOSTICS
    // ======================================================

    _getDiagnostics() {

        const faults = Array.from(this.faults.values());

        const sensorFaults = faults.filter(
            fault =>
                fault.code === "SENSOR_FAULT" ||
                fault.code === "WIRE_BREAK"
        );

        const canFault =
            this.faults.has("CAN_COMMUNICATION_LOSS");

        const insulationFault =
            this.faults.has("INSULATION_FAULT");

        return {

            sensorQuality:
                sensorFaults.length > 0
                    ? "DEGRADED"
                    : "GOOD",

            pmuQuality: "GOOD",

            activeFaults: faults.map(
                fault => fault.code
            ),

            latchedFaults: faults
                .filter(fault => fault.latched)
                .map(fault => fault.code),

            faultCount: faults.length,

            canActive: !canFault,

            canStatus: canFault
                ? "COMMUNICATION_LOSS"
                : "OPERATIONAL",

            insulationState: insulationFault
                ? "FAULT"
                : "NORMAL",

            source: "SIMULATED_DIAGNOSTICS"
        };
    }

    // ======================================================
    // HISTORY
    // ======================================================

    _recordHistory() {

        const snapshot = {

            timestamp: new Date().toISOString(),

            time_s: this.simulationTime,

            source: "SYNTHETIC_DIGITAL_TWIN",

            pack: {

                voltage_v: this.packVoltage,

                current_a: this.packCurrent,

                power_w: this.packPower,

                soc_percent: this.packSOC * 100
            },

            cells: this.cells.map(cell => ({

                index: cell.index,

                voltage_v: cell.voltage_v,

                temperature_c: cell.temperature_c,

                soc_percent: cell.soc * 100
            }))
        };

        this.measurementHistory.push(snapshot);

        if (this.measurementHistory.length > this.maxHistory) {
            this.measurementHistory.shift();
        }
    }

    getMeasurementHistory() {

        return structuredClone(
            this.measurementHistory
        );
    }

    // ======================================================
    // EXTERNAL MEASUREMENT INGESTION
    // ======================================================

    _validateMeasurement(sample) {

        if (
            !sample ||
            typeof sample !== "object" ||
            Array.isArray(sample)
        ) {
            throw new TypeError(
                "Measurement snapshot must be an object."
            );
        }

        if (!sample.timestamp) {
            throw new Error(
                "Measurement timestamp is mandatory."
            );
        }

        if (Number.isNaN(new Date(sample.timestamp).getTime())) {
            throw new Error(
                "Invalid measurement timestamp."
            );
        }

        if (
            typeof sample.source !== "string" ||
            !sample.source.trim()
        ) {
            throw new Error(
                "Measurement source must be identified."
            );
        }

        if (!sample.pack && !Array.isArray(sample.cells)) {
            throw new Error(
                "Pack or cell measurements are required."
            );
        }

        return true;
    }

    async ingestMeasurements(sample) {

        this._validateMeasurement(sample);

        this.dataMode = "EXTERNAL_MEASUREMENTS";

        this.simulationEnabled = false;

        this.measurements = structuredClone(sample);

        this.measurementCount++;

        const snapshot = {

            timestamp: sample.timestamp,

            source: sample.source,

            pack: sample.pack || null,

            cells: sample.cells || null
        };

        this.measurementHistory.push(snapshot);

        if (this.measurementHistory.length > this.maxHistory) {
            this.measurementHistory.shift();
        }

        this._recordExternalEvents(sample);

        if (sample.ai_inputs) {
            await this.runAIInference(sample.ai_inputs);
        }

        this._persistState();
        return this.getTelemetry();
    }

    _recordExternalEvents(sample) {

        if (!Array.isArray(sample.events)) {
            return;
        }

        for (const event of sample.events) {

            if (
                !event ||
                typeof event.code !== "string" ||
                typeof event.description !== "string"
            ) {
                continue;
            }

            this.events.unshift({

                ...event,

                source: "EXTERNAL_BMS_EVENT"
            });
        }

        this.events = this.events.slice(0, 200);
    }

    // ======================================================
    // EXTERNAL TELEMETRY
    // ======================================================

    _getExternalTelemetry() {

        const sample = this.measurements;

        const pack = sample.pack || {};

        const cells = sample.cells || [];

        const stats = this._getCellStatistics(cells);

        const current = this._isFinite(pack.current_a)
            ? pack.current_a
            : null;

        let voltage = this._isFinite(pack.voltage_v)
            ? pack.voltage_v
            : null;

        if (
            voltage === null &&
            cells.length > 0 &&
            cells.every(cell => this._isFinite(cell.voltage_v))
        ) {
            voltage = cells.reduce(
                (sum, cell) => sum + cell.voltage_v,
                0
            );
        }

        const power = this._isFinite(pack.power_w)
            ? pack.power_w
            : voltage !== null && current !== null
                ? voltage * current
                : null;

        const temperatures = cells
            .map(cell => cell.temperature_c)
            .filter(value => this._isFinite(value));

        const maxTemp = temperatures.length
            ? Math.max(...temperatures)
            : null;

        const avgTemp = temperatures.length
            ? temperatures.reduce((a, b) => a + b, 0) /
                temperatures.length
            : null;

        return {

            time_s: new Date(sample.timestamp).getTime() / 1000,

            timestamp: sample.timestamp,

            source: sample.source,

            measurementCount: this.measurementCount,

            pack: {

                voltage_v: voltage,

                current_a: current,

                power_w: power,

                energy_wh: pack.energy_wh ?? null,

                soc_percent: pack.soc_percent ?? null,

                soc_measured_percent: pack.soc_percent ?? null,

                soc_ai_percent: this._getPackAISOC(),

                soh_percent: pack.soh_percent ?? null,

                rul_cycles: pack.rul_cycles ?? null,

                minCellV: stats.min,

                maxCellV: stats.max,

                avgCellV: stats.average,

                deltaCellV: stats.delta,

                maxTemp_c: maxTemp,

                avgTemp_c: avgTemp,

                coulombAccumulator_ah:
                    pack.coulombAccumulator_ah ?? null
            },

            cells: cells.map(cell => {

                const ai = this._getCellAIPrediction(
                    cell.index
                );

                return {

                    index: cell.index,

                    voltage_v: cell.voltage_v ?? null,

                    temperature_c: cell.temperature_c ?? null,

                    soc: this._getSOCPercent(ai),

                    soc_measured: cell.soc_percent ?? null,

                    soh: null,

                    balancing: cell.balancing ?? null,

                    wireBroken: cell.wireBroken ?? null,

                    sensorFault: cell.sensorFault ?? null,

                    resistance_mohm: cell.resistance_mohm ?? null,

                    deviation_mv: null,

                    phaseState: null,

                    ionFluxSpeed: null
                };
            }),

            bdu: sample.bdu || this._getBDU(),

            balancing: sample.balancing || null,

            sop: sample.sop || null,

            sos: sample.sos || {
                state: "UNKNOWN",
                reasons: null
            },

            diagnostics: sample.diagnostics || {
                sensorQuality: "UNKNOWN",
                pmuQuality: "UNKNOWN",
                activeFaults: null,
                latchedFaults: null,
                canActive: null,
                insulationState: "UNKNOWN"
            },

            stackTemperatures_c:
                sample.stackTemperatures_c || [],

            boardTemperature_c:
                sample.boardTemperature_c ?? null,

            ai: this.getAIStatus(),

            recentEvents: this.events.slice(0, 15),

            provenance: {

                batteryData: "EXTERNAL_MEASUREMENTS",

                predictions: "TRAINED_AI_MODELS",

                syntheticSimulation: false,

                protectionControl: "NOT_PERFORMED"
            }
        };
    }

    // ======================================================
    // MAIN TELEMETRY
    // ======================================================

    getTelemetry() {

        if (this.dataMode === "EXTERNAL_MEASUREMENTS") {
            return this._getExternalTelemetry();
        }

        // Advance simulation based on real elapsed time.
        // This also supports controllers that only call
        // getTelemetry() on a periodic refresh.

        if (this.simulationEnabled && !this.isPaused) {

            const now = Date.now();

            const elapsed = this._clamp(
                (now - this.lastWallClock) / 1000,
                0,
                1
            );

            this.lastWallClock = now;

            if (elapsed > 0) {
                this._advance(elapsed);
            }
        } else {
            this.lastWallClock = Date.now();
        }

        const stats = this._getCellStatistics(
            this.cells
        );

        const temperatures = this.cells.map(
            cell => cell.temperature_c
        );

        const maxTemp = Math.max(...temperatures);

        const avgTemp = temperatures.reduce(
            (sum, value) => sum + value,
            0
        ) / temperatures.length;

        const aiSOC = this._getPackAISOC();

        const sohReference = this.packSOH;

        const rulReference = Math.max(
            0,
            Math.round((sohReference - 80) * 120)
        );

        const cells = this.cells.map(cell => {

            const aiPrediction =
                this._getCellAIPrediction(cell.index);

            const aiCellSOC =
                this._getSOCPercent(aiPrediction);

            return {

                index: cell.index,

                voltage_v: this._isFinite(cell.voltage_v)
                    ? this._round(cell.voltage_v, 4)
                    : null,

                temperature_c: this._round(
                    cell.temperature_c,
                    2
                ),

                // Coulomb-counted synthetic reference SOC.
                soc: this._round(
                    cell.soc * 100,
                    2
                ),

                soc_ai_percent: aiCellSOC,

                soh: this._round(cell.soh, 2),

                balancing: cell.balancing,

                wireBroken: cell.wireBroken,

                sensorFault: cell.sensorFault,

                resistance_mohm: this._round(
                    cell.resistance_mohm,
                    3
                ),

                deviation_mv:
                    this._isFinite(cell.voltage_v)
                        ? this._round(
                            (cell.voltage_v - stats.average) * 1000,
                            2
                        )
                        : null,

                phaseState:
                    this.packCurrent > 2
                        ? "DISCHARGING"
                        : this.packCurrent < -2
                            ? "CHARGING"
                            : "IDLE",

                ionFluxSpeed: this._round(
                    Math.abs(this.packCurrent) /
                    this.nominalCapacityAh,
                    4
                )
            };
        });

        const moduleTemperatures = [];

        for (let i = 0; i < 4; i++) {

            const moduleCells = this.cells.slice(
                i * 4,
                i * 4 + 4
            );

            moduleTemperatures.push(
                moduleCells.reduce(
                    (sum, cell) => sum + cell.temperature_c,
                    0
                ) / moduleCells.length
            );
        }

        return {

            time_s: this.simulationTime,

            timestamp: new Date().toISOString(),

            source: "SYNTHETIC_DIGITAL_TWIN",

            measurementCount: this.measurementCount,

            sessionElapsed_s: this.simulationTime,

            pack: {

                voltage_v: this._round(this.packVoltage, 3),

                voltage_source: "SIMULATED_CELL_VOLTAGE_SUM",

                current_a: this._round(this.packCurrent, 3),

                power_w: this._round(this.packPower, 2),

                power_source: "SIMULATED_VOLTAGE_X_CURRENT",

                energy_wh: this._round(
                    this.dischargeEnergyWh,
                    2
                ),

                charge_energy_wh: this._round(
                    this.chargeEnergyWh,
                    2
                ),

                // BMS reference estimate.
                // Not a trained-model output.

                soc_percent: this._round(
                    this.packSOC * 100,
                    2
                ),

                soc_source: "SIMULATED_COULOMB_COUNTING",

                soc_ai_percent: aiSOC,

                soc_measured_percent: null,

                // Illustrative aging reference.
                // Actual SOH/RUL AI inference remains separate.

                soh_percent: this._round(
                    sohReference,
                    2
                ),

                soh_source: "SIMULATED_AGING_REFERENCE",

                rul_cycles: rulReference,

                rul_source: "SIMULATED_AGING_REFERENCE",

                minCellV: this._round(stats.min, 4),

                maxCellV: this._round(stats.max, 4),

                avgCellV: this._round(stats.average, 4),

                deltaCellV: this._round(stats.delta, 4),

                maxTemp_c: this._round(maxTemp, 2),

                avgTemp_c: this._round(avgTemp, 2),

                coulombAccumulator_ah: this._round(
                    this.totalDischargedAh,
                    4
                ),

                equivalentFullCycles: this._round(
                    this.equivalentFullCycles,
                    5
                )
            },

            cells,

            bdu: this._getBDU(),

            balancing: this._getBalancing(),

            sop: this._getSOP(),

            sos: this._getSOS(),

            diagnostics: this._getDiagnostics(),

            tmu: (() => {
                const temps = cells.map(c => c.temperature_c).filter(Number.isFinite);
                const minT = temps.length ? Math.min(...temps) : avgTemp;
                const maxT = temps.length ? Math.max(...temps) : maxTemp;
                const deltaT = Math.max(0, maxT - minT);
                const coolingDemandPct = maxT > 35 ? this._clamp(Math.round(((maxT - 35) / 20) * 100), 10, 100) : 0;
                const heatingActive = minT < 5;
                let deratingFactor = 1.0;
                if (maxT >= 60) deratingFactor = 0.0;
                else if (maxT > 50) deratingFactor = 0.5;
                else if (minT < 0) deratingFactor = 0.5;
                const status = maxT >= 60 ? "CRITICAL" : maxT > 50 ? "DERATING" : coolingDemandPct > 0 ? "COOLING_ACTIVE" : heatingActive ? "HEATING_ACTIVE" : "NOMINAL";
                return {
                    minTemp_c: this._round(minT, 2),
                    maxTemp_c: this._round(maxT, 2),
                    deltaT_c: this._round(deltaT, 2),
                    coolingDemandPct,
                    heatingActive,
                    deratingFactor,
                    status
                };
            })(),

            imd: (() => {
                const hasInsFault = this.faults.has("INSULATION_FAULT");
                const packV = Math.max(1, this.packVoltage || this.nominalPackVoltage);
                const resistanceKohm = hasInsFault ? 18.5 : 2450.0;
                const ohmPerVolt = this._round((resistanceKohm * 1000) / packV, 1);
                return {
                    isolationResistance_kohm: resistanceKohm,
                    ohmPerVolt,
                    hvilStatus: hasInsFault ? "OPEN" : "CLOSED",
                    status: hasInsFault ? "FAULT" : ohmPerVolt < 500 ? "WARNING" : "NOMINAL"
                };
            })(),

            sensorGate: (() => {
                const openWireCells = this.cells.filter(c => c.wireBroken).map(c => c.index);
                const sensorFaultCells = this.cells.filter(c => c.sensorFault).map(c => c.index);
                const hasFault = openWireCells.length > 0 || sensorFaultCells.length > 0 || this.faults.has("SENSOR_FAULT") || this.faults.has("WIRE_BREAK");
                return {
                    status: hasFault ? "FAULT" : "OK",
                    plausible: !hasFault,
                    openWireCells,
                    sensorFaultCells
                };
            })(),

            precharge: {
                rPrecharge_ohm: 100,
                cLoad_uf: 2000,
                tau_s: 0.20,
                busVoltage_v: this.bduState === "CLOSED" ? this._round(this.packVoltage, 2) : 0,
                packVoltage_v: this._round(this.packVoltage, 2),
                progressPct: this.bduState === "CLOSED" ? 100 : 0,
                state: this.bduState
            },

            passport: {
                packId: "LFP-16S-LF100LA-001",
                chemistry: this.chemistry,
                configuration: `${this.cellCount}S1P`,
                nominalEnergy_kwh: this._round(this.nominalPackEnergyWh / 1000, 2),
                soh_pct: this._round(this.packSOH, 2),
                equivalentFullCycles: this._round(this.equivalentFullCycles, 4),
                totalDischargedAh: this._round(this.totalDischargedAh, 3),
                totalChargedAh: this._round(this.totalChargedAh, 3),
                totalFaultEvents: this.events.filter(e => e.severity === "CRITICAL" || e.severity === "WARNING").length
            },

            stackTemperatures_c: moduleTemperatures.map(
                value => this._round(value, 2)
            ),

            boardTemperature_c: this._round(
                avgTemp + 1.5,
                2
            ),

            ai: this.getAIStatus(),

            recentEvents: this.events.slice(0, 15),

            provenance: {

                batteryData: "SYNTHETIC_DIGITAL_TWIN",

                predictions: "TRAINED_AI_MODELS",

                syntheticSimulation: true,

                protectionControl: "SIMULATED_LOGIC_ONLY",

                dataMode: this.dataMode,

                chemistry: this.chemistry,

                cellCount: this.cellCount
            }
        };
    }

    // ======================================================
    // PAUSE / RESUME
    // ======================================================

    pause() {

        this.isPaused = true;

        this.lastWallClock = Date.now();

        return true;
    }

    resume() {

        this.isPaused = false;

        this.lastWallClock = Date.now();

        return true;
    }

    // ======================================================
    // RESET
    // ======================================================

    reset() {

        this.faults.clear();

        this.measurements = null;

        this.measurementHistory = [];

        this.events = [];

        this.measurementCount = 0;

        this.simulationTime = 0;

        this.totalDischargedAh = 0;

        this.totalChargedAh = 0;

        this.dischargeEnergyWh = 0;

        this.chargeEnergyWh = 0;

        this.equivalentFullCycles = 0;

        this.packSOC = 0.78;

        this.packSOH = 97.8;
        this.packCurrent = 0;
        this.packPower = 0;

        this.operatingMode = "IDLE";

        this.dataMode = "SIMULATION";

        this.simulationEnabled = true;

        this.isPaused = true;

        this.bduState = "CLOSED";

        this.bmsPermit = true;

        this.contactors = {

            mainPositive: true,
            mainNegative: true,
            precharge: false,

            feedbackPos: true,
            feedbackNeg: true,
            feedbackPre: false
        };

        this.cells.forEach(cell => {

            const index = cell.index - 1;
            cell.soc = this._clamp(
                0.78 + ((index % 5) - 2) * 0.0015,
                0.05,
                0.98
            );

            cell.soh = this.packSOH - (index % 4) * 0.05;
            cell.capacityAh =
                this.nominalCapacityAh * (0.985 + (index % 7) * 0.0025);
            cell.resistanceOhm = 0.0008 + (index % 10) * 0.000045;
            cell.temperature_c = 24 + (index % 5) * 0.25;
            cell.voltage_v = 0;
            cell.previousVoltage_v = 0;
            cell.resistance_mohm = null;

            cell.voltageOffset = 0;

            cell.temperatureOffset = 0;

            cell.sensorFault = false;

            cell.wireBroken = false;

            cell.balancing = false;

            cell.removedAh = (1 - cell.soc) * cell.capacityAh;

            cell.chargedAh = 0;

            cell.history = [];
        });

        this.inferenceResults = {

            soc: {
                status: "INPUTS_UNAVAILABLE",
                predictions: [],
                errors: [],
                error: "Waiting for new AI inference."
            },

            soh: {
                status: "INPUTS_UNAVAILABLE",
                prediction: null,
                error: "Model feature mapping has not been supplied."
            },

            rul: {
                status: "INPUTS_UNAVAILABLE",
                prediction: null,
                error: "Model feature mapping has not been supplied."
            }
        };

        this.lastInferenceTime = {};

        this.aiLastInferenceTime = 0;

        this.aiInferenceInFlight = false;

        this.predictionInputs = null;

        this.lastError = null;

        this.sessionStartedAt = new Date().toISOString();

        this.lastWallClock = Date.now();
        this.packCurrent = 0;
        this.packPower = 0;

        this._refreshCellVoltages(0);

        this.packVoltage = this._calculatePackVoltage();

        this._recordEvent(
            "DIGITAL_TWIN_RESET",
            "Digital twin demonstration session reset.",
            "INFO"
        );
        this._persistState();

        return true;
    }

    // ======================================================
    // ENGINE STATUS
    // ======================================================

    getStatus() {

        return {

            dataAvailable: true,

            measurementCount: this.measurementCount,

            source: this.dataMode === "SIMULATION"
                ? "SYNTHETIC_DIGITAL_TWIN"
                : this.measurements?.source || null,

            timestamp: new Date().toISOString(),

            ai: this.getAIStatus(),

            simulationEnabled: this.simulationEnabled,

            syntheticDataEnabled:
                this.dataMode === "SIMULATION",

            dataMode: this.dataMode,

            operatingMode: this.operatingMode,

            paused: this.isPaused,

            lastError: this.lastError
        };
    }
}


// ==========================================================
// EXPORTS
// ==========================================================

if (
    typeof module !== "undefined" &&
    module.exports
) {

    module.exports = {
        BMSSimulationEngine
    };
}

if (typeof window !== "undefined") {

    window.BMSSimulationEngine =
        BMSSimulationEngine;
}
