from __future__ import annotations

import ipaddress
import os
import socket
from urllib.parse import urlparse

_TEAMS_SERVICE_HOSTS = frozenset(
    {
        "smba.trafficmanager.net",
        "smba.infra.gcc.teams.microsoft.com",
        "smba.infra.gov.teams.microsoft.us",
        "smba.infra.dod.teams.microsoft.us",
    }
)


_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def _extra_service_hosts() -> set[str]:
    return {
        h.strip().lower().rstrip(".")
        for h in os.environ.get("CONCLAVE_TEAMS_ALLOWED_SERVICE_HOSTS", "").split(",")
        if h.strip()
    }


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return ip.is_global and not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _resolve_pinned_public_ip(hostname: str, port: int = 443) -> str:
    """Resolve hostname and require every address to be globally routable (DNS rebinding guard)."""
    infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    addrs = sorted({info[4][0] for info in infos})
    if not addrs:
        raise ValueError("DNS resolution returned no addresses")
    for addr in addrs:
        if not _is_public_ip(addr):
            raise ValueError(f"resolved non-public IP {addr}")
    return addrs[0]


def _normalize_service_url(url: str) -> str:
    u = urlparse(url.strip())
    host = (u.hostname or "").lower().rstrip(".")
    port = (
        f":{u.port}"
        if u.port and not ((u.scheme == "https" and u.port == 443) or (u.scheme == "http" and u.port == 80))
        else ""
    )
    path = u.path.rstrip("/")
    return f"{u.scheme.lower()}://{host}{port}{path}"


def service_url_ok(url: str) -> bool:
    cleaned = (url or "").strip()
    if not cleaned or any(ord(c) < 32 or c.isspace() for c in cleaned):
        return False
    try:
        u = urlparse(cleaned)
        port = u.port
    except ValueError:
        return False
    if u.username or u.password or not u.hostname or u.query or u.fragment:
        return False
    host = u.hostname.lower().rstrip(".")
    if host in _extra_service_hosts():
        if host in _LOOPBACK_HOSTS:
            return u.scheme in ("http", "https")
        return u.scheme == "https" and port in (None, 443)
    return u.scheme == "https" and port in (None, 443) and host in _TEAMS_SERVICE_HOSTS
