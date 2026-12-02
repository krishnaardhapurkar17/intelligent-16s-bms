
/**
 * INTELLIGENT 16S BMS
 * Digital Twin Dashboard Controller
 *
 * Supports:
 * 1. Synthetic 16S LFP digital-twin demonstration
 * 2. External measurement ingestion
 * 3. Trained SOC AI inference
 * 4. Trained SOH/RUL AI inference
 * 5. Simulated BMS protection and fault demonstrations
 *
 * All simulation values are labelled as synthetic.
 * AI outputs are research-only and cannot control hardware.
 */

class BMSUIController {

    constructor() {

        this.engine = new BMSSimulationEngine();

        this.aiEstimators = new BMSBatteryAIEstimators();

        this.canBus = typeof BMSCANBusMonitor !== "undefined"
            ? new BMSCANBusMonitor(this.engine)
            : null;

        this.scenarios = typeof BMSExaminationScenarios !== "undefined"
            ? new BMSExaminationScenarios(this.engine, this)
            : null;

        this.currentTab = "tab-overview";

        this.currentView = "driver";

        this.charts = {};

        this.isRunning = false;

        this.simSubStepsPerTick = 15;

        this.refreshInterval = null;

        this.peakCurrent = null;

        this.peakPower = null;

        this.faultCount = 0;

        this.lastTelemetry = null;

        this.lastRenderedEventKey = null;

        this.aiModelsLoaded = false;

        this.conditionUpdateInFlight = false;

        this.checkpointLoadError = null;

        this.checkpointSaveTimer = null;

        this.checkpointSaveChain = Promise.resolve();

        this.demoConfig = {
            vehicleModules: 10,
            consumptionWhPerKm: 150,
            durationMinutes: 5
        };

        this.init();
    }

    // ======================================================
    // INITIALIZATION
    // ======================================================

    async init() {

        try {
            const response = await fetch("/api/checkpoint");
            if (!response.ok) {
                throw new Error(
                    `Checkpoint request failed: ${response.status}`
                );
            }

            const payload = await response.json();
            if (payload.checkpoint) {
                if (!this.engine.restoreCheckpoint(payload.checkpoint)) {
                    throw new Error("Saved battery checkpoint is invalid.");
                }
                this.demoConfig = this._normalizeDemoConfig(
                    payload.checkpoint.demoConfig
                );
            }
        } catch (error) {
            this.checkpointLoadError = error;
            console.error("[BMS] Unable to load file checkpoint:", error);
        }

        try {

            await this.aiEstimators.loadModels();

            this.aiModelsLoaded = true;

            this.engine.setAIEstimators(
                this.aiEstimators
            );

            const aiStatus = this.engine.getAIStatus();
            if (
                aiStatus.soc.status !== "AVAILABLE" ||
                aiStatus.soh.status !== "AVAILABLE" ||
                aiStatus.rul.status !== "AVAILABLE"
            ) {
                const inputs = this.engine.predictionInputs ||
                    this._getCurrentPredictionInputs();
                if (!this.engine.predictionInputs) {
                    delete inputs.rul;
                }
                await this.engine.runAIInference(inputs);
            }

            console.info(
                "[BMS] AI estimators connected to digital twin."
            );

        } catch (error) {

            console.warn(
                "[BMS] AI models unavailable:",
                error
            );
        }

        this._setupNavigation();

        this._setupControls();
        this._setText("btn-sim-play-pause", "Resume Simulation");

        this._setupVehicleModeButtons();

        this._setupDemoControls();

        this._setupCheckpointHandlers();

        this._setupDemoBar();

        this._setupCharts();

        this._renderInitialViews();
        const modeLabels = {
            IDLE: "Parked",
            DISCHARGE: "Driving",
            CHARGE: "Charging"
        };
        this._setText(
            "d-scenario-status",
            `${modeLabels[this.engine.operatingMode] || "Current"} scenario restored. Choose a step to advance the simulation.`
        );

        this.startTelemetryRefresh();
        this._setText(
            "status-checkpoint",
            this.checkpointLoadError
                ? "Checkpoint unavailable"
                : "Checkpoint restored"
        );
        if (!this.checkpointLoadError) {
            await this._persistCheckpoint();
        }

        console.info(
            "[BMS] 16S LFP digital twin dashboard initialized."
        );
    }

    // ======================================================
    // GENERAL HELPERS
    // ======================================================

    _isValid(value) {

        return (
            typeof value === "number" &&
            Number.isFinite(value)
        );
    }

    _format(value, decimals = 1, suffix = "") {

        return this._isValid(value)
            ? `${value.toFixed(decimals)}${suffix}`
            : "--";
    }

    _setText(id, value) {

        const element = document.getElementById(id);

        if (element) {
            element.textContent = value;
        }
    }

    _setStatus(id, label, state = "unknown") {

        const element = document.getElementById(id);

        if (!element) return;

        element.textContent = label;

        element.dataset.status = state;
    }

    _getTelemetry() {

        try {

            return this.engine.getTelemetry();

        } catch (error) {

            console.error(
                "[BMS] Unable to retrieve telemetry:",
                error
            );

            return null;
        }
    }

    _getDataSource(telemetry) {

        if (!telemetry) return "UNKNOWN";

        const provenance = telemetry.provenance || {};

        const batteryData = provenance.batteryData;

        if (typeof batteryData === "string") {
            return batteryData;
        }

        return (
            batteryData?.source ||
            telemetry.source ||
            provenance.dataMode ||
            "UNKNOWN"
        );
    }

    _isSimulation(telemetry) {

        return (
            this._getDataSource(telemetry) ===
            "SYNTHETIC_DIGITAL_TWIN"
        );
    }

