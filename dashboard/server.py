
#!/usr/bin/env python3
"""
Intelligent 16S BMS - AI Inference Server

Provides:
    - LFP SOC: trained RF + GBT ensemble
    - LFP SOH: portable Random Forest
    - LFP RUL: portable Random Forest
    - Model discovery and inference API
    - Static dashboard hosting

SOC input contract:
    voltage_v
    temperature_c
    dv_dt
    v_rolling_mean_10
    v_rolling_std_10
    t_elapsed_s
    cap_removed_ah

All AI outputs are RESEARCH_ONLY.
AI predictions never control primary battery protection.
No synthetic measurements or fallback predictions.
"""

import sys
import json
import math
import os
import pickle
import logging
import threading
import tempfile
import time
import http.server
import socketserver

from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import urlparse


# ============================================================
# PATHS AND CONFIGURATION
# ============================================================

PORT = 8050

DASHBOARD_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = DASHBOARD_DIR.parent
MODEL_DIR = PROJECT_ROOT / "models" / "ai"
CHECKPOINT_FILE = DASHBOARD_DIR / "data" / "battery_checkpoint.json"
CHECKPOINT_MAX_BYTES = 1024 * 1024
CHECKPOINT_LOCK = threading.Lock()

logging.basicConfig(
    level=logging.INFO,
    format="[BMS-SERVER] %(asctime)s %(levelname)s: %(message)s"
)

logger = logging.getLogger("BMS")


def validate_checkpoint(checkpoint):
    if not isinstance(checkpoint, dict) or checkpoint.get("version") != 4:
        raise ValueError("Unsupported battery checkpoint format.")

    required_numbers = (
        "simulationTime",
        "packSOC",
        "packSOH",
        "totalDischargedAh",
        "totalChargedAh",
        "dischargeEnergyWh",
        "chargeEnergyWh",
        "equivalentFullCycles",
    )
    for key in required_numbers:
        value = checkpoint.get(key)
        if (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
        ):
            raise ValueError(f"Invalid checkpoint value: {key}")

    if not isinstance(checkpoint.get("cells"), list):
        raise ValueError("Checkpoint is missing battery cell state.")

    demo_config = checkpoint.get("demoConfig")
    if demo_config is not None:
        if not isinstance(demo_config, dict):
            raise ValueError("Invalid dashboard demonstration configuration.")

        modules = demo_config.get("vehicleModules")
        consumption = demo_config.get("consumptionWhPerKm")
        duration = demo_config.get("durationMinutes")
        if (
            isinstance(modules, bool)
            or not isinstance(modules, int)
            or not 1 <= modules <= 10
        ):
            raise ValueError("Vehicle module count must be an integer from 1 to 10.")
        if (
            isinstance(consumption, bool)
            or not isinstance(consumption, (int, float))
            or not math.isfinite(consumption)
            or not 80 <= consumption <= 400
        ):
            raise ValueError("Vehicle consumption must be from 80 to 400 Wh/km.")
        if duration not in (1, 5, 15, 30) or isinstance(duration, bool):
            raise ValueError(
                "Simulation duration must be 1, 5, 15, or 30 minutes."
            )


def load_checkpoint(checkpoint_file=CHECKPOINT_FILE):
    with CHECKPOINT_LOCK:
        if not checkpoint_file.is_file():
            return None
        if checkpoint_file.stat().st_size > CHECKPOINT_MAX_BYTES:
            raise ValueError("Battery checkpoint exceeds the size limit.")
        with checkpoint_file.open("r", encoding="utf-8") as file:
            checkpoint = json.load(file)

    validate_checkpoint(checkpoint)
    return checkpoint


