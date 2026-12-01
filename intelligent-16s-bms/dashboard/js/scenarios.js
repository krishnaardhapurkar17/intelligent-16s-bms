
/**
 * Industry-Grade 16S BMS - Guided Examination Scenarios
 * =====================================================
 *
 * Measurement-driven examination guide.
 *
 * IMPORTANT:
 * - Does not generate battery measurements.
 * - Does not inject faults.
 * - Does not change BMS operating modes.
 * - Does not simulate contactor or balancing behavior.
 * - Does not claim protection success without measured evidence.
 *
 * These scenarios guide an examiner through the evidence required
 * to verify each BMS function using actual incoming measurements.
 */

class BMSExaminationScenarios {
    constructor(engine, uiController) {
        this.engine = engine;
        this.ui = uiController;

        this.activeScenario = null;
        this.currentStepIndex = 0;
        this.isPlaying = false;
        this.scenarioTimer = null;
        this.onProgressCallback = null;

        this.scenarios = [
            {
                id: "SCENARIO_1",
                num: 1,
                title: "Normal Operation (DRIVE & CHARGE)",
                badge: "Baseline Verification",
                description:
                    "Inspect measured pack and cell behavior during normal operation.",
                technicalPrinciple:
                    "Verify that measured cell voltages, pack voltage, current, temperature, and reported operating states remain within the configured operating limits.",
                evidence: [
                    "Actual cell voltage measurements",
                    "Actual pack voltage and current",
                    "Measured temperatures",
                    "Externally reported BDU and contactor states",
                    "Actual SOP output, if available"
                ],
                steps: [
                    { time: 0, desc: "Inspect measurement source, timestamp, and data freshness." },
                    { time: 3, desc: "Verify that all expected cell voltage measurements are available." },
                    { time: 6, desc: "Inspect measured pack voltage, current, and temperature." },
                    { time: 9, desc: "Review externally reported operating mode and contactor feedback." },
                    { time: 14, desc: "Record whether the measured values satisfy the configured operating limits." }
                ]
            },
            {
                id: "SCENARIO_2",
                num: 2,
                title: "Cell Overvoltage Protection (COV)",
                badge: "Cell-Level Protection",
                description:
                    "Guided verification of cell overvoltage detection and protection response.",
                technicalPrinciple:
                    "Compare actual cell voltage measurements against the configured overvoltage threshold. Verify the reported alarm, protection status, and contactor feedback independently.",
                evidence: [
                    "Measured individual cell voltages",
                    "Configured COV threshold and delay",
                    "AFE or BMS overvoltage alarm",
                    "BDU protection state",
                    "Contactor feedback after protection"
                ],
                steps: [
                    { time: 0, desc: "Inspect individual cell voltage measurements and data freshness." },
                    { time: 4, desc: "Identify whether any measured cell exceeds the configured COV threshold." },
                    { time: 7, desc: "Inspect the externally reported AFE or BMS overvoltage alarm." },
                    { time: 9, desc: "Review BDU protection state and contactor feedback." },
                    { time: 12, desc: "Record whether the measured evidence supports a COV protection response." }
                ]
            },
            {
                id: "SCENARIO_3",
                num: 3,
                title: "Cell Undervoltage Protection (CUV)",
                badge: "Discharge Protection",
                description:
                    "Guided verification of cell undervoltage detection and discharge protection.",
                technicalPrinciple:
                    "Compare measured cell voltage against the configured undervoltage threshold. Verify the protection alarm, discharge permission, and externally reported BDU response.",
                evidence: [
                    "Measured individual cell voltages",
                    "Configured CUV threshold and delay",
                    "AFE or BMS undervoltage alarm",
                    "Discharge permission or discharge limit",
                    "BDU and contactor feedback"
                ],
                steps: [
                    { time: 0, desc: "Inspect the available cell voltage measurements." },
                    { time: 4, desc: "Compare the lowest measured cell voltage with the configured CUV threshold." },
                    { time: 7, desc: "Inspect the reported undervoltage alarm and diagnostic state." },
                    { time: 9, desc: "Review discharge permission and BDU feedback." },
                    { time: 12, desc: "Record whether the evidence supports a CUV protection response." }
                ]
            },
            {
                id: "SCENARIO_4",
                num: 4,
                title: "Pack Overcurrent Protection (OCD)",
                badge: "Electrical Protection",
                description:
                    "Guided verification of discharge overcurrent monitoring and protection.",
                technicalPrinciple:
                    "Use actual current measurements and the configured overcurrent protection parameters. Do not infer a protection trip from a displayed or assumed current value.",
                evidence: [
                    "Measured pack current",
                    "Current sensor validity and timestamp",
                    "Configured overcurrent threshold and delay",
                    "Reported overcurrent diagnostic",
                    "BDU and contactor feedback"
                ],
                steps: [
                    { time: 0, desc: "Inspect the current sensor measurement and its validity." },
                    { time: 4, desc: "Review the configured discharge overcurrent threshold." },
                    { time: 7, desc: "Check whether measured current crossed the configured threshold." },
                    { time: 9, desc: "Inspect reported protection and diagnostic states." },
                    { time: 12, desc: "Record whether the evidence supports an overcurrent response." }
                ]
            },
            {
                id: "SCENARIO_5",
                num: 5,
                title: "Overtemperature & Thermal Protection (COT)",
                badge: "Thermal Management",
                description:
                    "Guided verification of thermal monitoring, derating, and overtemperature protection.",
                technicalPrinciple:
                    "Use actual temperature sensor readings and configured thermal limits. Verify any reported derating and protection response without generating artificial temperature changes.",
                evidence: [
                    "Measured temperature sensor readings",
                    "Temperature sensor validity",
                    "Configured warning and trip thresholds",
                    "Reported thermal derating or power limits",
                    "Thermal diagnostic and BDU feedback"
                ],
                steps: [
                    { time: 0, desc: "Inspect all available temperature measurements." },
                    { time: 4, desc: "Review configured thermal warning and trip thresholds." },
                    { time: 7, desc: "Identify any measured temperature exceeding its configured limit." },
                    { time: 9, desc: "Inspect reported thermal derating and protection status." },
                    { time: 12, desc: "Record whether the evidence supports the thermal protection response." }
                ]
            },
            {
                id: "SCENARIO_6",
                num: 6,
                title: "Cell Imbalance & Active Balancing",
                badge: "Balancing Verification",
                description:
                    "Guided inspection of cell imbalance measurements and balancing status.",
                technicalPrinciple:
                    "Determine cell voltage spread from actual cell measurements. Verify balancing commands and balancing feedback independently. A voltage difference alone does not prove that energy transfer occurred.",
                evidence: [
                    "Individual measured cell voltages",
                    "Maximum and minimum cell voltage",
                    "Calculated cell voltage spread",
                    "Externally reported balancing commands",
                    "Balancing hardware feedback and current, if available"
                ],
                steps: [
                    { time: 0, desc: "Inspect the available individual cell voltage measurements." },
                    { time: 3, desc: "Identify the highest and lowest measured cell voltages." },
                    { time: 6, desc: "Review the measured cell voltage spread against the configured balancing threshold." },
                    { time: 9, desc: "Inspect actual balancing commands and hardware feedback, if connected." },
                    { time: 14, desc: "Record whether balancing activity and voltage convergence are supported by measurements." }
                ]
            },
            {
                id: "SCENARIO_7",
                num: 7,
                title: "CAN Bus Communication Integrity",
                badge: "Communication Verification",
                description:
                    "Guided verification of actual CAN communication, received frames, and node availability.",
                technicalPrinciple:
                    "Communication health must be derived from received frames, timestamps, error counters, and externally reported controller state. Configured baud rate does not establish that a bus is operational.",
                evidence: [
                    "Actual received CAN frames",
                    "Frame identifiers and timestamps",
                    "CAN error counters or controller state",
                    "Node heartbeat or timeout information",
                    "Communication fault diagnostics"
                ],
                steps: [
                    { time: 0, desc: "Inspect CAN monitor status and data source." },
                    { time: 4, desc: "Review received frame identifiers and timestamps." },
                    { time: 7, desc: "Inspect node heartbeat and communication freshness." },
                    { time: 9, desc: "Review actual CAN controller error or bus-off status, if available." },
                    { time: 12, desc: "Record whether communication integrity can be verified from received data." }
                ]
            },
            {
                id: "SCENARIO_8",
                num: 8,
                title: "BDU Pre-Charge Monitoring",
                badge: "High-Voltage Isolation",
                description:
                    "Guided verification of precharge measurements and contactor sequencing.",
                technicalPrinciple:
                    "Precharge verification requires measured pack voltage, measured DC bus voltage, timing information, and actual contactor feedback. A successful sequence cannot be inferred from elapsed time alone.",
                evidence: [
                    "Measured pack voltage",
                    "Measured DC bus voltage",
                    "Pack-to-bus voltage difference",
                    "Precharge timing information",
                    "Precharge and main contactor feedback",
                    "Reported BDU state and diagnostic"
                ],
                steps: [
                    { time: 0, desc: "Inspect pack voltage and DC bus voltage measurement availability." },
                    { time: 3, desc: "Review the measured difference between pack and bus voltage." },
                    { time: 5, desc: "Inspect actual precharge contactor feedback and timing information." },
                    { time: 8, desc: "Review main contactor feedback and BDU state." },
                    { time: 11, desc: "Record whether the measured evidence supports successful precharge verification." }
                ]
            },
            {
                id: "SCENARIO_9",
                num: 9,
                title: "AI Battery Intelligence & Degradation Analytics",
                badge: "Predictive AI Analytics",
                description:
                    "Guided inspection of trained SOC, SOH, and RUL model availability and actual inference results.",
                technicalPrinciple:
                    "AI predictions must originate from the trained models using valid input features. SOC, SOH, and RUL outputs are research estimates and must not be treated as safety-authorized protection decisions.",
                evidence: [
                    "SOC model availability and model identifier",
                    "Seven required LFP SOC input features",
                    "Actual SOC inference response",
                    "SOH model availability and inference response",
                    "RUL model availability and inference response",
                    "Model quality and safety authorization metadata"
                ],
                steps: [
                    { time: 0, desc: "Inspect AI model availability and model identifiers." },
                    { time: 4, desc: "Verify that all seven required SOC input features are available from the data pipeline." },
                    { time: 8, desc: "Inspect the actual SOC inference result and research-only metadata." },
                    { time: 12, desc: "Review available SOH and RUL inference results." },
                    { time: 15, desc: "Record model availability, input validity, inference status, and quality classification." }
                ]
            },
            {
                id: "SCENARIO_10",
                num: 10,
                title: "Multiple Faults & Fault Prioritization",
                badge: "Safety Diagnostics",
                description:
                    "Guided verification of simultaneous abnormal measurements and diagnostic prioritization.",
                technicalPrinciple:
                    "Multiple faults must be established from independent measurement and diagnostic evidence. Verify fault classification, severity, event timestamps, and supervisory response.",
                evidence: [
                    "Actual abnormal cell or pack measurements",
                    "Individual diagnostic trouble codes",
                    "Fault severity and priority",
                    "Fault timestamps and event ordering",
                    "BMU supervisory state",
                    "BDU and contactor feedback"
                ],
                steps: [
                    { time: 0, desc: "Inspect current measurement quality and diagnostic availability." },
                    { time: 4, desc: "Review all active diagnostic trouble codes." },
                    { time: 7, desc: "Identify whether multiple independent fault conditions are reported." },
                    { time: 9, desc: "Inspect fault severity, prioritization, and supervisory response." },
                    { time: 13, desc: "Record whether multi-fault handling is supported by the available evidence." }
                ]
            },
            {
                id: "SCENARIO_11",
                num: 11,
                title: "Fault Recovery & Latch Clear Verification",
                badge: "Recovery Protocol",
                description:
                    "Guided inspection of fault clearance, recovery requests, and reported system state.",
                technicalPrinciple:
                    "Fault recovery must be verified through actual diagnostic clearance, recovery request feedback, and externally reported state transitions. The dashboard must not clear or reset protection faults itself.",
                evidence: [
                    "Previously recorded diagnostic state",
                    "Current measured condition",
                    "Fault-clear command and acknowledgement",
                    "Recovery request and acknowledgement",
                    "BDU state transition feedback",
                    "Contactor feedback after recovery"
                ],
                steps: [
                    { time: 0, desc: "Inspect the current BDU and diagnostic state." },
                    { time: 4, desc: "Review the measured condition associated with the original fault." },
                    { time: 7, desc: "Inspect externally reported fault-clear command and acknowledgement." },
                    { time: 9, desc: "Review recovery request and state-transition feedback." },
                    { time: 12, desc: "Record whether the available evidence supports successful recovery." }
                ]
            }
        ];
    }

