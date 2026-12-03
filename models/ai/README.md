# Supplied battery AI model integration

The product identity used in the repository is **VOLTEX BMS** (*AI-driven
battery management for electric mobility*). Its three primary LFP inference
models are described separately below. Their inference is implemented; the
available evaluation remains research-stage and none is validated for
protection or vehicle control.

**Reconciled:** 3 December 2026. LFP SOC AI inference is implemented and
enabled in `BatteryAIEstimators`; it is an optional API path, not the default
SOC baseline or part of primary protection. Outputs retain warning-quality
and `RESEARCH_ONLY` status because model validation is not sufficient for
safety-critical use; this status does not mean inference is disabled.

This directory contains runtime-ready assets derived from the user's `AI models/`
folder. The MATLAB SOH and RUL ensembles were exported with
`tools/export_matlab_ensembles.m`; their Python tree walker reproduces MATLAB
predictions for the embedded reference rows to less than 1e-9 absolute error.
The source `.mat` files remain untouched. Runtime inference uses only NumPy and
the JSON exports; MATLAB is needed only to regenerate them.

## Model inventory and prediction outputs

| Primary LFP output | Architecture / runtime artifact | Training dataset | Input features | Evaluation evidence | Prediction output |
|---|---|---|---|---|---|
| SOC | TensorFlow multi-scale temporal CNN (kernel sizes 3, 5, 7), stacked bidirectional GRU, and 4-head temporal self-attention; `lfp_soc_tensorflow.keras` | Universidad de Sevilla LFP 32700 experimental cycling (579 charge, discharge, pulse-discharge and rest cycles) | A 30-sample window of voltage, current and temperature; inference derives normalized voltage, current, temperature, dV/dt and cumulative charge | 11 whole cycles / 13,186 test windows: MAE 5.363 SOC points, RMSE 7.593, R² 0.95052, p95 absolute error 16.349, maximum error 26.888 | SOC fraction [0, 1], unit `"1"`; model ID `SOC-LFP-MS-TCN-ATTN` |
| SOH | Portable randomized CART regression forest; `lfp_soh_ensemble.json` | UConn 64-cell LFP/graphite reference-performance tests | `cumulative_cycles`, `pulse_resistance_ohm_mean`, `pulse_soc_count` | Whole-cell development holdout: MAE 2.662 SOH points, RMSE 3.344, R² 0.647, maximum error 12.834. Separate protocol-group evaluation: MAE 2.50, RMSE 3.09, R² 0.672 | SOH percent, clipped to [0, 110]%; model ID `SOH-LFP-UCONN-RF` |
| RUL | Portable randomized CART regression forest; `lfp_rul_ensemble.json` | UConn 64-cell LFP/graphite reference-performance tests; target is cycles to 80% SOH | `cumulative_cycles`, `soh_pct`, `soh_fade_pct_per_1000_cycles` (past-only fade rate) | 11-group leave-one-protocol-group-out CV: MAE 650 cycles, RMSE 943, maximum error about 4,608. Separate protocol-group evaluation: MAE 543, RMSE 668 | Remaining cycles to 80% SOH, clipped to [0, 10,000]; unit `"cycles"`; model ID `RUL-LFP-UCONN-RF` |

The forest training implementation grows randomized CART trees and exports
portable JSON trees. See the linked evaluation files in the sections below
for split details, feature-selection history, and limitations.

The repository also includes non-primary/reference model paths: NMC SOC
(`soc_cnn_lstm.keras`, LG INR 21700) and NMC/NMC-LCO SOH/RUL MATLAB exports
(`soh_ensemble.json`, `rul_ensemble.json`, NASA 18650). Those models have
separate chemistry gates and do not count as LFP model evidence. The Seville
RF/GBT LFP SOC model is another separate path; details and its target/feature
overlap warning are documented below.

Use `software.estimation.ai_battery_estimators.BatteryAIEstimators`. Pass an
explicit `chemistry` to every prediction. The supplied NMC/NMC-LCO models
reject LFP; the LFP model paths accept LFP. Estimates are marked
`RESEARCH_ONLY`; `AIEstimate.to_message()` emits `WARNING` quality. They must
not replace the default LFP SOC estimator or primary protection path. SOC
outputs are fractions; SOH outputs are percentages; RUL outputs are cycles.

The dashboard's LFP SOC endpoint currently selects the Seville RF/GBT model
(`SOC-LFP-SEVILLE-ENSEMBLE`). The TensorFlow LFP SOC model is exposed by the
Python inference adapter, not by that dashboard endpoint.