def save_checkpoint(checkpoint, checkpoint_file=CHECKPOINT_FILE):
    validate_checkpoint(checkpoint)
    payload = json.dumps(
        checkpoint,
        indent=2,
        allow_nan=False,
    ).encode("utf-8")
    if len(payload) > CHECKPOINT_MAX_BYTES:
        raise ValueError("Battery checkpoint exceeds the size limit.")

    checkpoint_file.parent.mkdir(parents=True, exist_ok=True)
    with CHECKPOINT_LOCK:
        temporary_file = None
        try:
            file_descriptor, temporary_path = tempfile.mkstemp(
                dir=str(checkpoint_file.parent),
                prefix=f"{checkpoint_file.name}.",
                suffix=".tmp",
            )
            temporary_file = Path(temporary_path)
            with os.fdopen(file_descriptor, "wb") as file:
                file.write(payload)
                file.flush()
                os.fsync(file.fileno())

            for attempt in range(4):
                try:
                    os.replace(temporary_file, checkpoint_file)
                    break
                except PermissionError:
                    if attempt == 3:
                        raise
                    time.sleep(0.025 * (attempt + 1))
        except Exception:
            if temporary_file is not None:
                try:
                    temporary_file.unlink()
                except FileNotFoundError:
                    pass
            raise

    return len(payload)


# ============================================================
# MODEL CONFIGURATION
# ============================================================

MODEL_CONFIG = {
    "SOC-LFP-SEVILLE-ENSEMBLE": {
        "kind": "lfp_soc_ensemble",
        "rf_file": "lfp_soc_rf_model.json",
        "gbt_file": "lfp_soc_gbt_model.pkl",
        "metadata_file": "lfp_soc_metadata.json",
        "target": "soc",
        "unit": "fraction",
        "description": "LFP SOC Random Forest + Gradient Boosting Ensemble",
        "quality": "RESEARCH_ONLY",
        "version": "2.0.0",
    },

    "SOH-LFP-UCONN-RF": {
        "kind": "portable_random_forest",
        "file": "lfp_soh_ensemble.json",
        "target": "soh_pct",
        "unit": "%",
        "description": "LFP State of Health Random Forest",
        "quality": "RESEARCH_ONLY",
        "version": "1",
    },

    "RUL-LFP-UCONN-RF": {
        "kind": "portable_random_forest",
        "file": "lfp_rul_ensemble.json",
        "target": "rul_cycles_to_80pct",
        "unit": "cycles",
        "description": "LFP Remaining Useful Life Random Forest",
        "quality": "RESEARCH_ONLY",
        "version": "1",
    },
}


# ============================================================
# COMMON INPUT VALIDATION
# ============================================================

def validate_feature_inputs(features, required_features):
    if not isinstance(features, dict):
        raise ValueError("Model inputs must be an object.")

    missing = [
        feature
        for feature in required_features
        if feature not in features
    ]

    if missing:
        raise ValueError(
            f"Missing model features: {missing}"
        )

    extra = [
        feature
        for feature in features
        if feature not in required_features
    ]

    if extra:
        raise ValueError(
            f"Unexpected model features: {extra}"
        )

    values = []

    for feature in required_features:
        value = features[feature]

        if (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
        ):
            raise ValueError(
                f"Invalid numerical feature: {feature}"
            )

        values.append(float(value))

    return values


# ============================================================
# PORTABLE RANDOM FOREST
# ============================================================

