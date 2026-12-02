
# Engineering Decision Log

## ADR-004: LFP SOC AI Scope

Status: Superseded on 3 December 2026 by ADR-013. The following records the
earlier release decision; its LFP AI prohibition is no longer current.

Historical decision: Keep the supplied SOC CNN-LSTM restricted to its
documented NMC training domain. At that time, LFP AI was not enabled, and
coulomb-counting/OCV fusion remained the LFP SOC baseline.

Rationale: The supplied SOC model was verified on held-out NMC069 sequences,
but that does not establish LFP performance. The available Seville records
represent one cell, and the UConn cycling dataset lacks cell temperature and
does not provide an independent cell-held-out SOC reference suitable for the
temperature-aware model. Protocol-derived coulomb-count labels alone would
not provide independent SOC ground truth.

Reopen when a multi-cell LFP dataset with voltage, current, temperature, and
independently checked SOC references is available. Require cell-held-out
validation and documented operating coverage before enabling the LFP AI path.

Evidence: `tests/unit/test_ai_model_integration.py`,
`models/ai/soc_evaluation_results.csv`, and
`models/ai/README.md`.

## ADR-005: LFP RUL Feature Reduction

Status: Accepted as a research-model update

Decision: Use cumulative cycles, current SOH, and past-only trailing SOH fade
rate for the LFP RUL forest. Remove pulse resistance and pulse SOC count from
the RUL feature vector; retain those signals in the SOH model.

Rationale: In 11-fold leave-one-protocol-group-out cross-validation, the
three-feature candidate reduced MAE from 683 to 650 cycles and RMSE from 971
to 943 cycles versus the five-feature model. Reused development holdouts also
favored the reduced feature vector. This is a modest improvement and does not
constitute external validation or establish production accuracy.

Evidence: `results/metrics/lfp_rul_group_cross_validation.json`,
`results/metrics/lfp_ai_validation.json`, and
`results/metrics/lfp_ai_protocol_group_validation.json`.

## ADR-006: External Contactor Pack Switching

Status: Retained as an unbuilt architecture concept only; hardware ratings and
selection are deferred under ADR-010/011.

Decision: Use the BMS PCB to monitor/control the pack and command external
positive and negative main contactors plus a separate precharge contactor and
resistor. Keep the main pack-current path, fuse, shunt and precharge resistor
off the controller PCB. Default coil outputs off. Require both a valid local
controller request and a battery-monitor hardware-inhibit path before
energizing contactors. The load-side bus voltage must be measured to supervise
precharge before closing the main contactors.

No contactor, fuse, shunt, cable, coil, or precharge component is selected, and
no current/voltage operating limit is approved. This architecture is not a
hardware release and is not authorized for battery connection.

Rationale: External switching is a documented schematic architecture concept
that keeps traction-current routing off the control-board study. It does not
establish power-stage ratings, fuse/interruption/precharge coordination, or
cell-specific BQ76952 settings. The previous 50-A/100-A example is withdrawn
as a hardware operating target; see ADR-010.

Evidence and boundary: `hardware/design-basis.md` and
`hardware/circuit-definition.md`; TI's BQ76952 datasheet and TIDA-010208
reference design. Any future hardware project would need controlled
application data and independent review. Those activities are not pending
within this portfolio scope. A 16-channel LTC3300-2/Wurth active-balancer
study remains deferred from the build/procurement baseline. No fabricated or
physically validated design is claimed.

## ADR-007: USB Service Restriction

Status: Accepted for the current unbuilt design revision

Decision: Do not connect grounded USB service equipment while the battery pack
is connected to the BMS. Live-pack USB isolation redesign is deferred; the
schematic does not claim an isolated USB service interface.

Rationale: USB ground and shield share the pack-referenced BMS GND/VSS domain.
USB ESD protection is not galvanic isolation. A restrictive service boundary
is safer than assuming a grounded host can be connected to an energized pack.

Reopen if live-pack service is required. Add and independently review a
galvanically isolated interface before making that use case available.

Evidence: `hardware/kicad/controller_16s.kicad_sch`,
`hardware/requirements-status.md`, and `hardware/README.md`.

## ADR-008: Defer Active-Balancer Hardware

Status: Accepted for the current design/procurement baseline

Decision: Retain the LTC3300-2/Wurth 16-channel circuit as a schematic study
only. Do not procure or populate the Wurth 750312504 transformer candidate.
Active balancing is not part of the current build baseline.

