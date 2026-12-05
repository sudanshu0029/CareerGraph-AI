"""Latest successful GitHub verification for one in-memory resume analysis."""

from copy import deepcopy
from threading import RLock

from services.profile_store import get_profile_snapshot


latest_github_verification = None
_profile_revision = None
_lock = RLock()


def save_github_verification(result, *, profile_revision=None):
    """Reject a result if the analyzed resume changed while GitHub was running."""
    global latest_github_verification, _profile_revision
    with _lock:
        _, current_revision = get_profile_snapshot()
        if profile_revision is not None and profile_revision != current_revision:
            return False
        latest_github_verification = deepcopy(result)
        _profile_revision = current_revision
        return True


def get_github_verification(*, profile_revision=None):
    with _lock:
        if profile_revision is None:
            _, profile_revision = get_profile_snapshot()
        if profile_revision != _profile_revision:
            return None
        return deepcopy(latest_github_verification)