SOC normalization ranges and sequence length are held in
`soc_norm_constants.json`; training metrics and split metadata are in
`soc_metadata.json` and `soc_evaluation_results.csv`. The held-out SOC test
cell is NMC069. At 5°C, the supplied evidence reports 2.0014% pooled MAE and a
12.0519% maximum absolute error; this remains a narrow, research dataset.

Install the optional runtime dependency with
`py -m pip install -r environment/requirements-ai.txt`. Run model integration
checks with `py -m pytest tests/unit/test_ai_model_integration.py -q`.

## Regenerating MATLAB exports

From the project root, run `matlab -batch "run('tools/export_matlab_ensembles.m')"`.
The exporter writes reference features and predictions with each JSON asset so
that Python/MATLAB numerical parity can be tested after re-exporting.

## LFP SOC models

### TensorFlow temporal model

`BatteryAIEstimators.predict_soc_window(window, chemistry="LFP")` loads
`lfp_soc_tensorflow.keras`. It uses a 30-step, five-feature input and a
multi-scale temporal CNN, stacked bidirectional GRU, and multi-head temporal
attention. TensorFlow is an optional dependency from
`environment/requirements-ai.txt`. The model artifact and inference code are
present; the unit test is skipped when TensorFlow is not installed. This
inference path is enabled, but its evaluation remains research-stage and does
not qualify it for safety-control use.

The recorded evaluation holds out 11 whole cycles (13,186 overlapping
sequence windows) from the Universidad de Sevilla 32700 LFP dataset. It
reports MAE 5.363 SOC percentage points, RMSE 7.593 points, R² 0.95052,
95th-percentile absolute error 16.349 points, and maximum absolute error
26.888 points. This is a cycle-level holdout from the same dataset, not a
cell-held-out or external multi-cell test. See
`results/metrics/lfp_soc_tensorflow_metrics.json` and
`lfp_soc_tf_metadata.json`.
The recorded inference latency (169.5 ms median, 468.5 ms p95) is for the
evaluation environment and is not an embedded MCU timing result.

### Seville tree ensemble

The older `LFPSocEstimator` combines a portable Random Forest (0.35 weight)
and portable JSON-exported gradient-boosted trees (0.65 weight). Runtime
inference uses `lfp_soc_gbt_model.json`; the pickle is retained only as a
training artifact and is not loaded by the application. After retraining, run
`python tools/export_lfp_soc_gbt.py` to regenerate the runtime JSON. The exporter
loads a pickle, so use only a trusted model generated by the project training
pipeline. The recorded file-level holdout
reports MAE 0.0071 SOC points, RMSE 0.332 points, and maximum absolute error
73.139 points. Those tiny average errors are not evidence of independent SOC
accuracy: its target is defined from coulomb-counted capacity removed, and
`cap_removed_ah` is also an input feature. The target/feature overlap creates
direct label leakage risk; the maximum error is also large. Treat this
evaluation as a pipeline experiment, not a validated SOC-performance claim.
The source dataset represents one cell and discharge traces, not a pack or
charge operation. See `results/metrics/lfp_soc_model_metrics.json`.

The default LFP SOC software baseline remains coulomb counting with OCV
fusion. LFP TensorFlow SOC inference is enabled as an optional API path, not
the default estimator or independently validated model.

## LFP SOH/RUL RPT models

`lfp_soh_ensemble.json` and `lfp_rul_ensemble.json` are portable randomized
regression forests trained by `tools/train_lfp_tree_models.py` from the UConn
64-cell LFP/graphite reference performance tests. Training uses an 80/20
whole-cell split with seed `20261110`; see
`results/metrics/lfp_ai_validation.json` for the held-out cells and metrics.
The current held-out SOH MAE is 2.66 percentage points (RMSE 3.34, R² 0.647).
For the selected three-feature RUL model, the development whole-cell holdout
reports 564-cycle MAE and 919-cycle RMSE. These holdout results were inspected
during feature development, so they are not final independent evidence. These
results are research evidence, particularly weak for precise RUL use, and do
not make the estimators suitable for safety decisions.

A stricter, separate evaluation holds out complete cycling protocol groups 7
and 9. It reports SOH MAE 2.50 percentage points (RMSE 3.09, R² 0.672) and
RUL MAE 543 cycles (RMSE 668); see
`results/metrics/lfp_ai_protocol_group_validation.json`. This shows RUL errors
remain substantial when testing on unseen aging conditions.

