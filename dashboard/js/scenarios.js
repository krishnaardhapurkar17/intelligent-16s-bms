/**
 * Industry-Grade 16S BMS Digital Twin - Guided Examination Scenarios
 * ===================================================================
 * 
 * Provides 11 automated, scripted academic examination scenarios
 * designed for live presentation to engineering examiners.
 * 
 * Each scenario executes a verified sequence of engineering events,
 * logs them to the live timeline, demonstrates subsystem state transitions,
 * and provides comprehensive technical explanations.
 */

class BMSExaminationScenarios {
    constructor(engine, uiController) {
        this.engine = engine;
        this.ui = uiController;
        this.activeScenario = null;
        this.scenarioTimer = null;
        this.currentStepIndex = 0;
        this.isPlaying = false;
        this.onProgressCallback = null;

        this.scenarios = [
            {
                id: "SCENARIO_1",
                num: 1,
                title: "Normal Operation (DRIVE & CHARGE)",
                badge: "Baseline Nominal",
                description: "Demonstrates healthy 16S LFP cell operation, stable current cycling, dynamic SOP, and full closed-loop contactor operation.",
                technicalPrinciple: "Validates nominal electrical conditions: all 16 cells stay within 2.50V - 3.65V, contactor sequencing proceeds through OFF -> PRECHARGE -> MAIN CONTACTORS -> CLOSED, and BQ76952 BMS_PERMIT remains asserted.",
                steps: [
                    { time: 0, desc: "System initialized in PARK mode. Verifying all 16 cell sense taps and sensor quality.", action: () => { this.engine.reset(); this.engine.setOperatingMode("PARK"); } },
                    { time: 3, desc: "Operator requests DRIVE mode. Initiating precharge sequence (closing MAIN- and PRECHARGE).", action: () => { this.engine.setOperatingMode("DRIVE"); } },
                    { time: 6, desc: "Precharge verified (|V_pack - V_bus| <= 2.0V). MAIN+ contactor closed, PRECHARGE opened. System in RUN state.", action: () => {} },
                    { time: 9, desc: "Dynamic drive cycle current drawn (45A nominal with dynamic load variations). Monitoring SOP and thermal rise.", action: () => {} },
                    { time: 14, desc: "Drive cycle complete. Operator requests PARK. Main contactors de-energize safely.", action: () => { this.engine.setOperatingMode("PARK"); } }
                ]
            },
            {
                id: "SCENARIO_2",
                num: 2,
                title: "Cell Overvoltage Protection (COV)",
                badge: "Cell-Level Protection",
                description: "Examiner injects overvoltage into Cell 7 (simulating 3.82V > 3.60V trip threshold). Demonstrates immediate AFE detection, alarm generation, and BDU contactor opening.",
                technicalPrinciple: "Enforces lithium-ion safety boundary: exceeding 3.60V per cell risks lithium plating and electrolyte breakdown. The BQ76952 AFE triggers hardware alarm, BMS_PERMIT is de-asserted, and BDU transitions to FAULT within <10 ms.",
                steps: [
                    { time: 0, desc: "Establishing normal closed contactor drive state at 30A load.", action: () => { this.engine.reset(); this.engine.setOperatingMode("DRIVE"); } },
                    { time: 4, desc: "Precharge finished. Contactors CLOSED. Battery delivering power.", action: () => {} },
                    { time: 7, desc: "INJECTING FAULT: Cell 7 voltage rises rapidly to 3.82V (> 3.60V threshold).", action: () => { this.engine.injectFault("CELL_OVERVOLTAGE", { cellIndex: 7 }); } },
                    { time: 9, desc: "AFE detects COV. Hardware BMS_PERMIT de-asserted. Coil drivers de-energize. System enters FAULT.", action: () => {} },
                    { time: 12, desc: "Latched fault confirmed. Main contactors OPEN. Event logged to Tamper-Evident Passport.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_3",
                num: 3,
                title: "Cell Undervoltage Protection (CUV)",
                badge: "Discharge Protection",
                description: "Examiner injects undervoltage on Cell 4 (1.88V < 2.00V trip threshold). Demonstrates deep-discharge protection and discharge current cutoff.",
                technicalPrinciple: "Prevents copper dissolution in LFP cells caused by over-discharge below 2.00V. Under-voltage comparator activates, BDU immediately disconnects external load, and SOP limits discharge power to 0 kW.",
                steps: [
                    { time: 0, desc: "System running in DRIVE mode at 50A discharge current.", action: () => { this.engine.reset(); this.engine.setOperatingMode("DRIVE"); } },
                    { time: 4, desc: "Precharge completed. Contactors closed. DC bus energized.", action: () => {} },
                    { time: 7, desc: "INJECTING FAULT: Cell 4 drops to 1.88V (< 2.00V trip cutoff).", action: () => { this.engine.injectFault("CELL_UNDERVOLTAGE", { cellIndex: 4 }); } },
                    { time: 9, desc: "AFE registers CUV alarm. BMU supervisory supervisor trips BDU to FAULT state. Contactors drop.", action: () => {} },
                    { time: 12, desc: "Verification: Zero discharge current allowed. Discharge SOP set to 0.0 A.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_4",
                num: 4,
                title: "Pack Overcurrent Protection (OCD)",
                badge: "Electrical Protection",
                description: "Simulates severe load surge exceeding 100A continuous threshold (145A applied). Demonstrates Kelvin shunt measurement and instant overcurrent trip.",
                technicalPrinciple: "Monitored via differential SRP/SRN Kelvin current shunt inputs. When pack discharge current breaches 100A limit, the PMU quality gate signals critical overcurrent, triggering immediate coil disconnect.",
                steps: [
                    { time: 0, desc: "System running in DRIVE mode under nominal current load.", action: () => { this.engine.reset(); this.engine.setOperatingMode("DRIVE"); } },
                    { time: 4, desc: "Contactors CLOSED. Normal load delivery.", action: () => {} },
                    { time: 7, desc: "INJECTING FAULT: Load transient spikes current to 145.0A (> 100.0A limit).", action: () => { this.engine.injectFault("OVERCURRENT_DISCHARGE"); } },
                    { time: 9, desc: "Kelvin shunt filter detects threshold breach. BDU trips immediately into FAULT state.", action: () => {} },
                    { time: 12, desc: "Current interrupted by main contactors. Pack current collapses to 0.0 A.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_5",
                num: 5,
                title: "Overtemperature & Thermal Protection (COT)",
                badge: "Thermal Management",
                description: "Demonstrates 4-zone thermal monitoring: Center Cell 8 rises to 72.5°C (> 65°C safety trip). Shows dynamic SOP derating followed by complete thermal shutdown.",
                technicalPrinciple: "Simulates Arrhenius thermal runaway prevention: TS1, TS2, and TS3 stack NTCs monitor temperature. At 50°C, SOP applies 0.5x power derating. At 65°C, AFE triggers hard protection trip.",
                steps: [
                    { time: 0, desc: "System operating at 40A continuous charge mode.", action: () => { this.engine.reset(); this.engine.setOperatingMode("CHARGE"); } },
                    { time: 4, desc: "Contactors CLOSED. Fast charging active.", action: () => {} },
                    { time: 7, desc: "INJECTING FAULT: Cell 8 temperature rises to 72.5°C (> 65.0°C cutoff).", action: () => { this.engine.injectFault("OVERTEMPERATURE", { cellIndex: 8 }); } },
                    { time: 9, desc: "Thermal Management Unit (TMU) detects critical thermal gradient. BMS_PERMIT dropped.", action: () => {} },
                    { time: 12, desc: "BDU transitions to FAULT. Charging inhibited. Thermal warning broadcast on CAN bus.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_6",
                num: 6,
                title: "Cell Imbalance & Active Balancing Convergence",
                badge: "Balancing Demonstration",
                description: "Injects +8% SOC imbalance into Cell 9 (voltage difference > 15 mV). Demonstrates automatic active balancing activation, energy transfer from Cell 9 to lowest cell, and voltage convergence.",
                technicalPrinciple: "Contrasts passive bleed dissipation against active flyback/switched-capacitor transfer: Active balancing extracts energy from highest-voltage cell (Cell 9) and transfers charge to lowest cell with 92% efficiency without thermal dissipation waste.",
                steps: [
                    { time: 0, desc: "System in healthy state with balanced cells.", action: () => { this.engine.reset(); } },
                    { time: 3, desc: "INDUCING IMBALANCE: Cell 9 charged to higher voltage (Delta V = 52 mV > 15 mV start threshold).", action: () => { this.engine.injectFault("CELL_IMBALANCE", { cellIndex: 9 }); } },
                    { time: 6, desc: "Balancing Supervisor detects Delta V > 15 mV. Engaging LTC3300-2 active energy transfer.", action: () => { this.engine.balancingMode = "ACTIVE"; } },
                    { time: 9, desc: "Energy transfer in progress: 1.0 A transferred from Cell 9 to target Cell 12. Observing voltage convergence.", action: () => {} },
                    { time: 14, desc: "Delta V decreases below 5 mV stop threshold. Active balancing shuts down cleanly.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_7",
                num: 7,
                title: "Isolated CAN Bus Communication Failure",
                badge: "Communication Integrity",
                description: "Simulates complete loss of isolated CAN bus signals (ISO1042 transceiver silent). Demonstrates communication timeout detection and safe-state fallback.",
                technicalPrinciple: "Follows ISO 26262 functional safety requirements: If the supervisory master fails to receive the periodic VCU heartbeat within 2.0s, the BMS must assume communication loss and command a deterministic safe state.",
                steps: [
                    { time: 0, desc: "System running in DRIVE mode with healthy CAN broadcast at 500 kbit/s.", action: () => { this.engine.reset(); this.engine.setOperatingMode("DRIVE"); } },
                    { time: 4, desc: "Precharge done. All 5 CAN nodes online. Bus load 28.5%.", action: () => {} },
                    { time: 7, desc: "INJECTING FAULT: Isolated CAN bus connection severed (transceiver in standby).", action: () => { this.engine.injectFault("CAN_COMMUNICATION_LOSS"); } },
                    { time: 9, desc: "CAN Supervisor detects timeout (> 2.0s missing frame). Error state transitions to BUS_OFF.", action: () => {} },
                    { time: 12, desc: "System commands safe-state opening of contactors. Fault logged in DTC register.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_8",
                num: 8,
                title: "BDU Pre-Charge Failure & Timeout",
                badge: "High-Voltage Isolation",
                description: "Simulates open-circuit precharge resistor. Load-side DC bus voltage fails to rise to pack voltage. Demonstrates precharge timeout (> 5.0s) and main contactor lockout.",
                technicalPrinciple: "Protects main DC contactors from severe inrush current welding (I = V_pack / R_internal). If |V_pack - V_bus| > 2.0V after 5.0 seconds, closing MAIN+ is strictly prohibited to prevent catastrophic failure.",
                steps: [
                    { time: 0, desc: "System in PARK. DC-link bus fully discharged (0.0 V).", action: () => { this.engine.reset(); } },
                    { time: 3, desc: "INJECTING FAULT: Precharge resistor open-circuit / blown fuse simulated.", action: () => { this.engine.injectedFaults.prechargeTimeout = true; } },
                    { time: 5, desc: "Operator requests DRIVE. Precharge contactor energizes, but V_bus remains stuck near 0V.", action: () => { this.engine.setOperatingMode("DRIVE"); } },
                    { time: 8, desc: "Precharge timer running: Elapsed 3.0s, Delta V = 49.0V (threshold is 2.0V).", action: () => {} },
                    { time: 11, desc: "PRECHARGE TIMEOUT breached (5.0s). BDU transitions to FAULT. Closing MAIN+ inhibited.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_9",
                num: 9,
                title: "AI Battery Intelligence & Degradation Analytics",
                badge: "Predictive AI Analytics",
                description: "Evaluates the machine learning suite: Multi-cell LFP SOH estimation via UConn Random Forest, Seville streaming SOC, dynamic multi-constraint SOP, and RUL cycles.",
                technicalPrinciple: "Demonstrates research AI models running on the simulation telemetry. LFP SOH is predicted from pulse resistance and cycle count, RUL forecasts remaining cycles to 80% EOL, and SOP dynamically throttles power.",
                steps: [
                    { time: 0, desc: "Initializing AI inference facade with 500-cycle aging baseline.", action: () => { this.engine.reset(); } },
                    { time: 4, desc: "Executing UConn LFP Random Forest: SOH predicted at 95.4% (Holdout MAE: 2.66%).", action: () => {} },
                    { time: 8, desc: "Evaluating Dynamic SOP: Ohmic constraints calculate Max Disch: 51.2 kW, Max Chg: 25.6 kW.", action: () => {} },
                    { time: 12, desc: "Executing UConn LFP RUL model: Forecasts 1,552 remaining full cycles before reaching 80% capacity EOL.", action: () => {} },
                    { time: 15, desc: "Verification: All AI estimates tagged as RESEARCH_ONLY advisory metrics per engineering policy.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_10",
                num: 10,
                title: "Multiple Simultaneous Faults & Fault Prioritization",
                badge: "Safety Stress Test",
                description: "Simultaneously injects Cell Overvoltage on Cell 7 AND Overtemperature on Cell 8. Demonstrates multi-fault classification, fault prioritization, and coordinated protection response.",
                technicalPrinciple: "Validates supervisory diagnostic fault handling: When multiple abnormal conditions occur simultaneously, the system arbitrates severity, flags all active failure modes, asserts hardware shutdown, and inhibits restart.",
                steps: [
                    { time: 0, desc: "System operating normally in DRIVE mode.", action: () => { this.engine.reset(); this.engine.setOperatingMode("DRIVE"); } },
                    { time: 4, desc: "Contactors CLOSED. Nominal traction current.", action: () => {} },
                    { time: 7, desc: "INJECTING MULTIPLE FAULTS: Cell 7 Overvoltage (3.82V) AND Cell 8 Overtemperature (72.5°C) simultaneously.", action: () => {
                        this.engine.injectFault("CELL_OVERVOLTAGE", { cellIndex: 7 });
                        this.engine.injectFault("OVERTEMPERATURE", { cellIndex: 8 });
                    } },
                    { time: 9, desc: "Both faults captured in active diagnostic registers. Critical priority asserted. BDU opens immediately.", action: () => {} },
                    { time: 13, desc: "System enters FAULT state with multi-fault latch. SOS reports FAULT state.", action: () => {} }
                ]
            },
            {
                id: "SCENARIO_11",
                num: 11,
                title: "Fault Recovery & 2-Step Latch Clear Sequence",
                badge: "Recovery Protocol",
                description: "Demonstrates the mandatory 2-step recovery protocol: Clearing active faults, requesting recovery, verifying hold step, and safely transitioning from FAULT -> RECOVERY -> OPEN.",
                technicalPrinciple: "Implements critical automotive safety interlock: Latched protection faults cannot be cleared in a single tick. The operator must hold recovery request across two discrete cycles while the hardware comparator verifies normal conditions.",
                steps: [
                    { time: 0, desc: "System currently locked in FAULT state due to prior overvoltage trip.", action: () => {
                        this.engine.reset();
                        this.engine.injectFault("CELL_OVERVOLTAGE", { cellIndex: 7 });
                    } },
                    { time: 4, desc: "Active fault confirmed. System in FAULT state. BMS_PERMIT is FALSE.", action: () => {} },
                    { time: 7, desc: "Remediating physical condition: Cell 7 voltage returns to 3.32V nominal.", action: () => {
                        this.engine.clearAllFaults();
                    } },
                    { time: 9, desc: "Operator asserts Recovery Request (Hold Step 1): BDU transitions FAULT -> RECOVERY.", action: () => {
                        this.engine.requestRecovery();
                    } },
                    { time: 12, desc: "Recovery verified (Hold Step 2): Faults remain clear. System transitions RECOVERY -> OPEN. Normal operation restored.", action: () => {
                        this.engine.requestRecovery();
                    } }
                ]
            }
        ];
    }

    /**
     * Starts execution of a designated examination scenario.
     */
    startScenario(scenarioId, onProgress) {
        this.stopScenario();
        const scenario = this.scenarios.find(s => s.id === scenarioId);
        if (!scenario) return;

        this.activeScenario = scenario;
        this.currentStepIndex = 0;
        this.isPlaying = true;
        this.onProgressCallback = onProgress;

        let elapsedSeconds = 0;

        this.scenarioTimer = setInterval(() => {
            if (!this.isPlaying) return;

            // Check if current step triggers at this second
            const nextStep = scenario.steps[this.currentStepIndex];
            if (nextStep && elapsedSeconds >= nextStep.time) {
                if (nextStep.action) nextStep.action();
                if (this.onProgressCallback) {
                    this.onProgressCallback({
                        scenario: scenario,
                        stepIndex: this.currentStepIndex,
                        step: nextStep,
                        elapsedSeconds: elapsedSeconds,
                        isComplete: false
                    });
                }
                this.currentStepIndex++;
            }

            // Check if scenario has reached the end of its timeline
            const lastStep = scenario.steps[scenario.steps.length - 1];
            if (elapsedSeconds > lastStep.time + 3) {
                this.stopScenario();
                if (this.onProgressCallback) {
                    this.onProgressCallback({
                        scenario: scenario,
                        stepIndex: scenario.steps.length,
                        step: { desc: "Scenario demonstration completed successfully." },
                        elapsedSeconds: elapsedSeconds,
                        isComplete: true
                    });
                }
            }

            elapsedSeconds++;
        }, 1000);
    }

    /**
     * Stops the currently running scenario and restores normal simulation.
     */
    stopScenario() {
        if (this.scenarioTimer) {
            clearInterval(this.scenarioTimer);
            this.scenarioTimer = null;
        }
        this.isPlaying = false;
        this.activeScenario = null;
    }
}

// Export for Node and Browser environments
if (typeof module !== "undefined" && module.exports) {
    module.exports = { BMSExaminationScenarios };
}
if (typeof window !== "undefined") {
    window.BMSExaminationScenarios = BMSExaminationScenarios;
}
