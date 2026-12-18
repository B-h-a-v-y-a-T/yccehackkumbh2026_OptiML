"""Root test config (covers tests/ and the vendored stem_brain/ tests)."""

import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))


@pytest.fixture(autouse=True)
def _no_live_api(monkeypatch):
    """Tests never spend the (free-tier) Sarvam quota: config loads .env into
    os.environ, so without this the visual sidecar's Tier-2 card path would
    make real LLM calls from unit tests."""
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    yield
