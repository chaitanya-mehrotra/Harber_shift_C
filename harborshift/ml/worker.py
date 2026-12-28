"""Read model feature objects and return one prediction per input line."""
import json
import logging
import sys
from dataclasses import asdict

from .predict import load_model, predict_delay


def main():
    try:
        load_model()
        import pandas  # Warm the dataframe dependency before the first forecast.
    except Exception:
        logging.exception("ML unavailable at startup, will retry on demand")
    for line in sys.stdin:
        try:
            prediction = asdict(predict_delay(json.loads(line)))
            print(json.dumps(prediction, allow_nan=False), flush=True)
        except Exception:
            logging.exception("ML worker could not process request")
            print("null", flush=True)


if __name__ == "__main__":
    main()