    _escapeHTML(value) {

        return String(value ?? "").replace(
            /[&<>"']/g,
            character => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            })[character]
        );
    }

    // ======================================================
    // MEASUREMENT INPUT
    // ======================================================

    /**
     * Public external measurement interface.
     *
     * Example:
     * await window.BMSApp.ingestMeasurements(sample);
     *
     * Calling this switches the engine to external
     * measurement mode.
     */

    async ingestMeasurements(sample) {

        if (!sample || typeof sample !== "object") {

            throw new TypeError(
                "A valid measurement object is required."
            );
        }

        if (
            typeof this.engine.ingestMeasurements !== "function"
        ) {

            throw new Error(
                "Measurement ingestion is not supported."
            );
        }

        const result =
            await this.engine.ingestMeasurements(sample);

        this.refreshDashboard();

        return result;
    }

    // ======================================================
    // REFRESH LOOP
    // ======================================================

    startTelemetryRefresh() {

        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = null;
        }

        if (!this.isRunning) {
            return;
        }

        this.refreshInterval = setInterval(() => {

            this.refreshDashboard();

        }, 1000);
    }

    refreshDashboard() {

        if (this.isRunning && this.engine && typeof this.engine.step === "function") {
            const subSteps = this.simSubStepsPerTick || 1;
            for (let i = 0; i < subSteps; i++) {
                this.engine.step(1.0);
            }
        }

        const telemetry = this._getTelemetry();

        if (!telemetry) return;

        this.lastTelemetry = telemetry;

        this._updateUI(telemetry);
        this._scheduleCheckpointSave();
    }

    async updateCondition() {
        if (this.engine.dataMode !== "SIMULATION") {
            console.warn(
                "[BMS] Condition update is available only in simulation mode."
            );
            this._setText(
                "d-scenario-status",
                "Switch back to simulation mode to update this demonstration."
            );
            return false;
        }

        if (this.conditionUpdateInFlight) return false;
        this.conditionUpdateInFlight = true;
        const updateButton = document.getElementById("btn-condition-update");
        if (updateButton) updateButton.disabled = true;

        try {
            if (this.isRunning) {
                this.engine.pause();
                this.isRunning = false;
                this.startTelemetryRefresh();
                this._setText("btn-sim-play-pause", "Resume Simulation");
            }

            const seconds = this.demoConfig.durationMinutes * 60;
            this.engine.advanceCondition(seconds);
            const inputs = this._getCurrentPredictionInputs();
            if (this.aiModelsLoaded) {
                await this.engine.runAIInference({
                    soc: inputs.soc,
                    soh: inputs.soh,
                    rul: inputs.rul
                });
            }
            this.refreshDashboard();
            await this._persistCheckpoint();
            this._setText(
                "d-scenario-status",
                `Advanced ${this.demoConfig.durationMinutes} simulated minute${this.demoConfig.durationMinutes === 1 ? "" : "s"} in ${this.engine.operatingMode.toLowerCase()} mode. Condition saved.`
            );
            return true;
        } catch (error) {
            console.error("[BMS] Condition update failed:", error);
            this._setText(
                "d-scenario-status",
                `Update failed: ${error.message}`
            );
            return false;
        } finally {
            this.conditionUpdateInFlight = false;
            if (updateButton) updateButton.disabled = false;
        }
    }

    // ======================================================
    // VEHICLE STATE SELECTOR (RUNNING / PARKED / CHARGING)
    // ======================================================

    _setupVehicleModeButtons() {
        const bind = (id, mode) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            btn.addEventListener("click", async () => {
                if (this.isRunning) {
                    this.engine.pause();
                    this.isRunning = false;
                    this.startTelemetryRefresh();
                    this._setText("btn-sim-play-pause", "Resume Simulation");
                }
                if (typeof this.engine.setOperatingMode === "function") {
                    const result = this.engine.setOperatingMode(mode);
                    if (!result.accepted) {
                        this._setText(
                            "d-scenario-status",
                            result.reason
                        );
                        return;
                    }
                }
                this._setText(
                    "d-scenario-status",
                    `${mode === "DISCHARGE" ? "Driving" : mode === "CHARGE" ? "Charging" : "Parked"} selected. Advance the scenario to apply this operating profile.`
                );
                this.refreshDashboard();
                await this._persistCheckpoint();
            });
        };

        bind("btn-veh-running", "DISCHARGE");
        bind("btn-veh-parked", "IDLE");
        bind("btn-veh-charging", "CHARGE");
    }

    _normalizeDemoConfig(config = {}) {
        const defaults = {
            vehicleModules: 10,
            consumptionWhPerKm: 150,
            durationMinutes: 5
        };
        const value = { ...defaults, ...(config || {}) };
        const allowedDurations = [1, 5, 15, 30];

        if (
            !Number.isInteger(value.vehicleModules) ||
            value.vehicleModules < 1 ||
            value.vehicleModules > 10
        ) {
            throw new RangeError(
                "Vehicle module count must be an integer from 1 to 10."
            );
        }
        if (
            typeof value.consumptionWhPerKm !== "number" ||
            !Number.isFinite(value.consumptionWhPerKm) ||
            value.consumptionWhPerKm < 80 ||
            value.consumptionWhPerKm > 400
        ) {
            throw new RangeError(
                "Vehicle consumption must be from 80 to 400 Wh/km."
            );
        }
        if (!allowedDurations.includes(value.durationMinutes)) {
            throw new RangeError(
                "Simulation duration must be 1, 5, 15, or 30 minutes."
            );
        }

        return value;
    }

    _setupDemoControls() {
        const controls = [
            {
                id: "vehicle-module-count",
                key: "vehicleModules",
                read: Number
            },
            {
                id: "vehicle-consumption",
                key: "consumptionWhPerKm",
                read: Number
            },
            {
                id: "scenario-duration",
                key: "durationMinutes",
                read: Number
            }
        ];

        for (const control of controls) {
            const input = document.getElementById(control.id);
            if (!input) continue;

            input.addEventListener("change", async () => {
                try {
                    this.demoConfig = this._normalizeDemoConfig({
                        ...this.demoConfig,
                        [control.key]: control.read(input.value)
                    });
                    this.refreshDashboard();
                    await this._persistCheckpoint();
                    this._setText(
                        "d-scenario-status",
                        "Vehicle assumptions updated and saved."
                    );
                } catch (error) {
                    console.error(
                        "[BMS] Invalid demonstration configuration:",
                        error
                    );
                    this._setText("d-scenario-status", error.message);
                } finally {
                    this._renderDemoConfig();
                }
            });
        }

        this._renderDemoConfig();
    }

    _renderDemoConfig() {
        const fields = {
            "vehicle-module-count": this.demoConfig.vehicleModules,
            "vehicle-consumption": this.demoConfig.consumptionWhPerKm,
            "scenario-duration": this.demoConfig.durationMinutes
        };

        for (const [id, value] of Object.entries(fields)) {
            const field = document.getElementById(id);
            if (field) field.value = String(value);
        }
    }

    _getCurrentPredictionInputs() {
        const modelIds = BMSBatteryAIEstimators.MODEL_IDS;
        const sohModel = this.aiEstimators.models.get(modelIds.SOH);
        const rulModel = this.aiEstimators.models.get(modelIds.RUL);
        const soc = this.engine._buildSOCFeatures(this.engine.cells[0]);
        const soh = {
            ...(sohModel?.feature_imputation || {}),
            cumulative_cycles: this.engine.equivalentFullCycles
        };
        const currentSoh = Number.isFinite(
            this.engine.inferenceResults.soh.prediction
        )
            ? this.engine.inferenceResults.soh.prediction
            : this.engine.packSOH;
        const rul = {
            ...(rulModel?.feature_imputation || {}),
            cumulative_cycles: this.engine.equivalentFullCycles,
            soh_pct: currentSoh
        };

        return { soc, soh, rul };
    }

    _predictionFeatureLabel(feature) {
        const labels = {
            voltage_v: ["Cell voltage", "V"],
            temperature_c: ["Cell temperature", "°C"],
            dv_dt: ["Voltage change rate", "V/s"],
            v_rolling_mean_10: ["10-s mean voltage", "V"],
            v_rolling_std_10: ["10-s voltage deviation", "V"],
            t_elapsed_s: ["Elapsed time", "s"],
            cap_removed_ah: ["Capacity removed", "Ah"],
            cumulative_cycles: ["Cumulative cycles", "cycles"],
            pulse_resistance_ohm_mean: ["Mean pulse resistance", "Ω"],
            pulse_soc_count: ["Pulse SOC sample count", "count"],
            soh_pct: ["SOH", "%"],
            soh_fade_pct_per_1000_cycles: [
                "SOH fade per 1,000 cycles",
                "% / 1,000 cycles"
            ]
        };

        return labels[feature] || [
            feature.replace(/_/g, " "),
            ""
        ];
    }

    _setupPredictionInputs() {
        const container = document.getElementById(
            "prediction-input-groups"
        );
        const form = document.getElementById("prediction-input-form");
        const currentButton = document.getElementById(
            "btn-prediction-use-current"
        );
        if (!container || !form) return;

        const availableInputs = this.engine.predictionInputs ||
            this._getCurrentPredictionInputs();
        const modelGroups = [
            {
                key: "soc",
                modelId: BMSBatteryAIEstimators.MODEL_IDS.SOC,
                title: "SOC model inputs"
            },
            {
                key: "soh",
                modelId: BMSBatteryAIEstimators.MODEL_IDS.SOH,
                title: "SOH model inputs"
            },
            {
                key: "rul",
                modelId: BMSBatteryAIEstimators.MODEL_IDS.RUL,
                title: "RUL model inputs"
            }
        ];

        container.replaceChildren();

        for (const group of modelGroups) {
            const model = this.aiEstimators.models.get(group.modelId);
            if (
                !model ||
                model.available !== true ||
                !Array.isArray(model.features) ||
                model.features.length === 0
            ) continue;

            const section = document.createElement("section");
            section.className = "prediction-input-group";
            const heading = document.createElement("h4");
            heading.textContent = group.title;
            section.appendChild(heading);

            if (group.key !== "soc") {
                const note = document.createElement("p");
                note.className = "kpi-sub";
                note.textContent =
                    "Pulse-test and fade-history features not measured by this demo use model defaults.";
                section.appendChild(note);
            }

            const fields = document.createElement("div");
            fields.className = "prediction-input-fields";
            for (const feature of model.features || []) {
                const [labelText, unitText] =
                    this._predictionFeatureLabel(feature);
                const field = document.createElement("div");
                field.className = "prediction-field";

                const label = document.createElement("label");
                const inputId = `prediction-${group.key}-${feature}`;
                label.htmlFor = inputId;
                label.append(document.createTextNode(labelText));
                if (unitText) {
                    const unit = document.createElement("span");
                    unit.textContent = unitText;
                    label.appendChild(unit);
                }

                const input = document.createElement("input");
                input.id = inputId;
                input.name = feature;
                input.type = "number";
                input.step = "any";
                input.required = true;
                input.dataset.model = group.key;
                input.dataset.feature = feature;
                const value = availableInputs[group.key]?.[feature];
                input.value = Number.isFinite(value)
                    ? String(value)
                    : "";

                field.append(label, input);
                fields.appendChild(field);
            }
            section.appendChild(fields);
            container.appendChild(section);
        }

        if (container.childElementCount !== modelGroups.length) {
            const predictButton = document.getElementById(
                "btn-prediction-run"
            );
            if (predictButton) predictButton.disabled = true;
            this._setText(
                "prediction-form-status",
                "All three trained models and their feature metadata are required."
            );
            return;
        }

        form.addEventListener("submit", event => {
            event.preventDefault();
            this._runPredictionFromInputs();
        });

        if (currentButton) {
            currentButton.addEventListener("click", () => {
                this._populatePredictionInputs(
                    this._getCurrentPredictionInputs()
                );
                this._setText(
                    "prediction-form-status",
                    "Current synthetic battery features loaded into the form."
                );
            });
        }

        this._setText(
            "prediction-form-status",
            "Edit any model feature or load the current condition."
        );
    }

    _readPredictionInputs() {
        const inputs = {
            soc: {},
            soh: {},
            rul: {}
        };
        const fields = document.querySelectorAll(
            "#prediction-input-groups input"
        );

        for (const field of fields) {
            field.setCustomValidity("");
            const value = field.valueAsNumber;
            if (!Number.isFinite(value)) {
                field.setCustomValidity("Enter a finite number.");
                field.reportValidity();
                return null;
            }
            inputs[field.dataset.model][field.dataset.feature] = value;
        }

        return inputs;
    }

    _populatePredictionInputs(values) {
        const fields = document.querySelectorAll(
            "#prediction-input-groups input"
        );
        for (const field of fields) {
            const value =
                values[field.dataset.model]?.[field.dataset.feature];
            field.value = Number.isFinite(value) ? String(value) : "";
        }
    }

    async _runPredictionFromInputs() {
        const button = document.getElementById("btn-prediction-run");
        if (button) button.disabled = true;
        this._setText("prediction-form-status", "Running trained models...");

        try {
            const inputs = this._readPredictionInputs();
            if (!inputs) {
                this._setText(
                    "prediction-form-status",
                    "Enter a finite number for every required model feature."
                );
                return;
            }

            const result = await this.engine.runAIInference(inputs);
            this.refreshDashboard();
            await this._persistCheckpoint();
            const statuses = [
                `SOC ${result.soc.status}`,
                `SOH ${result.soh.status}`,
                `RUL ${result.rul.status}`
            ];
            this._setText(
                "prediction-form-status",
                `Prediction complete: ${statuses.join(" | ")}. Inputs and condition saved.`
            );
        } catch (error) {
            console.error("[BMS] Prediction from inputs failed:", error);
            this._setText(
                "prediction-form-status",
                `Prediction failed: ${error.message}`
            );
        } finally {
            if (button) button.disabled = false;
        }
    }

    _scheduleCheckpointSave() {
        if (this.checkpointLoadError) return;
        if (this.checkpointSaveTimer) {
            clearTimeout(this.checkpointSaveTimer);
        }
        this.checkpointSaveTimer = setTimeout(() => {
            this.checkpointSaveTimer = null;
            this._persistCheckpoint();
        }, 300);
    }

    _persistCheckpoint() {
        if (this.checkpointLoadError) {
            this._setText("status-checkpoint", "Checkpoint unavailable");
            return Promise.resolve(false);
        }

        const checkpoint = this._getDashboardCheckpoint();
        this.checkpointSaveChain = this.checkpointSaveChain
            .catch(() => false)
            .then(async () => {
                const response = await fetch("/api/checkpoint", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(checkpoint)
                });
                const result = await response.json();
                if (!response.ok) {
                    throw new Error(
                        result.error ||
                        `Checkpoint save failed: ${response.status}`
                    );
                }
                this._setText("status-checkpoint", "Checkpoint saved to file");
                return true;
            })
            .catch(error => {
                console.error("[BMS] Unable to save file checkpoint:", error);
                this._setText("status-checkpoint", "Checkpoint save failed");
                return false;
            });
        return this.checkpointSaveChain;
    }

    _setupCheckpointHandlers() {
        window.addEventListener("pagehide", () => {
            if (this.checkpointLoadError) return;
            const blob = new Blob(
                [JSON.stringify(this._getDashboardCheckpoint())],
                { type: "application/json" }
            );
            if (!navigator.sendBeacon("/api/checkpoint", blob)) {
                fetch("/api/checkpoint", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: blob,
                    keepalive: true
                }).catch(error => {
                    console.error(
                        "[BMS] Unable to send close checkpoint:",
                        error
                    );
                });
            }
        });
    }

    _getDashboardCheckpoint() {
        return {
            ...this.engine.getCheckpoint(),
            demoConfig: { ...this.demoConfig }
        };
    }

    // ======================================================
    // GUIDED DEMO BAR (STEP-BY-STEP WALKTHROUGH)
    // ======================================================

    _setupDemoBar() {
        const select = document.getElementById("demo-scenario-select");
        const prevBtn = document.getElementById("btn-demo-prev");
        const nextBtn = document.getElementById("btn-demo-next");

        if (!select) return;

        const demoSteps = [
            {
                title: "1. Normal Operation (16S LFP Pack)",
                desc: "Pack in AUTO mode. 16S EVE LF100LA (51.2V nominal, 100Ah), 1-RC Thevenin ECM, BDU CLOSED.",
                action: () => {
                    if (typeof this.engine.clearAllFaults === "function") this.engine.clearAllFaults();
                    if (typeof this.engine.setOperatingMode === "function") this.engine.setOperatingMode("AUTO");
                    this.switchTab("tab-overview");
                }
            },
            {
                title: "2. CMU: 16-Cell Monitoring & Balancing",
                desc: "TI BQ76952 AFE monitors all 16 cell voltages & NTC temperatures with passive/active balancing.",
                action: () => {
                    this.switchTab("tab-cells");
                }
            },
            {
                title: "3. BDU & R-C Precharge Physics",
                desc: "5-state BDU contactor machine (OPEN -> PRECHARGE -> CLOSED) with 100 ohm / 2000 uF precharge.",
                action: () => {
                    this.switchTab("tab-bdu");
                }
            },
            {
                title: "4. TMU, IMD, Sensor Gate & Battery Passport",
                desc: "Supervisory subsystems: Thermal Management, Insulation Monitor, Sensor Safety Gate, and Passport.",
                action: () => {
                    this.switchTab("tab-subsystems");
                }
            },
            {
                title: "5. Fault 1: Cell Overvoltage (COV) & BDU Trip",
                desc: "Injected CELL_OVERVOLTAGE. Protection trips BDU contactors (TRIPPED) and revokes BMS permit.",
                action: () => {
                    if (typeof this.engine.clearAllFaults === "function") this.engine.clearAllFaults();
                    this.engine.injectFault("CELL_OVERVOLTAGE");
                    this.switchTab("tab-faults");
                }
            },
            {
                title: "6. Fault 2: Overtemperature (OTP) & Derating",
                desc: "Injected CELL_OVERTEMPERATURE. Diagnostic event logged, SOS drops, and BDU isolates pack.",
                action: () => {
                    if (typeof this.engine.clearAllFaults === "function") this.engine.clearAllFaults();
                    this.engine.injectFault("CELL_OVERTEMPERATURE");
                    this.switchTab("tab-faults");
                }
            },
            {
                title: "7. Fault 3: Insulation / HVIL Fault (IMD)",
                desc: "Injected INSULATION_FAULT. Isolation resistance drops to 18.5 kohm, HVIL opens, BDU trips.",
                action: () => {
                    if (typeof this.engine.clearAllFaults === "function") this.engine.clearAllFaults();
                    this.engine.injectFault("INSULATION_FAULT");
                    this.switchTab("tab-subsystems");
                }
            },
            {
                title: "8. Fault 4: Open-Wire Sensor Safety Gate",
                desc: "Injected WIRE_BREAK. Sensor Safety Gate flags open-wire cell and degrades plausibility.",
                action: () => {
                    if (typeof this.engine.clearAllFaults === "function") this.engine.clearAllFaults();
                    this.engine.injectFault("WIRE_BREAK");
                    this.switchTab("tab-subsystems");
                }
            },
            {
                title: "9. Fault Recovery & BDU Contactor Reset",
                desc: "Cleared all faults. BDU contactors recover to CLOSED and BMS permit is restored.",
                action: () => {
                    if (typeof this.engine.clearAllFaults === "function") this.engine.clearAllFaults();
                    this.switchTab("tab-bdu");
                }
            },
            {
                title: "10. SOC Estimate & Pack Analytics",
                desc: "Review the coulomb-counted digital-twin SOC reference and battery analytics.",
                action: () => {
                    this.switchTab("tab-analytics");
                }
            }
        ];

        select.innerHTML = "";
        demoSteps.forEach((step, idx) => {
            const opt = document.createElement("option");
            opt.value = String(idx);
            opt.textContent = step.title;
            select.appendChild(opt);
        });

        this._demoStepIdx = 0;

        const applyStep = () => {
            const step = demoSteps[this._demoStepIdx];
            if (!step) return;
            select.value = String(this._demoStepIdx);
            this._setText("demo-step-title", step.title);
            this._setText("demo-step-desc", step.desc);
            step.action();
            this.refreshDashboard();
        };

        select.addEventListener("change", () => {
            this._demoStepIdx = Number(select.value) || 0;
            applyStep();
        });

        if (prevBtn) {
            prevBtn.addEventListener("click", () => {
                this._demoStepIdx = Math.max(0, this._demoStepIdx - 1);
                applyStep();
            });
        }

        if (nextBtn) {
            nextBtn.addEventListener("click", () => {
                this._demoStepIdx = (this._demoStepIdx + 1) % demoSteps.length;
                applyStep();
            });
        }

        this._setText("demo-step-title", demoSteps[0].title);
        this._setText("demo-step-desc", demoSteps[0].desc);
    }

    // ======================================================
    // SIMULATION CONTROL
    // ======================================================

    pauseSimulation() {

        if (this.isRunning) {

            this.engine.pause();

            this.isRunning = false;

        } else {

            this.engine.resume();

            this.isRunning = true;
        }

        const button = document.getElementById(
            "btn-sim-play-pause"
        );

        if (button) {

            button.textContent = this.isRunning
                ? "Pause Simulation"
                : "Resume Simulation";
        }

        this.startTelemetryRefresh();

        this._setText(
            "status-monitoring",
            this.isRunning
                ? "Simulation running"
                : "Simulation paused"
        );

        this.refreshDashboard();
    }

    async resetSimulation() {

        if (typeof this.engine.reset === "function") {
            this.engine.reset();
        }

        this.isRunning = false;
        this.startTelemetryRefresh();

        this.peakCurrent = null;

        this.peakPower = null;

        this.faultCount = 0;

        this.lastRenderedEventKey = null;

        Object.values(this.charts).forEach(chart => {

            if (chart && typeof chart.clear === "function") {
                chart.clear();
            }
        });

        this.engine.pause();

        const button = document.getElementById(
            "btn-sim-play-pause"
        );

        if (button) {
            button.textContent = "Resume Simulation";
        }

        if (this.aiModelsLoaded) {
            await this.engine.runAIInference();
            this._populatePredictionInputs(
                this.engine.predictionInputs
            );
        }
        this.refreshDashboard();
    }

    // ======================================================
    // NAVIGATION
    // ======================================================

    setView(view) {

        this.currentView = view;

        const driver = document.getElementById(
            "view-driver"
        );

        const simulation = document.getElementById(
            "view-simulation"
        );

        const driverButton = document.getElementById(
            "btn-driver-mode"
        );

        const simulationButton = document.getElementById(
            "btn-sim-mode"
        );

        if (driver) {
            driver.classList.toggle(
                "active",
                view === "driver"
            );
        }

        if (simulation) {
            simulation.classList.toggle(
                "active",
                view === "simulation"
            );
        }

        if (driverButton) {
            driverButton.classList.toggle(
                "active",
                view === "driver"
            );
        }

        if (simulationButton) {
            simulationButton.classList.toggle(
                "active",
                view === "simulation"
            );
        }

        window.dispatchEvent(new Event("resize"));
    }

    _setupNavigation() {

        document.querySelectorAll("[data-tab]").forEach(
            element => {

                element.addEventListener("click", event => {

                    event.preventDefault();

                    const targetTab =
                        element.getAttribute("data-tab");

                    if (targetTab) {
                        this.switchTab(targetTab);
                    }
                });
            }
        );

        const driverButton = document.getElementById(
            "btn-driver-mode"
        );

        if (driverButton) {
            driverButton.addEventListener(
                "click",
                () => this.setView("driver")
            );
        }

        const simulationButton = document.getElementById(
            "btn-sim-mode"
        );

        if (simulationButton) {
            simulationButton.addEventListener(
                "click",
                () => this.setView("simulation")
            );
        }
    }

    switchTab(tabId) {

        this.currentTab = tabId;

        document.querySelectorAll(".nav-item").forEach(
            item => {

                item.classList.toggle(
                    "active",
                    item.getAttribute("data-tab") === tabId
                );
            }
        );

        document.querySelectorAll(".tab-pane").forEach(
            pane => {

                pane.classList.toggle(
                    "active",
                    pane.id === tabId
                );
            }
        );

        window.dispatchEvent(new Event("resize"));

        this.refreshDashboard();
    }

    // ======================================================
    // CHART INITIALIZATION
    // ======================================================

    _setupCharts() {

        try {

            this.charts.packElectrical =
                new BMSRealtimeChart(
                    "chart-pack-electrical",
                    {
                        title: "Pack Voltage",
                        yUnit: "V",

                        series: [
                            {
                                key: "packVoltage",
                                color: "#0066cc",
                                label: "Pack Voltage"
                            }
                        ]
                    }
                );

            this.charts.cellVoltages =
                new BMSRealtimeChart(
                    "chart-cell-spectrum",
                    {
                        title: "Cell Voltage Spread",
                        yUnit: "V",

                        yMin: 2.0,
                        yMax: 3.8,

                        series: [
                            {
                                key: "maxV",
                                color: "#cc0000",
                                label: "Maximum"
                            },
                            {
                                key: "avgV",
                                color: "#0066cc",
                                label: "Average"
                            },
                            {
                                key: "minV",
                                color: "#00aa00",
                                label: "Minimum"
                            }
                        ]
                    }
                );

            this.charts.analyticsSocSoh =
                new BMSRealtimeChart(
                    "chart-analytics-soc-soh",
                    {
                        title: "SOC and SOH",
                        yUnit: "%",

                        yMin: 0,
                        yMax: 105,

                        series: [
                            {
                                key: "soc",
                                color: "#0066cc",
                                label: "SOC Reference"
                            },
                            {
                                key: "soh",
                                color: "#00aa00",
                                label: "SOH Reference"
                            }
                        ]
                    }
                );

        } catch (error) {

            console.warn(
                "[BMS] Chart initialization failed:",
                error
            );
        }
    }

    // ======================================================
    // CONTROL INITIALIZATION
    // ======================================================

    _setupControls() {

        // Operating mode controls are now enabled for
        // the digital-twin demonstration only.

        const updateConditionButton = document.getElementById(
            "btn-condition-update"
        );
        if (updateConditionButton) {
            updateConditionButton.addEventListener(
                "click",
                () => this.updateCondition()
            );
        }

        document.querySelectorAll(
            "[data-bms-mode]"
        ).forEach(button => {

            button.disabled = false;

            button.title =
                "Changes the digital-twin operating profile.";

            button.addEventListener("click", () => {

                const mode =
                    button.dataset.bmsMode ||
                    button.dataset.mode ||
                    button.textContent.trim();

                const result =
                    this.engine.setOperatingMode(mode);

                if (!result.accepted) {

                    console.warn(
                        "[BMS] Operating mode rejected:",
                        result.reason
                    );

                    return;
                }

                this.refreshDashboard();
            });
        });

        // Simulation speed is not implemented in the engine.
        // Keep the selector disabled to avoid a misleading control.

        const speedSelect = document.getElementById(
            "sim-speed-select"
        );

        if (speedSelect) {

            speedSelect.disabled = true;

            speedSelect.title =
                "Simulation speed control is not implemented.";
        }

        const playPause = document.getElementById(
            "btn-sim-play-pause"
        );

        if (playPause) {

            playPause.textContent = "Resume Simulation";

            playPause.addEventListener(
                "click",
                () => this.pauseSimulation()
            );
        }

        const resetButton = document.getElementById(
            "btn-sim-reset"
        );

        if (resetButton) {

            resetButton.title =
                "Reset the digital-twin demonstration session.";

            resetButton.addEventListener(
                "click",
                () => this.resetSimulation()
            );
        }

        // Fault injection is available only in the
        // synthetic demonstration environment.

        document.querySelectorAll(
            "[data-fault-inject]"
        ).forEach(button => {

            button.disabled = false;

            button.title =
                "Injects a simulated fault into the digital twin.";

            button.addEventListener("click", () => {

                if (
                    this.engine.dataMode !== "SIMULATION"
                ) {

                    console.warn(
                        "[BMS] Fault injection is disabled in external measurement mode."
                    );

                    return;
                }

                const faultType =
                    button.dataset.faultInject;

                const cellIndex = Number(
                    button.dataset.cellIndex || 8
                );

                const result = this.engine.injectFault(
                    faultType,
                    { cellIndex }
                );

                if (!result.accepted) {

                    console.warn(
                        "[BMS] Fault injection rejected:",
                        result.reason
                    );

                    return;
                }

                this.refreshDashboard();
            });
        });

        // Clear faults.

        const clearFaultButton = document.getElementById(
            "btn-clear-all-faults"
        );

        if (clearFaultButton) {

            clearFaultButton.disabled = false;

            clearFaultButton.title =
                "Clear simulated demonstration faults.";

            clearFaultButton.addEventListener(
                "click",
                () => {

                    if (
                        this.engine.dataMode !== "SIMULATION"
                    ) {
                        return;
                    }

                    this.engine.clearAllFaults();

                    this.refreshDashboard();
                }
            );
        }

        // Recovery sequence.

        const recoveryButton = document.getElementById(
            "btn-request-recovery"
        );

        if (recoveryButton) {

            recoveryButton.disabled = false;

            recoveryButton.title =
                "Run the digital-twin recovery demonstration.";

            recoveryButton.addEventListener(
                "click",
                () => {

                    const result =
                        this.engine.requestRecovery();

                    if (!result.accepted) {

                        console.warn(
                            "[BMS] Recovery rejected:",
                            result.reason
                        );
                    }

                    this.refreshDashboard();
                }
            );
        }

        // No physical emergency-stop interface exists.
        // Do not represent a dashboard button as a real
        // emergency stop.

        const emergencyStop = document.getElementById(
            "btn-d-estop"
        );

        if (emergencyStop) {

            emergencyStop.disabled = true;

            emergencyStop.title =
                "Physical emergency stop is not connected.";
        }

        // Trip calculation requires a validated energy
        // consumption model and usable capacity.

        const tripButton = document.getElementById(
            "btn-trip-calc"
        );

        if (tripButton) {

            tripButton.disabled = true;

            tripButton.title =
                "Trip prediction requires validated consumption and capacity data.";
        }

        const exportButton = document.getElementById(
            "btn-export-csv"
        );

        if (exportButton) {

            exportButton.addEventListener(
                "click",
                () => this.exportTelemetryCSV()
            );
        }
    }

    // ======================================================
    // MAIN UI UPDATE
    // ======================================================

    _updateUI(telemetry) {

        if (!telemetry || !telemetry.pack) {
            return;
        }

        this._updateStatusBar(telemetry);

        this._updateKPICards(telemetry);

        this._updateSubsystems(telemetry);

        this._updateCellRack(telemetry);

        this._updateBDUView(telemetry);

        this._updateCharts(telemetry);

        this._updateTimelineFeed(telemetry);

        this._updateDriverView(telemetry);

        this._updateAnalyticsView(telemetry);

        this._updateSOCStatus(telemetry);

        this._updateSystemStatus(telemetry);
    }

    _updateSubsystems(telemetry) {
        const tmu = telemetry.tmu || {};
        const imd = telemetry.imd || {};
        const sensorGate = telemetry.sensorGate || {};
        const precharge = telemetry.precharge || {};
        const passport = telemetry.passport || {};
        const bdu = telemetry.bdu || {};

        this._setText("sub-tmu-status", tmu.status || "--");
        this._setText("sub-tmu-deltat", this._format(tmu.deltaT_c, 2, " °C"));
        this._setText("sub-tmu-cooling", this._isValid(tmu.coolingDemandPct) ? `${tmu.coolingDemandPct}%` : "--");
        this._setText("sub-tmu-derating", this._format(tmu.deratingFactor, 2, "x"));

        this._setText("sub-imd-status", imd.status || "--");
        this._setText("sub-imd-res", this._format(imd.isolationResistance_kohm, 1, " kΩ"));
        this._setText("sub-imd-opv", this._format(imd.ohmPerVolt, 0, " Ω/V"));
        this._setText("sub-imd-hvil", imd.hvilStatus || "--");

        this._setText("sub-sensor-status", sensorGate.status || "--");
        this._setText("sub-sensor-plausible", sensorGate.plausible === true ? "YES" : sensorGate.plausible === false ? "NO" : "--");
        this._setText(
            "sub-sensor-openwire",
            Array.isArray(sensorGate.openWireCells) && sensorGate.openWireCells.length > 0
                ? `Cells ${sensorGate.openWireCells.join(", ")}`
                : "None"
        );

        this._setText("sub-pre-state", precharge.state || "--");
        this._setText("sub-pre-vbus", this._format(precharge.busVoltage_v, 1, " V"));

        this._setText("sub-pass-id", passport.packId || "--");
        this._setText("sub-pass-cycles", this._format(passport.equivalentFullCycles, 4));
        this._setText(
            "sub-pass-ah",
            `${this._format(passport.totalDischargedAh, 2, " Ah dis")} / ${this._format(passport.totalChargedAh, 2, " Ah chg")}`
        );
        this._setText("sub-pass-faults", passport.totalFaultEvents !== undefined ? String(passport.totalFaultEvents) : "--");

        this._setText("sub-arch-bdu", bdu.state || "--");
        this._setText("sub-arch-can", this.canBus ? this.canBus.busStatus : "UNKNOWN");
    }

    // ======================================================
    // STATUS BAR
    // ======================================================

    _updateStatusBar(telemetry) {

        const source = this._getDataSource(telemetry);

        this._setText(
            "status-data-source",
            source
        );

        const monitoringStatus =
            this.isRunning
                ? "Simulation running"
                : "Simulation paused";

        this._setText(
            "status-monitoring",
            monitoringStatus
        );
    }

    _updateSystemStatus(telemetry) {

        const sos = telemetry.sos || {};

        const diagnostics = telemetry.diagnostics || {};

        const bdu = telemetry.bdu || {};

        const sosState = sos.state || "UNKNOWN";

        const bduState = bdu.state || "UNKNOWN";

        this._setStatus(
            "status-sos",
            `SOS: ${sosState}`,
            sosState.toLowerCase()
        );

        this._setStatus(
            "status-bdu",
            `BDU: ${bduState}`,
            bduState.toLowerCase()
        );

        const canState = this.canBus
            ? this.canBus.busStatus
            : (diagnostics.canStatus || "UNKNOWN");

        this._setStatus(
            "status-can",
            `CAN: ${canState}`,
            canState.toLowerCase()
        );
    }

    // ======================================================
    // SOC STATUS
    // ======================================================

    _updateSOCStatus(telemetry) {
        const source = telemetry.pack?.soc_source ||
            "SIMULATED_COULOMB_COUNTING";
        const label = source === "SIMULATED_COULOMB_COUNTING"
            ? "Coulomb-counted digital-twin estimate"
            : "Battery SOC reference";

        const element = document.getElementById("kpi-soc");
        if (element) {
            element.title =
                `${label}. AI SOC is withheld from the dashboard pending validation.`;
            element.dataset.status = "simulation";
        }

        this._setText("soc-monitoring-source", label);
    }

    // ======================================================
    // KPI CARDS
    // ======================================================

    _updateKPICards(telemetry) {

        const pack = telemetry.pack;

        const source = this._getDataSource(telemetry);

        this._setText(
            "kpi-pack-voltage",
            this._format(pack.voltage_v, 1, " V")
        );

        this._setText(
            "kpi-pack-current",
            this._format(pack.current_a, 1, " A")
        );

        this._setText(
            "kpi-pack-power",
            this._format(
                this._isValid(pack.power_w)
                    ? pack.power_w / 1000
                    : null,
                2,
                " kW"
            )
        );

        const displayedSOC = pack.soc_percent;

        this._setText(
            "kpi-soc",
            this._format(displayedSOC, 1, "%")
        );

        const socElement = document.getElementById(
            "kpi-soc"
        );

        if (socElement) {

            socElement.title =
                "Coulomb-counted digital-twin estimate; not a live hardware measurement.";
        }

        this._setText(
            "kpi-soh",
            this._format(telemetry.ai?.soh?.prediction, 1, "%")
        );
        const sohElement = document.getElementById("kpi-soh");
        if (sohElement) {
            sohElement.title =
                "Trained SOH AI estimate. Research-only; pulse features are imputed.";
        }

        this._setText(
            "kpi-pack-temp",
            this._format(pack.maxTemp_c, 1, " °C")
        );

        this._setText(
            "kpi-cell-delta",
            this._format(
                this._isValid(pack.deltaCellV)
                    ? pack.deltaCellV * 1000
                    : null,
                1,
                " mV"
            )
        );

        this._setText(
            "kpi-rul",
            this._format(
                telemetry.ai?.rul?.prediction,
                0,
                " cycles"
            )
        );
        const rulElement = document.getElementById("kpi-rul");
        if (rulElement) {
            rulElement.title =
                "Trained RUL AI estimate. Research-only; fade rate is imputed.";
        }

        this._setText(
            "kpi-data-source",
            source
        );
    }

    // ======================================================
    // CELL RACK
    // ======================================================

    _updateCellRack(telemetry) {

        const container = document.getElementById(
            "cell-rack-container"
        );

        if (!container) return;

        const cellCount = 16;

        if (container.children.length !== cellCount) {

            container.innerHTML = "";

            for (let i = 1; i <= cellCount; i++) {

                const card = document.createElement("div");

                card.className = "cell-card";

                card.id = `cell-card-${i}`;

                card.innerHTML = `
                    <div class="cell-header">Cell ${i}</div>
                    <div class="cell-voltage-display" id="cell-volt-${i}">--</div>
                    <div class="cell-badge" id="cell-badge-${i}">NO DATA</div>
                    <div class="cell-temp" id="cell-temp-${i}">--</div>
                `;

                container.appendChild(card);
            }
        }

        const cells = Array.isArray(telemetry.cells)
            ? telemetry.cells
            : [];

        const simulated = this._isSimulation(telemetry);

        for (let i = 1; i <= cellCount; i++) {

            const cell = cells.find(
                item => item.index === i
            );

            const voltageElement =
                document.getElementById(`cell-volt-${i}`);

            const temperatureElement =
                document.getElementById(`cell-temp-${i}`);

            const badgeElement =
                document.getElementById(`cell-badge-${i}`);

            const card =
                document.getElementById(`cell-card-${i}`);

            if (!cell) {

                if (voltageElement) {
                    voltageElement.textContent = "--";
                }

                if (temperatureElement) {
                    temperatureElement.textContent = "--";
                }

                if (badgeElement) {
                    badgeElement.textContent = "NO DATA";
                    badgeElement.className = "cell-badge";
                }

                if (card) {
                    card.classList.remove(
                        "card-fault",
                        "card-balancing"
                    );
                }

                continue;
            }

            if (voltageElement) {

                voltageElement.textContent =
                    this._format(
                        cell.voltage_v,
                        3,
                        " V"
                    );
            }

            if (temperatureElement) {

                temperatureElement.textContent =
                    this._format(
                        cell.temperature_c,
                        1,
                        " °C"
                    );
            }

            if (card) {

                card.classList.remove(
                    "card-fault",
                    "card-balancing"
                );
            }

            const hasFault =
                cell.fault === true ||
                cell.sensorFault === true ||
                cell.wireBroken === true;

            if (hasFault) {

                if (card) {
                    card.classList.add("card-fault");
                }

                if (badgeElement) {

                    badgeElement.textContent = "FAULT";

                    badgeElement.className =
                        "cell-badge badge-red";
                }

            } else if (cell.balancing === true) {

                if (card) {
                    card.classList.add("card-balancing");
                }

                if (badgeElement) {

                    badgeElement.textContent = "BAL";

                    badgeElement.className =
                        "cell-badge badge-purple";
                }

            } else if (
                this._isValid(cell.voltage_v) ||
                this._isValid(cell.temperature_c)
            ) {

                if (badgeElement) {

                    badgeElement.textContent =
                        simulated ? "SIMULATED" : "MEASURED";

                    badgeElement.className =
                        simulated
                            ? "cell-badge"
                            : "cell-badge badge-green";
                }

            } else {

                if (badgeElement) {

                    badgeElement.textContent = "NO DATA";

                    badgeElement.className = "cell-badge";
                }
            }
        }

        this._updateDriverCellStrip(cells, cellCount);
    }

    _updateDriverCellStrip(cells, cellCount) {

        const strip = document.getElementById(
            "driver-cell-strip"
        );

        if (!strip) return;

        if (strip.children.length !== cellCount) {

            strip.innerHTML = "";

            for (let i = 0; i < cellCount; i++) {

                const cellElement =
                    document.createElement("div");

                cellElement.className = "cs-cell";

                strip.appendChild(cellElement);
            }
        }

        Array.from(strip.children).forEach(
            (element, index) => {

                const cell = cells.find(
                    item => item.index === index + 1
                );

                element.className = "cs-cell";

                if (!cell) return;

                if (
                    cell.fault === true ||
                    cell.sensorFault === true ||
                    cell.wireBroken === true
                ) {
                    element.classList.add("cs-fault");
                } else if (cell.balancing === true) {
                    element.classList.add("cs-bal");
                } else {
                    element.classList.add("cs-ok");
                }

                const vText = this._format(cell.voltage_v, 3, "V");
                const tText = this._format(cell.temperature_c, 1, "°C");
                const soc = this._isValid(cell.soc)
                    ? cell.soc
                    : cell.soc_percent;
                const socText = this._format(soc, 1, "%");
                element.innerHTML =
                    `<strong>C${cell.index}</strong><br>${vText}<br>${tText}<br>${socText}`;
                element.title =
                    `Cell ${cell.index}: ${vText} | ${tText} | SOC ${socText}${cell.balancing ? " (Balancing)" : ""}`;
            }
        );
    }

    // ======================================================
    // BDU VIEW
    // ======================================================

    _updateBDUView(telemetry) {

        const bdu = telemetry.bdu || {};

        const contactors = bdu.contactors || {};

        this._setText(
            "bdu-state-label",
            bdu.state || "UNAVAILABLE"
        );

        this._setText(
            "bdu-bus-voltage",
            this._format(bdu.busVoltage_v, 1, " V")
        );

        this._setText(
            "bdu-delta-v",
            this._format(bdu.deltaV_to_bus, 2, " V")
        );

        this._setText(
            "bdu-precharge-elapsed",
            this._format(bdu.prechargeElapsed_s, 2, " s")
        );

        this._setText(
            "contactor-main-pos",
            typeof contactors.mainPositive === "boolean"
                ? contactors.mainPositive
                    ? "CLOSED"
                    : "OPEN"
                : "UNKNOWN"
        );

        this._setText(
            "contactor-main-neg",
            typeof contactors.mainNegative === "boolean"
                ? contactors.mainNegative
                    ? "CLOSED"
                    : "OPEN"
                : "UNKNOWN"
        );

        this._setText(
            "contactor-precharge",
            typeof contactors.precharge === "boolean"
                ? contactors.precharge
                    ? "CLOSED"
                    : "OPEN"
                : "UNKNOWN"
        );

        this._setText(
            "bdu-source",
            bdu.source || "EXTERNAL FEEDBACK"
        );
    }

    // ======================================================
    // CHART UPDATES
    // ======================================================

    _updateCharts(telemetry) {

        const pack = telemetry.pack;

        const timestamp = telemetry.time_s;

        if (!this._isValid(timestamp)) return;

        if (
            this.charts.packElectrical &&
            this._isValid(pack.voltage_v)
        ) {

            this.charts.packElectrical.pushData({

                time: timestamp,

                packVoltage: pack.voltage_v
            });

            if (this.currentTab === "tab-overview") {

                this.charts.packElectrical.render();
            }
        }

        if (this.charts.cellVoltages) {

            const hasStatistics =
                this._isValid(pack.maxCellV) ||
                this._isValid(pack.avgCellV) ||
                this._isValid(pack.minCellV);

            if (hasStatistics) {

                this.charts.cellVoltages.pushData({

                    time: timestamp,

                    maxV: pack.maxCellV,

                    avgV: pack.avgCellV,

                    minV: pack.minCellV
                });

                if (this.currentTab === "tab-cells") {

                    this.charts.cellVoltages.render();
                }
            }
        }

        if (this.charts.analyticsSocSoh) {

            if (
                this._isValid(pack.soc_percent) ||
                this._isValid(pack.soh_percent)
            ) {

                this.charts.analyticsSocSoh.pushData({

                    time: timestamp,

                    soc: pack.soc_percent,

                    soh: pack.soh_percent
                });

                if (this.currentTab === "tab-analytics") {

                    this.charts.analyticsSocSoh.render();
                }
            }
        }
    }

    // ======================================================
    // EVENT TIMELINE
    // ======================================================

    _updateTimelineFeed(telemetry) {

        const feed = document.getElementById(
            "timeline-feed-container"
        );

        if (!feed) return;

        const events = Array.isArray(telemetry.recentEvents)
            ? telemetry.recentEvents
            : [];

        if (events.length === 0) {

            feed.replaceChildren();

            const empty = document.createElement("div");

            empty.className = "timeline-item";

            const description = document.createElement("span");

            description.className = "timeline-desc";

            description.textContent =
                "No reported events in the current session.";

            empty.appendChild(description);

            feed.appendChild(empty);

            return;
        }

        const fragment = document.createDocumentFragment();

        events.forEach(event => {

            const severity = String(
                event.severity || "INFO"
            ).toLowerCase();

            const item = document.createElement("div");

            item.className =
                `timeline-item timeline-${severity}`;

            const time = document.createElement("span");

            time.className = "timeline-time";

            const eventTime =
                this._isValid(event.simulationTime_s)
                    ? `${event.simulationTime_s.toFixed(1)} s`
                    : event.timestamp
                        ? new Date(event.timestamp).toLocaleTimeString()
                        : "--";

            time.textContent =
                `${eventTime} - ${event.code || "EVENT"}`;

            const description = document.createElement("span");

            description.className = "timeline-desc";

            description.textContent =
                event.description ||
                "No description provided.";

            item.appendChild(time);

            item.appendChild(description);

            fragment.appendChild(item);
        });

        feed.replaceChildren(fragment);
    }

    // ======================================================
    // DRIVER VIEW
    // ======================================================

    _updateDriverView(telemetry) {

        const pack = telemetry.pack || {};

        const sop = telemetry.sop || {};

        const displayedSOC = pack.soc_percent;

        this._drawSOCGauge(displayedSOC);

        this._setText(
            "d-soc",
            this._format(displayedSOC, 1, "%")
        );
        this._setText(
            "d-soc-status",
            "Coulomb-counted digital-twin estimate · not live hardware"
        );

        const bduState = telemetry.bdu?.state || "UNKNOWN";
        const opMode = telemetry.bdu?.operatingMode || telemetry.mode || this.engine?.operatingMode || "AUTO";
        let vehicleState = "PARKED";
        if (bduState === "TRIPPED" || bduState === "FAULT" || bduState === "CONTACTOR_FAULT") {
            vehicleState = "FAULT (ISOLATED)";
        } else if (opMode === "CHARGE") {
            vehicleState = "CHARGING";
        } else if (opMode === "IDLE" || opMode === "PARK") {
            vehicleState = "PARKED";
        } else if (opMode === "DISCHARGE" || opMode === "ACCELERATION" || opMode === "REGEN" || opMode === "AUTO") {
            vehicleState = "RUNNING (DRIVING)";
        } else {
            vehicleState = "IDLE / READY";
        }
        this._setText("d-vehicle-state", vehicleState);

        const setBtnActive = (id, active) => {
            const b = document.getElementById(id);
            if (!b) return;
            b.classList.toggle("btn-primary", active);
            b.classList.toggle("btn-secondary", !active);
        };
        setBtnActive("btn-veh-running", vehicleState === "RUNNING (DRIVING)");
        setBtnActive("btn-veh-parked", vehicleState === "PARKED");
        setBtnActive("btn-veh-charging", vehicleState === "CHARGING");

        this._updateRangeEstimate(pack);

        this._setText(
            "d-energy",
            this._format(
                this._isValid(pack.energy_wh)
                    ? pack.energy_wh / 1000
                    : null,
                2,
                " kWh"
            )
        );

        this._setText(
            "d-voltage",
            this._format(pack.voltage_v, 1, " V")
        );

        this._setText(
            "d-current",
            this._format(pack.current_a, 1, " A")
        );

        this._setText(
            "d-power",
            this._format(
                this._isValid(pack.power_w)
                    ? Math.abs(pack.power_w / 1000)
                    : null,
                1,
                " kW"
            )
        );

        const dischargePower =
            this._isValid(sop.dischargePowerLimit_kw)
                ? sop.dischargePowerLimit_kw
                : this._isValid(sop.maxDischargePower_w)
                    ? sop.maxDischargePower_w / 1000
                    : null;

        this._setText(
            "d-sop",
            this._format(dischargePower, 1, " kW")
        );
        this._setText(
            "d-sop-charge",
            this._format(sop.chargePowerLimit_kw, 1, " kW")
        );

        const sos = telemetry.sos || {};
        this._setText("d-sos", sos.state || "UNKNOWN");
        this._setText(
            "d-sos-reasons",
            Array.isArray(sos.reasons) && sos.reasons.length
                ? sos.reasons.join(", ")
                : "No active safety faults"
        );

        this._setText(
            "d-temp",
            this._format(pack.maxTemp_c, 1, " °C")
        );

        this._setText(
            "d-soh",
            this._format(telemetry.ai?.soh?.prediction, 1, "%")
        );
        this._setText(
            "d-soh-status",
            telemetry.ai?.soh?.status === "AVAILABLE"
                ? `${telemetry.ai.soh.model_id} | research only | ref: ${this._format(pack.soh_percent, 1, "%")} | pulse features imputed`
                : telemetry.ai?.soh?.error || "Model unavailable"
        );

        this._setText(
            "d-rul",
            this._format(
                telemetry.ai?.rul?.prediction,
                0,
                " cycles"
            )
        );
        this._setText(
            "d-rul-status",
            telemetry.ai?.rul?.status === "AVAILABLE"
                ? `${telemetry.ai.rul.model_id} | research estimate · cycles to 80% SOH`
                : telemetry.ai?.rul?.error || "Model unavailable"
        );

        this._setText(
            "d-temp-status",
            this._isValid(pack.maxTemp_c)
                ? "Modeled cell temperature"
                : "Unavailable"
        );
    }

    _updateRangeEstimate(pack) {
        const socPercent = pack.soc_percent;
        const sohPercent = this._isValid(pack.soh_percent)
            ? pack.soh_percent
            : 100;
        const modules = this.demoConfig.vehicleModules;
        const consumption = this.demoConfig.consumptionWhPerKm;
        const moduleKwh = this.engine.nominalPackEnergyWh / 1000;
        const nominalKwh = moduleKwh * modules;
        const usableKwh = nominalKwh * (sohPercent / 100);
        const reserveSOCPercent = 10;

        if (
            !this._isValid(socPercent) ||
            !this._isValid(usableKwh) ||
            !this._isValid(consumption) ||
            consumption <= 0
        ) {
            this._setText("d-range", "--");
            this._setText("d-energy-remaining", "--");
            this._setText("d-vehicle-pack-size", "--");
            this._setText(
                "trip-verdict",
                "Range unavailable: valid simulated SOC and vehicle configuration are required."
            );
            return;
        }

        const boundedSOC = Math.max(0, Math.min(100, socPercent));
        const availableKwh = usableKwh * (100 - reserveSOCPercent) / 100;
        const remainingKwh =
            usableKwh * Math.max(0, boundedSOC - reserveSOCPercent) / 100;
        const rangeKm = remainingKwh * 1000 / consumption;

        this._setText("d-range", Math.round(rangeKm).toLocaleString());
        this._setText(
            "d-energy-remaining",
            `${remainingKwh.toFixed(1)} / ${availableKwh.toFixed(1)} kWh`
        );
        this._setText(
            "d-vehicle-pack-size",
            `${nominalKwh.toFixed(1)} kWh nominal`
        );
        this._setText(
            "trip-verdict",
            `${modules} × 16S module${modules === 1 ? "" : "s"} · ${consumption} Wh/km · 10% reserve · ${sohPercent.toFixed(1)}% simulated SOH`
        );
        this._setText(
            "d-range-basis",
            "Energy above a 10% reserve divided by consumption. No route, weather, speed, or vehicle-load correction."
        );

        const progress = document.getElementById("soc-progress-fill");
        if (progress) progress.style.width = `${boundedSOC}%`;
        const track = progress?.parentElement;
        if (track) track.setAttribute("aria-valuenow", boundedSOC.toFixed(1));
    }

    // ======================================================
    // SOC GAUGE
    // ======================================================

    _drawSOCGauge(socPercent) {

        const canvas = document.getElementById(
            "canvas-soc-gauge"
        );

        if (!canvas) return;

        const ctx = canvas.getContext("2d");

        if (!ctx) return;

        const width = canvas.width;

        const height = canvas.height;

        const centerX = width / 2;

        const centerY = height / 2;

        const radius = width * 0.35;

        const startAngle = Math.PI * 0.75;

        const endAngle = Math.PI * 2.25;

        ctx.clearRect(0, 0, width, height);

        ctx.beginPath();

        ctx.arc(
            centerX,
            centerY,
            radius,
            startAngle,
            endAngle
        );

        ctx.strokeStyle = "#dddddd";

        ctx.lineWidth = 8;

        ctx.stroke();

        if (!this._isValid(socPercent)) return;

        const soc =
            Math.max(0, Math.min(100, socPercent)) / 100;

        const fillEnd =
            startAngle + soc * (endAngle - startAngle);

        const color =
            soc > 0.5
                ? "#00aa00"
                : soc > 0.2
                    ? "#ff9900"
                    : "#cc0000";

        ctx.beginPath();

        ctx.arc(
            centerX,
            centerY,
            radius,
            startAngle,
            fillEnd
        );

        ctx.strokeStyle = color;

        ctx.lineWidth = 8;

        ctx.stroke();
    }

    // ======================================================
    // ANALYTICS VIEW
    // ======================================================

    _updateAnalyticsView(telemetry) {

        const pack = telemetry.pack || {};

        this._setText(
            "analytics-session-time",
            this._format(telemetry.time_s, 1, " s")
        );

        if (this._isValid(pack.current_a)) {

            const current = Math.abs(pack.current_a);

            this.peakCurrent =
                this._isValid(this.peakCurrent)
                    ? Math.max(this.peakCurrent, current)
                    : current;
        }

        this._setText(
            "an-peak-i",
            this._format(this.peakCurrent, 1, " A")
        );

        if (this._isValid(pack.power_w)) {

            const power = Math.abs(pack.power_w);

            this.peakPower =
                this._isValid(this.peakPower)
                    ? Math.max(this.peakPower, power)
                    : power;
        }

        this._setText(
            "an-peak-p",
            this._format(
                this._isValid(this.peakPower)
                    ? this.peakPower / 1000
                    : null,
                2,
                " kW"
            )
        );

        const diagnostics = telemetry.diagnostics || {};

        this.faultCount =
            Number.isFinite(diagnostics.faultCount)
                ? diagnostics.faultCount
                : Array.isArray(diagnostics.activeFaults)
                    ? diagnostics.activeFaults.length
                    : 0;

        this._setText(
            "an-fault-count",
            this.faultCount
        );

        this._setText(
            "analytics-data-mode",
            this._getDataSource(telemetry)
        );

        this._setText(
            "analytics-equivalent-cycles",
            this._format(
                pack.equivalentFullCycles,
                3
            )
        );
    }

    // ======================================================
    // TRIP CALCULATOR
    // ======================================================

    _calcTrip() {
        if (this.lastTelemetry?.pack) {
            this._updateRangeEstimate(this.lastTelemetry.pack);
        }
    }

    // ======================================================
    // CSV EXPORT
    // ======================================================

    exportTelemetryCSV() {

        const telemetry = this._getTelemetry();

        if (!telemetry || !telemetry.pack) {

            console.warn(
                "[BMS] No telemetry available for export."
            );

            return;
        }

        const pack = telemetry.pack;

        const source = this._getDataSource(telemetry);

        const headers = [

            "Timestamp",

            "Time_s",

            "Data_Source",

            "Pack_Voltage_V",

            "Pack_Current_A",

            "Pack_Power_W",

            "SOC_percent",

            "SOC_Source",

            "SOH_percent",

            "RUL_cycles",

            "Temperature_C",

            "Cell_Delta_V"
        ];

        const values = [

            telemetry.timestamp || "",

            telemetry.time_s,

            source,

            pack.voltage_v,

            pack.current_a,

            pack.power_w,

            pack.soc_percent,

            pack.soc_source,

            pack.soh_percent,

            pack.rul_cycles,

            pack.maxTemp_c,

            pack.deltaCellV
        ];

        const escapeCSV = value => {

            if (
                value === null ||
                value === undefined
            ) {
                return "";
            }

            const text = String(value);

            return `"${text.replace(/"/g, '""')}"`;
        };

        let csv =
            headers.map(escapeCSV).join(",") + "\n";

        csv +=
            values.map(escapeCSV).join(",") + "\n";

        csv +=
            "\nCell_Index,Cell_Voltage_V,Cell_Temperature_C,SOC_percent,SOH_percent,Cell_Fault,Balancing\n";

        const cells = Array.isArray(telemetry.cells)
            ? telemetry.cells
            : [];

        cells.forEach(cell => {

            const row = [

                cell.index,

                cell.voltage_v,

                cell.temperature_c,

                cell.soc,

                cell.soh,

                cell.fault || cell.sensorFault || cell.wireBroken,

                cell.balancing
            ];

            csv +=
                row.map(escapeCSV).join(",") + "\n";
        });

        const blob = new Blob(
            [csv],
            {
                type: "text/csv;charset=utf-8;"
            }
        );

        const url = URL.createObjectURL(blob);

        const anchor = document.createElement("a");

        anchor.href = url;

        anchor.download =
            `bms_${source.toLowerCase()}_${Date.now()}.csv`;

        document.body.appendChild(anchor);

        anchor.click();

        document.body.removeChild(anchor);

        URL.revokeObjectURL(url);
    }

    // ======================================================
    // INITIAL RENDER
    // ======================================================

    _renderInitialViews() {

        this.refreshDashboard();
    }
}


// ==========================================================
// APPLICATION INITIALIZATION
// ==========================================================

document.addEventListener(
    "DOMContentLoaded",
    () => {

        window.BMSApp = new BMSUIController();
    }
);