class PortableRandomForest:

    def __init__(self, model_path):

        self.model_path = Path(model_path)

        if not self.model_path.is_file():
            raise FileNotFoundError(
                f"Model asset not found: {self.model_path}"
            )

        with self.model_path.open("r", encoding="utf-8") as file:
            self.model = json.load(file)

        self.features = self.model["features"]
        self.trees = self.model["trees"]
        self.weights = self.model["weights"]
        self.bias = self.model.get("bias", 0.0)
        self.feature_imputation = self.model.get(
            "feature_imputation",
            {}
        )

        self._validate_model()

    def _validate_model(self):

        if not self.trees:
            raise ValueError("Model contains no trees.")

        if len(self.trees) != len(self.weights):
            raise ValueError(
                "Tree and weight counts do not match."
            )

        if not self.features:
            raise ValueError("Model has no feature definitions.")

        if len(set(self.features)) != len(self.features):
            raise ValueError("Model contains duplicate features.")

        for tree in self.trees:

            required = [
                "children",
                "cut_predictor_index",
                "cut_point",
                "node_mean",
            ]

            for key in required:
                if key not in tree:
                    raise ValueError(
                        f"Invalid tree: missing {key}"
                    )

            node_count = len(tree["node_mean"])

            if not all(
                len(tree[key]) == node_count
                for key in required
            ):
                raise ValueError(
                    "Tree node arrays have inconsistent lengths."
                )

            if any(
                (left == 0) != (right == 0)
                or left < 0
                or right < 0
                or left > node_count
                or right > node_count
                for left, right in tree["children"]
            ):
                raise ValueError(
                    "Tree contains an invalid child index."
                )

    def predict_tree(self, tree, features):

        node = 0

        children = tree["children"]
        feature_indices = tree["cut_predictor_index"]
        cut_points = tree["cut_point"]
        node_means = tree["node_mean"]

        while True:

            if node < 0 or node >= len(node_means):
                raise ValueError(
                    "Invalid tree traversal index."
                )

            left, right = children[node]

            # Leaf node
            if left == 0 and right == 0:
                return float(node_means[node])

            # MATLAB-exported feature indices are 1-based.
            feature_index = feature_indices[node] - 1

            if not 0 <= feature_index < len(features):
                raise ValueError(
                    "Invalid feature index in model tree."
                )

            threshold = cut_points[node]

            if features[feature_index] < threshold:
                node = left - 1
            else:
                node = right - 1

    def predict(self, inputs):

        values = validate_feature_inputs(
            inputs,
            self.features
        )

        predictions = [
            self.predict_tree(tree, values)
            for tree in self.trees
        ]

        prediction = self.bias + sum(
            weight * value
            for weight, value in zip(
                self.weights,
                predictions
            )
        )

        if not math.isfinite(prediction):
            raise ValueError(
                "Model produced a non-finite prediction."
            )

        return float(prediction)


# ============================================================
# LFP SOC RF + GBT ENSEMBLE
# ============================================================

class LfpSOCEnsemble:

    def __init__(
        self,
        rf_path,
        gbt_path,
        metadata_path
    ):

        self.rf_path = Path(rf_path)
        self.gbt_path = Path(gbt_path)
        self.metadata_path = Path(metadata_path)

        for path in (
            self.rf_path,
            self.gbt_path,
            self.metadata_path
        ):
            if not path.is_file():
                raise FileNotFoundError(
                    f"SOC model asset not found: {path}"
                )

        with self.metadata_path.open(
            "r",
            encoding="utf-8"
        ) as file:
            self.metadata = json.load(file)

        # Load the portable RF model.
        self.rf_model = PortableRandomForest(
            self.rf_path
        )

        # The supplied GBT asset is a trusted project pickle
        # containing a dictionary with model/features/chemistry.
        with self.gbt_path.open("rb") as file:
            gbt_bundle = pickle.load(file)

        if not isinstance(gbt_bundle, dict):
            raise ValueError(
                "Invalid LFP SOC GBT model package."
            )

        self.gbt_model = gbt_bundle.get("model")
        self.gbt_features = gbt_bundle.get("features")
        self.gbt_chemistry = gbt_bundle.get("chemistry")

        if not callable(
            getattr(self.gbt_model, "predict", None)
        ):
            raise ValueError(
                "GBT asset does not expose a predict method."
            )

        if self.gbt_chemistry != "LFP":
            raise ValueError(
                "GBT model chemistry is not LFP."
            )

        self.features = self.metadata.get("features", [])

        if not self.features:
            raise ValueError(
                "SOC metadata does not define model features."
            )

        if self.rf_model.features != self.features:
            raise ValueError(
                "RF feature order does not match SOC metadata."
            )

        if self.gbt_features != self.features:
            raise ValueError(
                "GBT feature order does not match SOC metadata."
            )

        if self.metadata.get("chemistry") != "LFP":
            raise ValueError(
                "SOC metadata chemistry is not LFP."
            )

        self.weights = self.metadata.get(
            "ensemble_weights",
            {}
        )

        self.rf_weight = self.weights.get("random_forest")
        self.gbt_weight = self.weights.get(
            "gradient_boosted_trees"
        )

        if (
            not isinstance(self.rf_weight, (int, float))
            or not isinstance(self.gbt_weight, (int, float))
            or not math.isclose(
                self.rf_weight + self.gbt_weight,
                1.0,
                abs_tol=1e-6
            )
        ):
            raise ValueError(
                "Invalid SOC ensemble weights."
            )

        clamp = self.metadata.get("clamp")

        if (
            not isinstance(clamp, list)
            or len(clamp) != 2
            or not all(
                isinstance(value, (int, float))
                for value in clamp
            )
            or clamp[0] >= clamp[1]
        ):
            raise ValueError(
                "Invalid SOC model clamp metadata."
            )

        self.clamp_min = float(clamp[0])
        self.clamp_max = float(clamp[1])

        logger.info(
            "Loaded LFP SOC ensemble: RF weight %.2f, GBT weight %.2f",
            self.rf_weight,
            self.gbt_weight
        )

    def predict(self, inputs):

        values = validate_feature_inputs(
            inputs,
            self.features
        )

        # Random Forest prediction.
        rf_prediction = self.rf_model.predict(inputs)

        # Gradient Boosting prediction.
        gbt_output = self.gbt_model.predict([values])

        if len(gbt_output) != 1:
            raise ValueError(
                "GBT model returned an invalid prediction count."
            )

        gbt_prediction = float(gbt_output[0])

        if not math.isfinite(gbt_prediction):
            raise ValueError(
                "GBT model produced a non-finite prediction."
            )

        # Metadata-defined ensemble.
        prediction = (
            self.rf_weight * rf_prediction
            + self.gbt_weight * gbt_prediction
        )

        if not math.isfinite(prediction):
            raise ValueError(
                "SOC ensemble produced a non-finite prediction."
            )

        # Apply the model's documented output clamp.
        prediction = max(
            self.clamp_min,
            min(self.clamp_max, prediction)
        )

        return float(prediction)


