"""Shared headless Chrome CDP driver for conclave-edge browser E2E tests."""

from __future__ import annotations

import base64
import contextlib
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any, Self

import httpx
import pytest
import websockets.exceptions as ws_exc
import websockets.sync.client as ws_sync

WEB_DIST_INDEX = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"

_CHROME_CANDIDATES = (
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
)

_KEY_CODES: dict[str, tuple[str, int]] = {
    "Enter": ("Enter", 13),
    "Escape": ("Escape", 27),
    "Tab": ("Tab", 9),
    "Backspace": ("Backspace", 8),
    "ArrowDown": ("ArrowDown", 40),
    "ArrowUp": ("ArrowUp", 38),
    "ArrowLeft": ("ArrowLeft", 37),
    "ArrowRight": ("ArrowRight", 39),
    "Home": ("Home", 36),
    "End": ("End", 35),
}


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def find_chrome() -> str | None:
    for var in ("CONCLAVE_CHROME", "CONCLAVE_CHROME_BIN", "CHROME_BIN"):
        env_bin = os.environ.get(var)
        if env_bin and os.path.exists(env_bin):
            return env_bin
    for path in _CHROME_CANDIDATES:
        if os.path.exists(path):
            return path
    for name in ("google-chrome", "chromium", "chromium-browser"):
        found = shutil.which(name)
        if found:
            return found
    return None


def require_chrome(*, need_dist: bool = True) -> str:
    chrome = find_chrome()
    if not chrome or (need_dist and not WEB_DIST_INDEX.exists()):
        pytest.skip("Headless Chrome binary or built web/dist/browser not available")
    return chrome


