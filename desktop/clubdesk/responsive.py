"""Keeps the window responsive while it waits for the website.

Most pages call the API straight from the UI thread (refresh(), saving a dialog, AI
buttons). With a plain blocking HTTP call the window stops repainting until the
server answers, and Windows greys it out as "Not Responding" after a few seconds, which is
worst for the AI features (up to a minute).

ResponsiveTransport wraps the real transport. Called on the UI thread, it sends the
request on a worker thread and runs a local Qt event loop until the answer arrives,
so the window keeps repainting, timers keep running and Windows sees the program as
alive. Mouse, keyboard, wheel and touch input is held back until the call returns and
delivered afterwards, as before. Other events still run during the wait: timers and
background() callbacks, tray-icon clicks, the single-instance socket and window-system
close requests, so code they trigger can start while a call is still waiting.
Called from any other thread (background()), it simply sends the request there.
"""

from __future__ import annotations

import threading

from PySide6.QtCore import QCoreApplication, QEventLoop, QObject, Qt, QThread, Signal


def _exclude_user_input():
    flags = getattr(QEventLoop, "ProcessEventsFlag", None)
    flag = getattr(flags, "ExcludeUserInputEvents", None) if flags is not None else None
    return flag if flag is not None else QEventLoop.ExcludeUserInputEvents


class _Finished(QObject):
    finished = Signal()


class ResponsiveTransport:
    """Same interface as api.UrllibTransport: send(method, url, headers, body, timeout)."""

    def __init__(self, inner):
        self.inner = inner

    def send(self, method, url, headers, body, timeout):
        app = QCoreApplication.instance()
        if app is None or QThread.currentThread() is not app.thread():
            return self.inner.send(method, url, headers, body, timeout)

        outcome: dict = {}
        signal = _Finished()
        loop = QEventLoop()
        # Queued: the worker thread only posts an event; the quit runs on the UI thread,
        # also when the answer arrives before loop.exec() has started.
        signal.finished.connect(loop.quit, Qt.QueuedConnection)

        def work() -> None:
            try:
                outcome["value"] = self.inner.send(method, url, headers, body, timeout)
            except BaseException as error:  # noqa: BLE001 - re-raised on the UI thread
                outcome["error"] = error
            finally:
                signal.finished.emit()

        worker = threading.Thread(target=work, name="ClubDesk-request", daemon=True)
        worker.start()
        loop.exec(_exclude_user_input())
        worker.join()
        if "error" in outcome:
            raise outcome["error"]
        return outcome["value"]


def make_responsive(api):
    """Wraps api.transport once, whichever way the client was made (login, auto login)."""
    if not isinstance(api.transport, ResponsiveTransport):
        api.transport = ResponsiveTransport(api.transport)
    return api
