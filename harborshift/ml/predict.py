"""Validate inputs and use a saved synthetic model or the offline rule."""

from dataclasses import dataclass
from functools import lru_cache
from math import isfinite
from pathlib import Path
from hashlib import sha256
from io import BytesIO
import json
import logging

ROOT = Path(__file__).resolve().parents[2]
MODEL_PATH = ROOT / "artifacts" / "delay_model.joblib"
CATEGORICAL = ("port_id", "event_type")
NUMERIC = (
    "expected_duration_days", "severity_1_to_5", "congestion_0_to_5",
    "planned_transit_days", "schedule_buffer_days",
)
FEATURES = (*CATEGORICAL, *NUMERIC)
MODEL_VERSION = "synthetic-delay-v1"


@dataclass(frozen=True)
class DelayPrediction:
    days: float
    version: str
    source: str


@lru_cache(maxsize=4)
def _load(path: Path, modified_ns: int, report_ns: int):
    import joblib
    report = json.loads(path.with_name("delay_evaluation.json").read_text(encoding="utf-8"))
    model = path.read_bytes()
    if sha256(model).hexdigest() != report["model_sha256"]:
        raise ValueError("Model SHA-256 differs from delay_evaluation.json")
    return joblib.load(BytesIO(model))


def load_model(path: Path = MODEL_PATH):
    report = path.with_name("delay_evaluation.json")
    return _load(path, path.stat().st_mtime_ns, report.stat().st_mtime_ns)


def predict_delay(features: dict, model_path: Path = MODEL_PATH) -> DelayPrediction:
    missing = set(FEATURES) - features.keys()
    if missing:
        raise ValueError("Missing prediction fields: " + ", ".join(sorted(missing)))
    for field in CATEGORICAL:
        if not isinstance(features[field], str) or not features[field].strip():
            raise ValueError(f"{field} must be a nonempty string")
    for field in NUMERIC:
        value = features[field]
        cap = 5 if field in {"severity_1_to_5", "congestion_0_to_5"} else None
        if type(value) is not int or value < 0 or (cap is not None and value > cap):
            raise ValueError(f"{field} must be a nonnegative integer within its supported range")

    try:
        saved = load_model(model_path)
        if tuple(saved["features"]) != FEATURES:
            raise ValueError("Model features differ from the expected inputs")
        import pandas as pd
        prediction = float(saved["pipeline"].predict(pd.DataFrame([features], columns=list(FEATURES)))[0])
        if not isfinite(prediction):
            raise ValueError("Non-finite delay prediction")
        return DelayPrediction(max(0.0, prediction), saved["version"], "synthetic_model")
    except Exception:
        logging.exception("ML unavailable for %s", model_path)
    severity = features["severity_1_to_5"]
    days = min(features["expected_duration_days"], (severity + 1) // 2)
    return DelayPrediction(float(days), "rule-v1", "rule_fallback")