Rationale: The transformer documentation excludes transportation applications
without manufacturer approval. The transformer, power stage, harness
protection, switching behavior and thermal limits have not been independently
qualified. The software active-balancing model remains behavioral and does not
validate this circuit.

Reopen only after written approval for the intended use or selection of a
reviewed replacement, followed by complete electrical, thermal, harness and
fail-safe review. BQ76952 passive balancing also remains subject to cell-specific
configuration review.

Evidence: `hardware/kicad/active_balancer_16s.kicad_sch`,
`hardware/design-basis.md`, and `hardware/requirements-status.md`.

## ADR-009: Bound Hardware Scope to Design Evidence

Status: Accepted for the current work revision

Decision: Keep the current deliverable to software/design documentation,
schematic review, BOM status and non-simulation verification artifacts. Do not
select external pack contactors, fuse, shunt or precharge parts without
controlled application data. Physical IMD/HVIL, PCB layout, KiCad SPICE
simulation, fabrication, battery hookup and physical validation are not part
of this revision.

Rationale: The actual cell lot, vehicle load profile, prospective fault current,
coil specifications, DC-link capacitance and thermal conditions are not
controlled inputs. Selecting safety-critical ratings without those inputs
would create unsupported design claims.

Reopen when the missing application requirements are available and a separate
hardware/PCB validation scope is authorized. This decision does not imply
electrical safety or hardware readiness.

Evidence: `hardware/requirements-status.md`,
`hardware/design-basis.md`, and `docs/requirements-traceability-matrix.md`.

## ADR-010: Final Portfolio Scope and Simulation-Only Acceptance

Status: Accepted for the current portfolio revision on 21 November 2026; this
is not a vehicle or hardware design approval.

Decision: Treat the current deliverable as software-model evidence plus an
unvalidated schematic study. Use the existing LF100LA Version A record only as
the simulation reference: 16S LFP, 100 Ah nominal capacity, 3.2 V nominal per
cell, and the 2.5-3.65 V per-cell model limits. Existing software runs include
a 50 A discharge scenario. These are configuration inputs, not an approved
pack operating envelope, protection limits, or component ratings.

For this portfolio revision, acceptance means the documented unit/regression
suite and evidence validators pass, experiment outputs are reproducible and
machine-readable, and model limitations are stated. No numerical diagnostic,
SOC/SOH/RUL accuracy threshold or physical safety criterion is accepted.
Performance thresholds requiring independent reference truth are outside this
revision. REQ-002 (physical pack operating envelope), REQ-004 (numerical
performance acceptance), and VER-003 (final hardware/performance acceptance)
remain Deferred; regression success does not satisfy those engineering
requirements.

Rationale: The repository does not contain a controlled cell-lot document,
vehicle load/charger specification, prospective pack fault current, or
owner-approved performance targets. Deriving physical limits from a model
record or third-party-hosted cell specification would imply unsupported
hardware approval.

Evidence: `models/battery-parameters/eve_lf100la_vA.json`,
`models/battery-parameters/lf100la_ecm_assumptions.json`,
`docs/requirements-traceability-matrix.md`, and
`results/regression/regression_report.json`. The archived 24 November report
records 57 PASS / 1 FAIL out of 58 stages; 37/37 artifact-producing stages
pass and all 112 expected files are checked. The unit suite currently reports
114 passed tests.

## ADR-011: Close Hardware and Physical-Safety Work from Current Scope

Status: Accepted for the current portfolio revision on 21 November 2026.

Decision: Do not select or procure external contactors, fuse, shunt, cables,
precharge parts, or active-balancer parts. Do not connect a battery to the
schematic. Keep grounded USB service prohibited while the pack is connected;
keep the active-balancer no-populate; and state that physical IMD/HVIL, PCB
layout/DRC, fabrication, and physical validation are not implemented. Mark
component-selection and physical-design tracker entries Deferred from current
scope, not complete and not active work.

Rationale: The pack-specific drawings, load and fault data, actual sensor and
coil selections, controlled datasheets, and physical validation environment
are not available. These inputs cannot be safely invented or replaced by web
research into generic parts.

Reopen only under a separately authorized hardware-development scope with
controlled application data and independent design review. This is a scope
condition, not an item in the current remaining-work list.

Evidence: `hardware/requirements-status.md`,
`hardware/design-basis.md`, and `hardware/bom/README.md`.

