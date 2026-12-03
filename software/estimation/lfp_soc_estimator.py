"""
LFP SOC Inference Helper
========================
Loads the trained LFP SOC ensemble (RF + GBT) trained on the Seville LFP
cell discharge time-series dataset and exposes a predict() function.

The model uses per-timestep features:
   voltage_v          Cell voltage (V)
   temperature_c      Temperature (°C)
   dv_dt              dV/dt (V/s) — rate of voltage change
   v_rolling_mean_10  10-second rolling mean voltage
   v_rolling_std_10   10-second rolling std voltage
   t_elapsed_s        Time since discharge start (s)
   cap_removed_ah     Cumulative capacity removed (Ah) via Coulomb counting

Usage (direct):
    from software.estimation.lfp_soc_estimator import LFPSocEstimator
    est = LFPSocEstimator()
    soc = est.predict(voltage_v=3.25, temperature_c=28.0, dv_dt=-0.0003,
                      v_rolling_mean_10=3.26, v_rolling_std_10=0.002,
                      t_elapsed_s=120.0, cap_removed_ah=1.5)

Usage (streaming BMS — feeds one sample at a time):
    from software.estimation.lfp_soc_estimator import LFPSocStreamEstimator
    stream = LFPSocStreamEstimator(nominal_capacity_ah=100.0)
    stream.reset()
    for each BMS tick:
        result = stream.update(voltage_v=3.3, temperature_c=27.5,
                               current_a=-20.0, dt_s=1.0)
        if result is not None:
            soc_pct = result * 100
"""

from __future__ import annotations

import json
from collections import deque
from pathlib import Path
from typing import Deque

import numpy as np

from software.estimation.portable_gradient_boosting import PortableGradientBoosting

PROJECT_ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = PROJECT_ROOT / "models" / "ai"

FEATURES = [
    "voltage_v",
    "temperature_c",
    "dv_dt",
    "v_rolling_mean_10",
    "v_rolling_std_10",
    "t_elapsed_s",
    "cap_removed_ah",
]
ROLLING_WIN      = 10
ENSEMBLE_W_RF    = 0.35
ENSEMBLE_W_GBT   = 0.65


# ---------------------------------------------------------------------------
# Portable RF inference (no sklearn dependency)
# ---------------------------------------------------------------------------
class _PortableRFForSOC:
    def __init__(self, path: Path) -> None:
        with path.open(encoding="utf-8") as f:
            data = json.load(f)
        if data.get("format_version") != 1:
            raise ValueError(f"Unsupported RF JSON format in {path.name}")
        self.features  = data["features"]
        self.trees     = data["trees"]
        self.weights   = np.asarray(data["weights"], dtype=np.float64)
        self.bias      = float(data["bias"])
        self.clamp     = data.get("clamp", [0.0, 1.0])

    @staticmethod
    def _predict_tree(tree: dict, x: np.ndarray) -> float:
        children, feat_idx, cut_points, node_means = (
            tree["children"], tree["cut_predictor_index"],
            tree["cut_point"], tree["node_mean"],
        )
        node = 0
        while children[node][0] != 0:
            fi = int(feat_idx[node]) - 1
            node = int(children[node][0] if x[fi] < cut_points[node]
                       else children[node][1]) - 1
        return float(node_means[node])

    def predict(self, x: np.ndarray) -> float:
        raw = self.bias + float(
            sum(w * self._predict_tree(t, x) for w, t in zip(self.weights, self.trees))
        )
        return float(np.clip(raw, self.clamp[0], self.clamp[1]))