    /**
     * Returns the available guided examination scenarios.
     */
    getScenarios() {
        return this.scenarios.map(scenario => ({
            id: scenario.id,
            num: scenario.num,
            title: scenario.title,
            badge: scenario.badge,
            description: scenario.description,
            technicalPrinciple: scenario.technicalPrinciple,
            evidence: [...scenario.evidence],
            steps: scenario.steps.map(step => ({ ...step }))
        }));
    }

    /**
     * Starts a guided examination walkthrough.
     *
     * This method only advances the examination guide.
     * It does not modify engine state or generate measurements.
     */
    startScenario(scenarioId, onProgress) {
        this.stopScenario();

        const scenario = this.scenarios.find(
            item => item.id === scenarioId
        );

        if (!scenario) {
            return false;
        }

        this.activeScenario = scenario;
        this.currentStepIndex = 0;
        this.isPlaying = true;
        this.onProgressCallback =
            typeof onProgress === "function" ? onProgress : null;

        let elapsedSeconds = 0;

        const publishProgress = (step, index, isComplete) => {
            if (!this.onProgressCallback) return;

            this.onProgressCallback({
                scenario,
                stepIndex: index,
                step,
                elapsedSeconds,
                isComplete,
                verificationStatus: "REVIEW_REQUIRED",
                evidenceRequired: scenario.evidence,
                mode: "GUIDED_MEASUREMENT_REVIEW"
            });
        };

        this.scenarioTimer = setInterval(() => {
            if (!this.isPlaying) return;

            const nextStep =
                scenario.steps[this.currentStepIndex];

            if (nextStep && elapsedSeconds >= nextStep.time) {
                publishProgress(
                    nextStep,
                    this.currentStepIndex,
                    false
                );

                this.currentStepIndex++;
            }

            const lastStep =
                scenario.steps[scenario.steps.length - 1];

            if (
                this.currentStepIndex >= scenario.steps.length &&
                elapsedSeconds > lastStep.time + 3
            ) {
                const completionStep = {
                    desc:
                        "Guided walkthrough completed. " +
                        "This does not establish that the BMS function passed verification."
                };

                this.stopScenario();

                publishProgress(
                    completionStep,
                    scenario.steps.length,
                    true
                );

                return;
            }

            elapsedSeconds++;
        }, 1000);

        return true;
    }

    /**
     * Stops the examination walkthrough.
     *
     * Does not reset or modify the BMS engine.
     */
    stopScenario() {
        if (this.scenarioTimer !== null) {
            clearInterval(this.scenarioTimer);
            this.scenarioTimer = null;
        }

        this.isPlaying = false;
        this.activeScenario = null;
        this.currentStepIndex = 0;
    }

    /**
     * Returns current walkthrough status.
     */
    getStatus() {
        return {
            isPlaying: this.isPlaying,
            activeScenarioId: this.activeScenario
                ? this.activeScenario.id
                : null,
            currentStepIndex: this.currentStepIndex,
            verificationStatus: "REVIEW_REQUIRED",
            mode: "GUIDED_MEASUREMENT_REVIEW"
        };
    }
}

// Export for Node and Browser environments.
if (typeof module !== "undefined" && module.exports) {
    module.exports = { BMSExaminationScenarios };
}

if (typeof window !== "undefined") {
    window.BMSExaminationScenarios = BMSExaminationScenarios;
}
