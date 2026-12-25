"""Settings for the RHB Bank connection (adapted from Desktop/AD/rhb-aggregator/aggregator/config.py).

Bank data Kira keeps for the connection (the learned route, debug dumps) lives in %LOCALAPPDATA%\\Kira\\banks,
outside the OneDrive-synced Desktop. The RHB username and password live only in Windows Credential Manager.
"""
import os
from pathlib import Path

_LOCAL = Path(os.environ.get("LOCALAPPDATA", str(Path.home())))

DATA_DIR = Path(os.environ.get("KIRA_BANK_DATA") or _LOCAL / "Kira" / "banks")
ROUTES_FILE = DATA_DIR / "rhb_routes.json"
DEBUG_DIR = DATA_DIR / "rhb_debug"
# A route already taught in the RHB aggregator is reused, so the first connection needs no teaching.
AGGREGATOR_ROUTES = Path(os.environ.get("KIRA_RHB_AGGREGATOR_ROUTES") or _LOCAL / "RHBAggregator" / "routes.json")

LOGIN_URL = os.environ.get("KIRA_RHB_LOGIN_URL", "https://onlinebanking.rhbgroup.com/my/login")
# "Forgot your sign-in?" opens RHB's own sign-in page, which has the bank's recovery links.
FORGOT_URL = LOGIN_URL
KEYRING_SERVICE = os.environ.get("KIRA_RHB_KEYRING", "kira-rhb")

# Browser used for the sign-in: Playwright's Chromium unless KIRA_RHB_BROWSER names an installed channel (msedge, chrome).
BROWSER_CHANNEL = os.environ.get("KIRA_RHB_BROWSER", "").strip() or None
# The window is always shown so you can watch it; only Kira's own tests run it hidden (against a fake bank page).
HEADLESS = os.environ.get("KIRA_RHB_HEADLESS") == "1"

APPROVAL_WAIT_SECONDS = int(os.environ.get("KIRA_RHB_APPROVAL_WAIT", "300"))  # sign-in + Secure Plus approval
STEP_WAIT_SECONDS = 30
TABLE_WAIT_SECONDS = int(os.environ.get("KIRA_RHB_TABLE_WAIT", "20"))
MAX_PAGES = 100


def debug_mode() -> bool:
    return os.environ.get("KIRA_RHB_DEBUG") == "1"


def data_dir() -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    return DATA_DIR