# ============================================================
# AI MODEL REGISTRY
# ============================================================

class AIModelRegistry:

    def __init__(self):

        self.models = {}
        self.errors = {}
        self.lock = threading.RLock()

        self.load_models()

    def load_models(self):

        with self.lock:

            self.models.clear()
            self.errors.clear()

            for model_id, config in MODEL_CONFIG.items():

                try:

                    if config["kind"] == "lfp_soc_ensemble":

                        model = LfpSOCEnsemble(
                            MODEL_DIR / config["rf_file"],
                            MODEL_DIR / config["gbt_file"],
                            MODEL_DIR / config["metadata_file"]
                        )

                    elif config["kind"] == "portable_random_forest":

                        model = PortableRandomForest(
                            MODEL_DIR / config["file"]
                        )

                    else:
                        raise ValueError(
                            f"Unsupported model type: {config['kind']}"
                        )

                    self.models[model_id] = model

                    logger.info(
                        "Loaded %s",
                        model_id
                    )

                except Exception as error:

                    self.errors[model_id] = str(error)

                    logger.exception(
                        "Unable to load %s",
                        model_id
                    )

    def catalog(self):

        result = []

        with self.lock:

            for model_id, config in MODEL_CONFIG.items():

                model = self.models.get(model_id)

                source_files = config.get(
                    "files",
                    [
                        config.get("file"),
                        config.get("rf_file"),
                        config.get("gbt_file")
                    ]
                )

                source_files = [
                    filename
                    for filename in source_files
                    if filename
                ]

                result.append({
                    "id": model_id,
                    "name": config["description"],
                    "available": model is not None,
                    "source_files": source_files,
                    "features": (
                        model.features if model else []
                    ),
                    "feature_imputation": (
                        getattr(model, "feature_imputation", {})
                        if model else {}
                    ),
                    "target": config["target"],
                    "unit": config["unit"],
                    "quality": config["quality"],
                    "version": config["version"],
                    "error": self.errors.get(model_id),
                })

        return result

    def infer(self, model_id, inputs):

        with self.lock:

            if model_id not in MODEL_CONFIG:
                raise ValueError(
                    f"Unknown model: {model_id}"
                )

            if model_id not in self.models:
                reason = self.errors.get(
                    model_id,
                    "Model is unavailable."
                )

                raise ValueError(
                    f"Model unavailable: {reason}"
                )

            model = self.models[model_id]

            prediction = model.predict(inputs)

            config = MODEL_CONFIG[model_id]

            return {
                "model_id": model_id,
                "prediction": prediction,
                "unit": config["unit"],
                "target": config["target"],
                "model_version": config["version"],
                "timestamp": datetime.now(
                    timezone.utc
                ).isoformat(),
                "source": "TRAINED_MODEL_INFERENCE",
                "quality": "RESEARCH_ONLY",
                "safety_authorized": False,
                "input_features": inputs,
            }


