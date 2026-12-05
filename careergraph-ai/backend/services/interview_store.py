"""Temporary interview sessions for the single-process development backend."""

from copy import deepcopy
from threading import Lock, RLock


INTERVIEW_SESSIONS = {}
_session_locks = {}
_store_lock = RLock()


def save_session(session):
    with _store_lock:
        session_id = session["session_id"]
        INTERVIEW_SESSIONS[session_id] = deepcopy(session)
        _session_locks.setdefault(session_id, Lock())


def get_session(session_id):
    with _store_lock:
        return deepcopy(INTERVIEW_SESSIONS.get(session_id))


def get_session_lock(session_id):
    with _store_lock:
        return _session_locks.get(session_id)


def clear_sessions():
    """Reset development memory when no interview requests are in flight."""
    with _store_lock:
        INTERVIEW_SESSIONS.clear()
        _session_locks.clear()
