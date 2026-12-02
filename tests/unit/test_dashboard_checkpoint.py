import pytest

from dashboard.server import load_checkpoint, save_checkpoint


def valid_checkpoint():
    return {
        "version": 4,
        "simulationTime": 60,
        "packSOC": 0.78,
        "packSOH": 97.8,
        "totalDischargedAh": 1.0,
        "totalChargedAh": 0.0,
        "dischargeEnergyWh": 50.0,
        "chargeEnergyWh": 0.0,
        "equivalentFullCycles": 0.005,
        "cells": [{"index": 1, "soc": 0.78}],
    }


def test_checkpoint_is_saved_and_restored_from_json_file(tmp_path):
    checkpoint_file = tmp_path / "battery_checkpoint.json"
    checkpoint = valid_checkpoint()
    checkpoint["demoConfig"] = {
        "vehicleModules": 10,
        "consumptionWhPerKm": 150,
        "durationMinutes": 5,
    }

    save_checkpoint(checkpoint, checkpoint_file)

    assert load_checkpoint(checkpoint_file) == checkpoint
    assert not checkpoint_file.with_suffix(".json.tmp").exists()
    assert not list(tmp_path.glob("battery_checkpoint.json.*.tmp"))


def test_checkpoint_rejects_non_finite_model_state(tmp_path):
    checkpoint = valid_checkpoint()
    checkpoint["packSOC"] = float("nan")

    with pytest.raises(ValueError, match="packSOC"):
        save_checkpoint(checkpoint, tmp_path / "battery_checkpoint.json")


def test_checkpoint_rejects_invalid_vehicle_range_assumptions(tmp_path):
    checkpoint = valid_checkpoint()
    checkpoint["demoConfig"] = {
        "vehicleModules": 11,
        "consumptionWhPerKm": 150,
        "durationMinutes": 5,
    }

    with pytest.raises(ValueError, match="Vehicle module count"):
        save_checkpoint(checkpoint, tmp_path / "battery_checkpoint.json")