# Initialize from actual model files.
AI_REGISTRY = AIModelRegistry()


# ============================================================
# HTTP SERVER
# ============================================================

class BMSHandler(http.server.SimpleHTTPRequestHandler):

    def __init__(self, *args, **kwargs):

        super().__init__(
            *args,
            directory=str(DASHBOARD_DIR),
            **kwargs
        )

    def send_json(self, data, status=200):

        payload = json.dumps(
            data,
            indent=2,
            allow_nan=False
        ).encode("utf-8")

        self.send_response(status)

        self.send_header(
            "Content-Type",
            "application/json; charset=utf-8"
        )

        self.send_header(
            "Content-Length",
            str(len(payload))
        )

        self.end_headers()

        self.wfile.write(payload)

    def read_json(self):

        try:

            length = int(
                self.headers.get("Content-Length", "0")
            )

            if length <= 0 or length > 1024 * 1024:
                raise ValueError(
                    "Invalid request body size."
                )

            body = self.rfile.read(length)

            return json.loads(body)

        except (ValueError, json.JSONDecodeError) as error:

            raise ValueError(
                f"Invalid JSON request: {error}"
            )

    # --------------------------------------------------------
    # GET
    # --------------------------------------------------------

    def do_GET(self):

        path = urlparse(self.path).path

        if path == "/api/checkpoint":
            try:
                self.send_json({
                    "checkpoint": load_checkpoint()
                })
            except (OSError, ValueError, json.JSONDecodeError):
                logger.exception("Unable to load battery checkpoint")
                self.send_json({
                    "error": "The saved battery checkpoint could not be loaded."
                }, 500)
            return

        if path == "/api/status":

            catalog = AI_REGISTRY.catalog()

            self.send_json({

                "system": (
                    "Intelligent Battery Management "
                    "System Digital Twin"
                ),

                "status": "READY_FOR_INFERENCE",

                "model_backend": {
                    "loaded": len(AI_REGISTRY.models),
                    "configured": len(MODEL_CONFIG),
                    "models": catalog,
                },

                "project_root": str(PROJECT_ROOT),

                "timestamp": datetime.now(
                    timezone.utc
                ).isoformat(),

            })

            return

        if path == "/api/ai/models":

            self.send_json({
                "models": AI_REGISTRY.catalog()
            })

            return

        if path == "/api/project-meta":

            self.send_json({

                "project_root": str(PROJECT_ROOT),

                "dashboard_dir": str(DASHBOARD_DIR),

                "model_dir": str(MODEL_DIR),

                "documentation": {

                    "audit_report": (
                        "docs/PROJECT_AUDIT_REPORT.md"
                    ),

                    "technical_documentation": (
                        "docs/TECHNICAL_DOCUMENTATION.md"
                    ),

                    "ai_model_documentation": (
                        "models/ai/README.md"
                    )

                }

            })

            return

        return super().do_GET()

    # --------------------------------------------------------
    # POST
    # --------------------------------------------------------

    def do_POST(self):

        path = urlparse(self.path).path

        if path == "/api/checkpoint":
            try:
                checkpoint = self.read_json()
                saved_bytes = save_checkpoint(checkpoint)
                self.send_json({
                    "saved": True,
                    "size_bytes": saved_bytes,
                })
            except ValueError as error:
                self.send_json({
                    "error": str(error)
                }, 400)
            except OSError:
                logger.exception("Unable to save battery checkpoint")
                self.send_json({
                    "error": "The battery checkpoint could not be saved."
                }, 500)
            return

        # Generic inference endpoint.
        if path == "/api/ai/infer":

            try:

                body = self.read_json()

                model_id = body.get("model_id")
                inputs = body.get("inputs")

                if not isinstance(model_id, str):
                    raise ValueError(
                        "A valid model_id is required."
                    )

                if not isinstance(inputs, dict):
                    raise ValueError(
                        "Model inputs must be an object."
                    )

                result = AI_REGISTRY.infer(
                    model_id,
                    inputs
                )

                self.send_json(result)

            except ValueError as error:

                self.send_json({
                    "error": str(error),
                    "source": "AI_INFERENCE_REJECTED"
                }, 400)

            except Exception as error:

                logger.exception("AI inference failed")

                self.send_json({
                    "error": str(error),
                    "source": "AI_INFERENCE_FAILED"
                }, 500)

            return

        # LFP SOC streaming endpoint.
        #
        # This endpoint accepts one engineered feature vector
        # per request. It does not calculate rolling statistics,
        # elapsed time or removed capacity from raw measurements.
        #
        # The caller must provide the complete seven-feature
        # contract defined by lfp_soc_metadata.json.
        if path in (
            "/api/soc/stream",
            "/api/ai/soc/stream"
        ):

            try:

                body = self.read_json()

                measurements = body.get("measurements")

                if not isinstance(measurements, dict):
                    raise ValueError(
                        "SOC measurements must be an object."
                    )

                # Accept either:
                # {"measurements": {feature: value, ...}}
                # or:
                # {"measurements": {"features": {feature: value, ...}}}
                inputs = measurements.get(
                    "features",
                    measurements
                )

                if not isinstance(inputs, dict):
                    raise ValueError(
                        "SOC features must be an object."
                    )

                result = AI_REGISTRY.infer(
                    "SOC-LFP-SEVILLE-ENSEMBLE",
                    inputs
                )

                result["streaming"] = True

                self.send_json(result)

            except ValueError as error:

                self.send_json({
                    "error": str(error),
                    "source": "SOC_INFERENCE_REJECTED",
                    "prediction": None,
                }, 400)

            except Exception as error:

                logger.exception("SOC inference failed")

                self.send_json({
                    "error": str(error),
                    "source": "SOC_INFERENCE_FAILED",
                    "prediction": None,
                }, 500)

            return

        self.send_json({
            "error": "Endpoint not found."
        }, 404)

    # --------------------------------------------------------
    # HEADERS AND LOGGING
    # --------------------------------------------------------

    def end_headers(self):

        self.send_header(
            "Cache-Control",
            "no-cache, no-store, must-revalidate"
        )

        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")

        super().end_headers()

    def log_message(self, format, *args):

        logger.info(
            "%s - %s",
            self.address_string(),
            format % args
        )


