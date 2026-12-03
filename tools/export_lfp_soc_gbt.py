"""Export the locally generated LFP SOC GBT pickle as portable runtime JSON.

Only run this on a trusted model produced by the project training pipeline;
loading a pickle can execute arbitrary code.
"""

from __future__ import annotations

import json
import pickle
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = ROOT / "models" / "ai"


def export_gbt_model() -> Path:
    source_path = MODEL_DIR / "lfp_soc_gbt_model.pkl"
    output_path = MODEL_DIR / "lfp_soc_gbt_model.json"
    metadata_path = MODEL_DIR / "lfp_soc_metadata.json"

    with source_path.open("rb") as file:
        bundle = pickle.load(file)
    if not isinstance(bundle, dict) or bundle.get("chemistry") != "LFP":
        raise ValueError("Expected a trusted LFP SOC GBT model package.")

    model = bundle["model"]
    features = bundle["features"]
    if not features or model.estimators_.shape[1] != 1:
        raise ValueError("Expected a single-output GBT model with defined features.")

    from sklearn.tree import _tree

    trees = []
    for estimator in model.estimators_.ravel():
        tree = estimator.tree_
        children, feature_indices, cut_points, node_means = [], [], [], []
        for index in range(tree.node_count):
            left = int(tree.children_left[index])
            right = int(tree.children_right[index])
            if left == _tree.TREE_LEAF:
                children.append([0, 0])
                feature_indices.append(0)
                cut_points.append(0.0)
            else:
                children.append([left + 1, right + 1])
                feature_indices.append(int(tree.feature[index]) + 1)
                cut_points.append(float(tree.threshold[index]))
            node_means.append(float(tree.value[index, 0, 0]))
        trees.append({
            "children": children,
            "cut_predictor_index": feature_indices,
            "cut_point": cut_points,
            "node_mean": node_means,
        })

    portable_model = {
        "format_version": 1,
        "model_type": "gradient_boosting_regressor",
        "features": features,
        "initial_prediction": float(model.init_.constant_[0, 0]),
        "learning_rate": float(model.learning_rate),
        "trees": trees,
    }
    with output_path.open("w", encoding="utf-8") as file:
        json.dump(portable_model, file, separators=(",", ":"))

    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    metadata["gbt_model_file"] = output_path.name
    metadata_path.write_text(
        json.dumps(metadata, indent=2) + "\n",
        encoding="utf-8",
    )
    return output_path


if __name__ == "__main__":
    print(f"Exported portable GBT model to {export_gbt_model()}")