## ADR-012: Keep AI Evidence Research-Only and Close Current Evaluation Tasks

Status: Superseded on 3 December 2026 by ADR-013 only for the LFP SOC
availability statement. Its research-only and protection-boundary decisions
remain current.

Decision: Retain the completed SOC/SOH/RUL evaluations as research evidence.
Keep AI outputs warning-quality and outside the protection/control path. The
then-current LFP SOC AI disablement is superseded by ADR-013. Mark the current
SOH/RUL evaluation tasks complete for
the evidence produced, while explicitly deferring independent multi-pack
validation and production accuracy thresholds from the current scope.

Rationale: Existing whole-cell and whole-protocol-group results are available,
but the holdouts were used during development. The separate RUL stress test
contains one pack and labels RUL to the dataset endpoint rather than
independently measured end-of-life. No additional independent, appropriately
labeled pack data or user-provided acceptance targets are available. These
limitations prevent production claims, but do not invalidate the already
documented exploratory evaluations.

Evidence: `models/ai/README.md`,
`results/metrics/lfp_ai_validation.json`,
`results/metrics/lfp_ai_protocol_group_validation.json`,
`results/metrics/lfp_rul_group_cross_validation.json`, and
`results/metrics/lfp_rul_external_pack_validation.json`.

## ADR-013: Enable LFP SOC AI for Research Inference

Status: Accepted for research software scope on 3 December 2026.

Decision: Expose the LFP TensorFlow SOC model through
`BatteryAIEstimators.predict_soc_window(..., chemistry="LFP")`. Keep it
optional, `RESEARCH_ONLY`, warning-quality, and outside the primary SOC
baseline, protection, balancing, and actuation paths. Coulomb counting with
OCV fusion remains the LFP software baseline.

Evidence: `software/estimation/ai_battery_estimators.py`,
`models/ai/lfp_soc_tensorflow.keras`,
`results/metrics/lfp_soc_tensorflow_metrics.json`, and
`tests/unit/test_ai_model_integration.py`.

The recorded cycle-level holdout reports 5.363 SOC percentage-point MAE,
7.593-point RMSE, and 26.888-point maximum absolute error across 13,186
sequence windows from 11 held-out cycles. It does not establish cell-held-out,
multi-cell, temperature-generalized, or field performance. The unit test needs
the optional TensorFlow dependency and is skipped when that dependency is
unavailable. The Seville RF/GBT estimator has separate target/feature overlap
and is not independent SOC accuracy evidence; see `models/ai/README.md`.

## ADR-003: Active Balancing Software Abstraction

Status: Provisional simulation choice

Decision: Model a shared switched-capacitor bank that selects the highest-SOC
and lowest-SOC cells for a charge-transfer cycle. Keep resistor bleed as the
passive reference. Use the same initial SOC vector and 0.5 percentage-point
termination range for the comparison.

Evidence: `results/metrics/lfp_16s_active_passive_balancing.json` and its CSV
and figure. The current illustrative run reaches the termination range in
424.25 simulated hours versus 675.10 hours for resistor bleed. Modeled losses
are 1.76 Wh and 429.33 Wh, respectively.

Limitations: The SOC-voltage mapping, transfer current, equivalent resistance,
thermal constants and capacity are assumptions. The model does not represent
switching waveforms, capacitor ripple, parasitics, control stability, EMI,
component ratings, or a selected product topology. These results support only
software-level comparison under one scenario; they are not hardware claims.

## ADR-001: LFP Cell Chemistry and Electrochemical Model

Status: Provisional
Decision: LFP chemistry
Reference parameter set: PyBaMM Prada2013
Primary model: SPMe

### Parameter provenance
- LFP positive electrode: Prada et al. (2013)
- Graphite negative electrode: Chen et al. (2020)
- LFP OCP: Afshar et al. (2017)
- Exchange current density: Kashkooli et al. (2017)

### Rationale
Prada2013 provides a documented LFP
electrochemical parameterization in PyBaMM.

SPMe is selected as the initial electrochemical
model because it includes electrolyte dynamics.

### Limitations
The parameter set represents a reference cell,
not necessarily the target commercial cell.

The model requires further validation against
appropriate experimental data.

### Future work
- Confirm target cell manufacturer and model.
- Verify parameter applicability.
- Evaluate temperature dependence.
- Evaluate degradation parameterization.
- Construct the 16S pack model.