# ============================================================
# SERVER STARTUP
# ============================================================

class ThreadedHTTPServer(
    socketserver.ThreadingMixIn,
    http.server.HTTPServer
):

    allow_reuse_address = True
    daemon_threads = True


def run(port=PORT):

    server = ThreadedHTTPServer(
        ("127.0.0.1", port),
        BMSHandler
    )

    print("=" * 72)

    print(
        " INTELLIGENT 16S BMS - AI DIGITAL TWIN SERVER"
    )

    print("=" * 72)

    print(
        f" Dashboard: http://localhost:{port}/index.html"
    )

    print(
        f" Status:    http://localhost:{port}/api/status"
    )

    print(
        f" AI Models: http://localhost:{port}/api/ai/models"
    )

    print(
        f" AI Infer:  http://localhost:{port}/api/ai/infer"
    )

    print(
        f" SOC Stream: http://localhost:{port}/api/soc/stream"
    )

    print("-" * 72)

    print(
        f" Loaded AI models: {len(AI_REGISTRY.models)}"
    )

    for model in AI_REGISTRY.catalog():

        print(
            f" [{'AVAILABLE' if model['available'] else 'UNAVAILABLE'}] "
            f"{model['id']} "
            f"({model['quality']})"
        )

        if model.get("error"):
            print(f"   Error: {model['error']}")

    print("-" * 72)

    print(
        " AI predictions are research-only and cannot "
        "control battery protection."
    )

    print("=" * 72)

    try:

        server.serve_forever()

    except KeyboardInterrupt:

        print("\nShutting down BMS server.")

    finally:

        server.server_close()


if __name__ == "__main__":

    port = PORT

    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        port = int(sys.argv[1])

    run(port)
