"""Single-profile, in-memory storage for the local CareerGraph MVP."""

from copy import deepcopy
from threading import RLock


latest_profile = None
_profile_revision = 0
_lock = RLock()


def save_profile(profile):
    global latest_profile, _profile_revision
    with _lock:
        latest_profile = deepcopy(profile)
        _profile_revision += 1


def get_profile():
    with _lock:
        return deepcopy(latest_profile)


def get_profile_snapshot():
    """Return the profile and its revision together for evidence association."""
    with _lock:
        return deepcopy(latest_profile), _profile_revision
