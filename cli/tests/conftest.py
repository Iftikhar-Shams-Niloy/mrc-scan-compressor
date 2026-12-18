import shutil
import sys
from pathlib import Path

import pytest

CLI = Path(__file__).resolve().parent.parent
ROOT = CLI.parent
FIXTURES = ROOT / "tests" / "fixtures"

sys.path.insert(0, str(CLI))        # tests work with or without "pip install ./cli"


@pytest.fixture
def scans(tmp_path):
    """A throw-away copy of the synthetic fixtures (never touch the originals)."""
    for f in FIXTURES.iterdir():
        if f.suffix.lower() in (".jpg", ".png"):
            shutil.copy2(f, tmp_path / f.name)
    return tmp_path