# ---------------------------------------------------------------------------
# Single-shot estimator
# ---------------------------------------------------------------------------
class LFPSocEstimator:
    """
    Lazy-loaded LFP SOC ensemble estimator (RF + GBT).
    Call predict() with pre-computed features.
    Thread-safe after first load.
    """

    def __init__(self, model_dir: Path | None = None) -> None:
        self._dir = Path(model_dir) if model_dir else MODEL_DIR
        self._rf:  _PortableRFForSOC | None = None
        self._gbt = None
        self._metadata: dict | None = None

    def _load(self) -> None:
        if self._rf is not None:
            return
        rf_path  = self._dir / "lfp_soc_rf_model.json"
        gbt_path = self._dir / "lfp_soc_gbt_model.json"
        meta_path = self._dir / "lfp_soc_metadata.json"
        if not rf_path.exists() or not gbt_path.exists():
            raise FileNotFoundError(
                "LFP SOC model files not found. "
                "Run 'python \"AI models/train_soc_lfp.py\"' to train the model first."
            )
        self._rf = _PortableRFForSOC(rf_path)
        self._gbt = PortableGradientBoosting(gbt_path)
        with open(meta_path, encoding="utf-8") as f:
            self._metadata = json.load(f)

    def predict(
        self,
        *,
        voltage_v: float,
        temperature_c: float,
        dv_dt: float,
        v_rolling_mean_10: float,
        v_rolling_std_10: float,
        t_elapsed_s: float,
        cap_removed_ah: float,
    ) -> float:
        """
        Returns SOC in [0.0, 1.0].  Multiply by 100 for SOC%.

        Parameters match the Seville discharge feature set:
            voltage_v          — Instantaneous cell voltage (V)
            temperature_c      — Temperature (°C)
            dv_dt              — Rate of voltage change (V/s)
            v_rolling_mean_10  — 10-sample rolling mean voltage
            v_rolling_std_10   — 10-sample rolling std voltage
            t_elapsed_s        — Seconds since discharge start
            cap_removed_ah     — Cumulative Ah removed (Coulomb counting)
        """
        self._load()
        x = np.array([
            voltage_v, temperature_c, dv_dt,
            v_rolling_mean_10, v_rolling_std_10,
            t_elapsed_s, cap_removed_ah,
        ], dtype=np.float64)
        if not np.isfinite(x).all():
            raise ValueError("All SOC input features must be finite numbers.")
        rf_pred  = self._rf.predict(x)
        gbt_pred = float(np.clip(self._gbt.predict(x), 0.0, 1.0))
        return float(np.clip(ENSEMBLE_W_RF * rf_pred + ENSEMBLE_W_GBT * gbt_pred, 0.0, 1.0))

    def predict_pct(self, **kwargs) -> float:
        """Returns SOC in % [0, 100]."""
        return self.predict(**kwargs) * 100.0

    @property
    def metadata(self) -> dict:
        self._load()
        return dict(self._metadata)


# ---------------------------------------------------------------------------
# Streaming estimator for real-time BMS tick integration
# ---------------------------------------------------------------------------
class LFPSocStreamEstimator:
    """
    Streaming LFP SOC estimator — feeds one BMS tick at a time.

    Maintains:
      • rolling voltage window (for rolling mean & std)
      • cumulative Coulomb counting (Ah removed)
      • elapsed time since reset()

    Parameters
    ----------
    nominal_capacity_ah : float
        Cell (or pack) nominal capacity in Ah — used to sanity-clamp cap_removed_ah.
    model_dir : Path, optional
        Override the default model directory.
    """

    def __init__(
        self,
        nominal_capacity_ah: float = 100.0,
        model_dir: Path | None = None,
    ) -> None:
        self._estimator = LFPSocEstimator(model_dir=model_dir)
        self._nominal_cap = float(nominal_capacity_ah)
        self._v_window: Deque[float] = deque(maxlen=ROLLING_WIN)
        self._cap_ah: float = 0.0
        self._t_elapsed: float = 0.0
        self._prev_v: float | None = None
        self._prev_dt: float = 1.0

    def reset(self, initial_cap_ah: float = 0.0) -> None:
        """Call at the start of each new discharge cycle."""
        self._v_window.clear()
        self._cap_ah = float(initial_cap_ah)
        self._t_elapsed = 0.0
        self._prev_v = None

    def update(
        self,
        *,
        voltage_v: float,
        temperature_c: float,
        current_a: float,
        dt_s: float = 1.0,
    ) -> float | None:
        """
        Feed one BMS sample. Returns SOC in [0, 1] or None if window not warm yet.

        Parameters
        ----------
        voltage_v     : Cell (or pack / num_cells) voltage (V)
        temperature_c : Temperature (°C)
        current_a     : Current in Amperes (positive = discharge by convention)
        dt_s          : Seconds since last tick (default 1.0)
        """
        # Coulomb counting
        self._cap_ah = min(self._cap_ah + abs(current_a) * dt_s / 3600.0, self._nominal_cap)
        self._t_elapsed += dt_s

        # dV/dt
        dv_dt = (voltage_v - self._prev_v) / dt_s if self._prev_v is not None else 0.0
        self._prev_v = voltage_v

        # Rolling window
        self._v_window.append(voltage_v)
        if len(self._v_window) < ROLLING_WIN:
            return None          # not enough history yet

        v_arr = np.asarray(self._v_window)
        return self._estimator.predict(
            voltage_v=voltage_v,
            temperature_c=temperature_c,
            dv_dt=dv_dt,
            v_rolling_mean_10=float(v_arr.mean()),
            v_rolling_std_10=float(v_arr.std()),
            t_elapsed_s=self._t_elapsed,
            cap_removed_ah=self._cap_ah,
        )