class ChromeSession:
    """Managed headless Chrome + persistent CDP WebSocket session with clean teardown."""

    def __init__(
        self,
        url: str = "about:blank",
        *,
        width: int = 1280,
        height: int = 900,
        mobile: bool = False,
        extra_args: Sequence[str] = (),
        need_dist: bool = True,
        ready_timeout: float = 15.0,
    ) -> None:
        self._chrome = require_chrome(need_dist=need_dist)
        self._initial_url = url
        self._width = width
        self._height = height
        self._mobile = mobile
        self._extra_args = tuple(extra_args)
        self._ready_timeout = ready_timeout
        self._proc: subprocess.Popen | None = None
        self._user_dir: str | None = None
        self._ws_cm: Any = None
        self._ws: Any = None
        self._seq = 0
        self._page_errors: list[str] = []
        self.ws_url: str = ""

    def __enter__(self) -> Self:
        port = free_port()
        try:
            self._user_dir = tempfile.mkdtemp(prefix="conclave-chrome-")
            self._proc = subprocess.Popen(
                [
                    self._chrome,
                    "--headless=new",
                    "--enable-unsafe-swiftshader",
                    "--no-sandbox",
                    "--disable-gpu",
                    f"--window-size={self._width},{self._height}",
                    f"--remote-debugging-port={port}",
                    f"--user-data-dir={self._user_dir}",
                    *self._extra_args,
                    self._initial_url,
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            deadline = time.monotonic() + self._ready_timeout
            while time.monotonic() < deadline:
                for endpoint in ("/json/list", "/json"):
                    try:
                        tabs = httpx.get(f"http://127.0.0.1:{port}{endpoint}", timeout=1.5).json()
                        page = next(
                            (t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")),
                            None,
                        )
                        if page:
                            self.ws_url = page["webSocketDebuggerUrl"]
                            break
                    except (httpx.HTTPError, OSError, ValueError):
                        pass
                if self.ws_url:
                    break
                time.sleep(0.15)
            assert self.ws_url, "Chrome CDP endpoint did not become ready"
            self._ws_cm = ws_sync.connect(
                self.ws_url, open_timeout=10, close_timeout=2, max_size=32 * 1024 * 1024
            )
            self._ws = self._ws_cm.__enter__()
            self.cdp("Page.enable")
            self.cdp("Runtime.enable")
            if self._mobile:
                self.set_viewport(self._width, self._height, mobile=True)
        except BaseException:
            self.close()
            raise
        return self

    def close(self) -> None:
        try:
            if self._ws_cm is not None:
                with contextlib.suppress(OSError, RuntimeError, TimeoutError, ws_exc.WebSocketException):
                    self._ws_cm.__exit__(None, None, None)
                self._ws_cm = None
                self._ws = None
        finally:
            try:
                if self._proc is not None:
                    self._proc.terminate()
                    try:
                        self._proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        self._proc.kill()
                        with contextlib.suppress(subprocess.TimeoutExpired):
                            self._proc.wait(timeout=2)
                    self._proc = None
            finally:
                if self._user_dir:
                    shutil.rmtree(self._user_dir, ignore_errors=True)
                    self._user_dir = None

    def __exit__(self, *_exc: object) -> None:
        self.close()

    def cdp(
        self, method: str, params: dict[str, Any] | None = None, *, timeout: float = 15.0
    ) -> dict[str, Any]:
        assert self._ws is not None, "ChromeSession is not open"
        self._seq += 1
        req_id = self._seq
        self._ws.send(json.dumps({"id": req_id, "method": method, "params": params or {}}))
        deadline = time.monotonic() + timeout
        while True:
            rem = deadline - time.monotonic()
            if rem <= 0:
                raise TimeoutError(f"CDP {method} timed out after {timeout}s")
            msg = json.loads(self._ws.recv(timeout=rem))
            if msg.get("method") == "Runtime.exceptionThrown":
                details = (msg.get("params") or {}).get("exceptionDetails") or {}
                desc = (
                    (details.get("exception") or {}).get("description") or details.get("text") or str(details)
                )
                self._page_errors.append(desc)
                continue
            if msg.get("id") == req_id:
                if "error" in msg:
                    raise RuntimeError(f"CDP {method} failed: {msg['error']}")
                return msg.get("result") or {}

    def eval(self, expr: str, *, await_promise: bool = True, timeout: float = 15.0) -> Any:
        res = self.cdp(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": await_promise},
            timeout=timeout,
        )
        if "exceptionDetails" in res:
            details = res["exceptionDetails"]
            desc = (details.get("exception") or {}).get("description") or details.get("text") or str(details)
            raise RuntimeError(f"JS error: {desc}")
        return (res.get("result") or {}).get("value")

    def wait_for(
        self,
        predicate_js: str,
        *,
        timeout: float = 10.0,
        interval: float = 0.1,
        desc: str = "",
    ) -> Any:
        deadline = time.monotonic() + timeout
        last_err: Exception | None = None
        while time.monotonic() < deadline:
            try:
                val = self.eval(predicate_js)
                if val:
                    return val
            except RuntimeError as exc:
                last_err = exc
            time.sleep(interval)
        try:
            href = self.eval("window.location.href")
            body = self.eval("document.body?.innerText?.slice(0, 400)") or ""
        except (OSError, RuntimeError, TimeoutError, ValueError, ws_exc.WebSocketException):
            href, body = "?", ""
        label = desc or predicate_js
        extra = f", last_err={last_err}" if last_err else ""
        if self._page_errors:
            extra += f", page_errors={self._page_errors[-3:]!r}"
        raise AssertionError(f"Timed out waiting for: {label} (url={href}{extra}, body={body!r})")

    @staticmethod
    def wait_until(
        fn: Callable[[], Any],
        *,
        timeout: float = 10.0,
        interval: float = 0.1,
        msg: str | Callable[[], str] = "condition not met",
    ) -> Any:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            val = fn()
            if val:
                return val
            time.sleep(interval)
        detail = msg() if callable(msg) else msg
        raise AssertionError(f"Timed out waiting for: {detail}")

    def goto(self, url: str) -> None:
        self.cdp("Page.navigate", {"url": url})

    def set_viewport(self, width: int, height: int, *, mobile: bool = False, scale: float = 1.0) -> None:
        self.cdp(
            "Emulation.setDeviceMetricsOverride",
            {"width": width, "height": height, "deviceScaleFactor": scale, "mobile": mobile},
        )

    def click(self, selector: str) -> None:
        ok = self.eval(
            f"""(() => {{
              const el = document.querySelector({json.dumps(selector)});
              if (!el) return false;
              el.click();
              return true;
            }})()"""
        )
        assert ok, f"Element not found for click: {selector}"

    def click_text(self, selector: str, text: str, *, exact: bool = False) -> None:
        match = "el.textContent?.trim() === t" if exact else "(el.textContent || '').includes(t)"
        ok = self.eval(
            f"""(() => {{
              const t = {json.dumps(text)};
              const el = [...document.querySelectorAll({json.dumps(selector)})].find(el => {match});
              if (!el) return false;
              el.click();
              return true;
            }})()"""
        )
        assert ok, f"No element matching {selector!r} with text {text!r}"

    def set_value(self, selector: str, value: str) -> None:
        ok = self.eval(
            f"""(() => {{
              const el = document.querySelector({json.dumps(selector)});
              if (!el) return false;
              const proto = el.tagName === 'TEXTAREA'
                ? HTMLTextAreaElement.prototype
                : el.tagName === 'SELECT'
                  ? HTMLSelectElement.prototype
                  : HTMLInputElement.prototype;
              const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
              el.focus();
              if (setter) setter.call(el, {json.dumps(value)});
              else el.value = {json.dumps(value)};
              el.dispatchEvent(new Event('input', {{ bubbles: true }}));
              el.dispatchEvent(new Event('change', {{ bubbles: true }}));
              return true;
            }})()"""
        )
        assert ok, f"Element not found for set_value: {selector}"

    def sign_in_dev(
        self, user: str, *, url: str | None = None, theme: str = "light", by_storage: bool = False
    ) -> None:
        if by_storage:
            self.wait_for(
                "Boolean(document.querySelector('[data-testid=\"conclave-sign-in\"]'))", timeout=10.0
            )
            nav = f"window.location.href = {json.dumps(url)};" if url else "window.location.reload();"
            self.eval(
                f"""(() => {{
                  localStorage.setItem('conclave.user', {json.dumps(user)});
                  localStorage.setItem('conclave.theme', {json.dumps(theme)});
                  {nav}
                  return true;
                }})()"""
            )
            return
        self.wait_for(
            f"Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === {json.dumps(user)})"
            ' || Boolean(document.querySelector(\'[data-testid="conclave-sign-in"] input[aria-label="Person id"]\'))',
            timeout=10.0,
        )
        has_chip = self.eval(
            f"Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === {json.dumps(user)})"
        )
        if has_chip:
            self.click_text("button.chip", user, exact=True)
        else:
            self.set_value('[data-testid="conclave-sign-in"] input[aria-label="Person id"]', user)
            self.click('[data-testid="conclave-sign-in"] form button[type="submit"]')

    def key(self, key: str, *, code: str | None = None, modifiers: int = 0, text: str | None = None) -> None:
        default_code, vk = _KEY_CODES.get(
            key, (f"Key{key.upper()}" if len(key) == 1 else key, ord(key.upper()) if len(key) == 1 else 0)
        )
        payload: dict[str, Any] = {
            "key": key,
            "code": code or default_code,
            "windowsVirtualKeyCode": vk,
            "modifiers": modifiers,
        }
        if text is not None:
            payload["text"] = text
        elif len(key) == 1 and modifiers == 0:
            payload["text"] = key
        self.cdp("Input.dispatchKeyEvent", {"type": "rawKeyDown", **payload})
        if "text" in payload and len(payload["text"]) == 1:
            self.cdp("Input.dispatchKeyEvent", {"type": "char", **payload})
        self.cdp("Input.dispatchKeyEvent", {"type": "keyUp", **payload})

    def mouse(
        self,
        event_type: str,
        x: float,
        y: float,
        *,
        button: str = "left",
        buttons: int = 1,
        click_count: int = 1,
    ) -> None:
        self.cdp(
            "Input.dispatchMouseEvent",
            {
                "type": event_type,
                "x": x,
                "y": y,
                "button": button,
                "buttons": buttons,
                "clickCount": click_count,
            },
        )

    def drag(self, x0: float, y0: float, x1: float, y1: float, *, steps: int = 6) -> None:
        self.mouse("mouseMoved", x0, y0, button="none", buttons=0, click_count=0)
        self.mouse("mousePressed", x0, y0, button="left", buttons=1, click_count=1)
        for i in range(1, steps + 1):
            frac = i / steps
            self.mouse(
                "mouseMoved",
                x0 + (x1 - x0) * frac,
                y0 + (y1 - y0) * frac,
                button="left",
                buttons=1,
                click_count=0,
            )
        self.mouse("mouseReleased", x1, y1, button="left", buttons=0, click_count=1)

    def screenshot(
        self,
        path: Path | None,
        *,
        width: int | None = None,
        height: int | None = None,
        scroll_y: int = 0,
        full_page: bool = False,
    ) -> None:
        if path is None:
            return
        if width and height:
            self.set_viewport(width, height, mobile=width <= 500)
            time.sleep(0.15)
        if scroll_y:
            self.eval(
                f"document.querySelector('.sc-page, .page-view, .feed')?.scrollTo(0, {int(scroll_y)}); window.scrollTo(0, {int(scroll_y)}); true"
            )
            time.sleep(0.1)
        params: dict[str, Any] = {"format": "png"}
        if full_page:
            params["captureBeyondViewport"] = True
        raw = self.cdp("Page.captureScreenshot", params).get("data", "")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(base64.b64decode(raw))

    def overflow_px(self) -> float:
        return float(
            self.eval(
                "Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)"
            )
            or 0
        )
