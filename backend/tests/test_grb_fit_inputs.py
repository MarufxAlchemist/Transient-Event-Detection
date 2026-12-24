"""The fit worker refuses events it cannot honestly fit. No pipeline needed."""

from pathlib import Path
import sys

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from grb_fit_worker.pipeline_runner import (  # noqa: E402
    FitInputError,
    require_position_and_time,
    resolve_window,
)

EVENT = {"event_id": "GRB1", "ra": 44.5, "dec": -8.9, "utc": "2019-08-29T19:55:53.13", "t90": None}


def test_real_position_is_accepted():
    require_position_and_time(EVENT)


@pytest.mark.parametrize("over", [{"ra": None}, {"dec": None}, {"utc": None}])
def test_missing_input_is_refused(over):
    with pytest.raises(FitInputError):
        require_position_and_time({**EVENT, **over})


def test_zero_zero_placeholder_is_refused():
    with pytest.raises(FitInputError, match="placeholder"):
        require_position_and_time({**EVENT, "ra": 0.0, "dec": 0.0})


@pytest.mark.parametrize("over", [{"ra": 0.0}, {"dec": 0.0}])
def test_one_zero_coordinate_is_a_real_position(over):
    require_position_and_time({**EVENT, **over})


def test_no_window_is_invented():
    with pytest.raises(FitInputError, match="refusing to invent"):
        resolve_window({"t1": None, "t2": None}, EVENT)
