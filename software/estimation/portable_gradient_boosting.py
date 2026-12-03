"""Inference for exported single-output gradient-boosting tree ensembles."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Sequence


class PortableGradientBoosting:
    def __init__(self, path: Path) -> None:
        with Path(path).open(encoding="utf-8") as file:
            model = json.load(file)
        if model.get("format_version") != 1:
            raise ValueError(f"Unsupported gradient-boosting JSON format in {path}")

        self.features = model["features"]
        self.trees = model["trees"]
        self.initial_prediction = float(model["initial_prediction"])
        self.learning_rate = float(model["learning_rate"])
        if (
            not self.features
            or not self.trees
            or len(set(self.features)) != len(self.features)
            or not math.isfinite(self.initial_prediction)
            or not math.isfinite(self.learning_rate)
            or self.learning_rate <= 0
        ):
            raise ValueError(f"Invalid gradient-boosting model in {path}")

    @staticmethod
    def _predict_tree(tree: dict, features: Sequence[float]) -> float:
        children = tree["children"]
        feature_indices = tree["cut_predictor_index"]
        cut_points = tree["cut_point"]
        node_means = tree["node_mean"]
        node = 0

        while True:
            if not 0 <= node < len(node_means):
                raise ValueError("Invalid gradient-boosting tree child index.")
            left, right = children[node]
            if left == 0 and right == 0:
                return float(node_means[node])

            feature_index = feature_indices[node] - 1
            if not 0 <= feature_index < len(features):
                raise ValueError("Invalid gradient-boosting tree feature index.")
            node = (left if features[feature_index] < cut_points[node] else right) - 1

    def predict(self, features: Sequence[float]) -> float:
        values = [float(value) for value in features]
        if len(values) != len(self.features) or not all(
            math.isfinite(value) for value in values
        ):
            raise ValueError("Gradient-boosting inputs must be finite and match its features.")

        prediction = self.initial_prediction + self.learning_rate * sum(
            self._predict_tree(tree, values) for tree in self.trees
        )
        if not math.isfinite(prediction):
            raise ValueError("Gradient-boosting model produced a non-finite prediction.")
        return prediction
