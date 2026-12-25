"""ResponsiveTransport: the window keeps processing events while a request waits."""

import os
import sys
import threading
import time
import unittest

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

try:
    from clubdesk import qtcompat  # noqa: F401
    from clubdesk.api import ApiClient, ApiError, ConnectionFailed, Response
    from clubdesk.responsive import ResponsiveTransport, make_responsive
    from PySide6.QtCore import QTimer
    from PySide6.QtWidgets import QApplication
except ImportError as error:  # no Qt binding or its system libraries
    ResponsiveTransport = None
    SKIP = str(error)
else:
    SKIP = ""


class SlowTransport:
    """Answers after a delay and records which thread sent each request."""

    def __init__(self, delay=0.3, status=200, text='{"ok": true}', fail=None):
        self.delay, self.status, self.text, self.fail = delay, status, text, fail
        self.threads = []

    def send(self, method, url, headers, body, timeout):
        self.threads.append(threading.current_thread())
        time.sleep(self.delay)
        if self.fail:
            raise self.fail
        return Response(self.status, {}, self.text)


@unittest.skipIf(ResponsiveTransport is None, f"Qt unavailable: {SKIP}")
class ResponsiveTransportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication.instance() or QApplication(["test"])

    def test_timers_keep_running_while_waiting(self):
        inner = SlowTransport(delay=0.4)
        client = ApiClient("http://127.0.0.1:8787", ResponsiveTransport(inner))
        ticks = []
        timer = QTimer()
        timer.setInterval(20)
        timer.timeout.connect(lambda: ticks.append(1))
        timer.start()
        try:
            self.assertEqual(client.get("/api/ping"), {"ok": True})
        finally:
            timer.stop()
        self.assertGreater(len(ticks), 3, "the UI thread was blocked during the request")
        self.assertIsNot(inner.threads[0], threading.main_thread())

    def test_errors_reach_the_caller(self):
        client = ApiClient("http://127.0.0.1:8787",
                           ResponsiveTransport(SlowTransport(delay=0.05, fail=ConnectionFailed("refused"))))
        with self.assertRaises(ApiError) as caught:
            client.get("/api/ping")
        self.assertIn("refused", str(caught.exception))

    def test_server_errors_keep_their_status(self):
        client = ApiClient("http://127.0.0.1:8787",
                           ResponsiveTransport(SlowTransport(delay=0.05, status=401, text='{"error": "x"}')))
        with self.assertRaises(ApiError) as caught:
            client.get("/api/ping")
        self.assertEqual(caught.exception.status, 401)

    def test_worker_threads_send_directly(self):
        inner = SlowTransport(delay=0)
        transport = ResponsiveTransport(inner)
        worker = threading.Thread(target=lambda: transport.send("GET", "http://x/", {}, None, 5))
        worker.start()
        worker.join()
        self.assertIs(inner.threads[0], worker)

    def test_nested_requests_from_a_timer(self):
        inner = SlowTransport(delay=0.2)
        transport = ResponsiveTransport(inner)
        results = []
        QTimer.singleShot(20, lambda: results.append(transport.send("GET", "http://x/inner", {}, None, 5)))
        outer = transport.send("GET", "http://x/outer", {}, None, 5)
        self.assertEqual(outer.status, 200)
        self.assertEqual(len(results), 1)

    def test_make_responsive_wraps_auto_login_clients_once(self):
        client = ApiClient("http://127.0.0.1:8787")  # what auto login builds
        make_responsive(client)
        self.assertIsInstance(client.transport, ResponsiveTransport)
        wrapped = client.transport
        make_responsive(client)
        self.assertIs(client.transport, wrapped)

    def test_main_window_wraps_its_client(self):
        import inspect
        from clubdesk import mainwindow
        self.assertIn("make_responsive(api)", inspect.getsource(mainwindow.MainWindow.__init__))


if __name__ == "__main__":
    unittest.main()