The selected RUL model was evaluated with leave-one-protocol-group-out cross-validation
across all 11 groups. The selected three-feature forest (cycles, SOH, and
past-only SOH fade rate) achieved 650-cycle MAE and 943-cycle RMSE; the former
five-feature model achieved 683-cycle MAE and 971-cycle RMSE. The four-RPT
linear slope baseline achieved 1,964-cycle MAE. The maximum forest error
remains about 4,608 cycles. This cross-validation comes from the same dataset
used to develop the model and is not external final-test evidence. The
development holdouts also favor the reduced features, but were inspected
during model development. See `results/metrics/lfp_rul_group_cross_validation.json` and
`results/metrics/lfp_rul_baseline_comparison.json`.

A separate one-pack, 3,000-cycle external-source stress evaluation reports
546-cycle MAE, 658-cycle RMSE, and 1,946-cycle maximum error. Its labels are
defined by the dataset's final cycle, and one pack cannot establish pack-to-pack
generalization. It is distribution-shift evidence only, not an independent
end-of-life validation. See
`results/metrics/lfp_rul_external_pack_validation.json`.

The LFP SOH input contract is `cumulative_cycles`,
`pulse_resistance_ohm_mean`, and `pulse_soc_count`. The RUL contract adds
`soh_pct` and `soh_fade_pct_per_1000_cycles`, a trailing slope calculated from
current and earlier RPTs only. Pulse resistance is approximated from the first
pulse sample against its preceding sample; it is not separate `Re`/`Rct`
measurement. Both models emit research-only, warning-quality estimates.

The supplied SOC CNN-LSTM remains NMC-only. The LFP TensorFlow SOC model is
enabled for inference, but current evidence does not establish cell-held-out,
temperature-generalized, or independent multi-cell performance.
The Seville tree ensemble has target/feature overlap described above. Keep
coulomb-counting/OCV fusion as the LFP software SOC baseline and keep every AI
estimate outside protection and actuation.

## STM32G474 firmware inference

The STM32G474 firmware includes compact inference for the three LFP outputs:
the 400-tree Seville SOC GBT, and the UConn LFP SOH and RUL forests. Firmware
tables are generated from the JSON exports by
`py tools/export_stm32_ai_models.py`; `--check` verifies that the committed
header matches its sources. The runtime uses packed 8-byte tree nodes and
requires caller-supplied feature values. Its regression checks run on the host
with the command in `hardware/firmware/README.md`.

The SOC firmware path deliberately uses the GBT alone, not the Python
RF+GBT blend. The 300-tree SOC RF needs about 1.65 MB even with the firmware's
8-byte node representation, exceeding the target's 512 KB flash; the existing
TensorFlow SOC network is also too large.
Consequently, firmware GBT predictions are a distinct model path and should
not be described as parity with the Python/dashboard SOC ensemble. All
firmware outputs remain research-only and are not inputs to protection or
actuation. Sensor drivers and acquisition of the required RPT features are not
yet integrated, so actual board inference still requires those inputs to be
connected and validated.

To reproduce preprocessing and training from the project root, run
`python tools/prepare_lfp_dataset.py --all` and then
`python tools/train_lfp_tree_models.py`. The preprocessing scan reads the
19 GiB UConn RPT portion and writes ignored derived tables under
`results/raw/lfp/`; original downloads stay local. The stricter group evaluation
uses `--split protocol-group` and writes its alternate models under
`results/raw/lfp/protocol_group_models/`.

## Supplied NMC/NMC-LCO SOH/RUL exports

The MATLAB-derived `soh_ensemble.json` and `rul_ensemble.json` have portable
Python inference implementations. Tests compare predictions on embedded
reference rows with the exported MATLAB predictions; this is serialization and
inference parity evidence, not held-out predictive-accuracy evidence. No
independent SOH/RUL accuracy metric is claimed here. Use only with the
documented NMC/NMC-LCO feature contracts and keep outputs research-only.

## Current portfolio disposition — 3 December 2026

SOC/SOH/RUL inference and evaluations are exploratory research evidence, not
production or safety validation. Do not add independent-pack accuracy claims
or acceptance thresholds without suitable separately sourced ground-truth
data. Independent multi-cell/multi-pack validation is outside the current
project scope, not an active pending task. Preserve `RESEARCH_ONLY`/warning
quality, chemistry/domain limits, and the prohibition on AI control of
protection.
