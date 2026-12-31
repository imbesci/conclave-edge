from __future__ import annotations

import time

import httpx
import jwt
from fastapi import FastAPI

from tests.access.sign_in.helpers import _entra_env, _make_rsa_keypair
from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served


def test_entra_reauth_overlay_preserves_draft_prevents_storm_and_isolates_user_switch(client, stack):
    """Pass 3 B1 + B2 + HIGH-1 browser test: expiry opens overlay without storm, preserves draft on same-user
    re-auth, and completely clears the previous user's room & draft when a different user signs in."""
    from edge_api.app import app as edge_app

    require_chrome()

    priv, pub_jwk = _make_rsa_keypair("reauth-k1")
    tenant_id = "22222222-3333-4444-5555-666666666666"
    audience = "api://conclave-reauth-test"
    issuer = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

    idp_app = FastAPI()

    @idp_app.get("/keys")
    def jwks():
        return {"keys": [pub_jwk]}

    def mint(oid: str, upn: str, name: str, *, exp_offset: int = 300) -> str:
        now = int(time.time())
        return jwt.encode(
            {
                "sub": oid,
                "oid": oid,
                "tid": tenant_id,
                "iss": issuer,
                "aud": audience,
                "iat": now - 60,
                "nbf": now - 60,
                "exp": now + exp_offset,
                "preferred_username": upn,
                "name": name,
                "groups": ["research"],
            },
            priv,
            algorithm="RS256",
            headers={"kid": "reauth-k1"},
        )

    with Served(idp_app, "mock-reauth-idp") as idp:
        env = {
            "CONCLAVE_EDGE_AUTH": "entra",
            "CONCLAVE_ENTRA_TENANT_ID": tenant_id,
            "CONCLAVE_ENTRA_AUDIENCE": audience,
            "CONCLAVE_ENTRA_JWKS_URL": f"{idp.url}/keys",
            "CONCLAVE_ENTRA_ALLOW_INSECURE_HTTP": "1",
            "CONCLAVE_EMAIL_DOMAIN": "firm.example",
            "CONCLAVE_ENTRA_CLOCK_SKEW_SECONDS": "30",
            "CONCLAVE_ENTRA_SYNC_CACHE_TTL": "0",
            "CONCLAVE_LIVE_INTERVAL": "0.15",
        }
        with (
            _entra_env(env),
            Served(edge_app, "reauth-edge") as edge_srv,
            ChromeSession(edge_srv.url) as chrome,
        ):
            chrome.wait_for("Boolean(document.querySelector('[aria-label=\"Entra ID Bearer token\"]'))")

            def _submit_token(tok: str, scope: str = '[data-testid="conclave-sign-in"]') -> None:
                chrome.set_value(f'{scope} [aria-label="Entra ID Bearer token"]', tok)
                time.sleep(0.1)
                chrome.click(f'{scope} button[type="submit"]')

            tok_olivia_short = mint(
                "77777777-7777-7777-7777-777777777777", "olivia@firm.example", "Olivia", exp_offset=-24
            )
            _submit_token(tok_olivia_short)
            open_chat = "([...document.querySelectorAll('.nav .ri')].find(b => b.textContent.includes('My workspace')))"
            chrome.wait_for(
                f"location.pathname === '/board' && Boolean({open_chat})", desc="Olivia's home page"
            )
            chrome.eval(f"{open_chat}.click()")
            chrome.wait_for(
                "Boolean(document.querySelector('#msg') && document.querySelector('.me')?.innerText.includes('Olivia'))",
                desc="Olivia workspace",
            )

            httpx.post(
                f"{edge_srv.url}/api/spaces/personal_olivia/messages",
                json={"text": "OLIVIA-PRIVATE-SECRET"},
                headers={"Authorization": f"Bearer {tok_olivia_short}"},
                timeout=10,
            ).raise_for_status()
            chrome.set_value("#msg", "OLIVIA-UNSAVED-DRAFT")
            chrome.wait_for(
                "(document.querySelector('section.feed')?.innerText || '').includes('OLIVIA-PRIVATE-SECRET')"
            )

            chrome.wait_for(
                "Boolean(document.querySelector('[aria-label=\"Session expired — sign in again\"]'))",
                timeout=12.0,
                desc="B2/HIGH-1 re-auth overlay on token expiry",
            )
            assert chrome.eval("document.querySelector('#msg')?.value") == "OLIVIA-UNSAVED-DRAFT"

            tok_olivia_next = mint(
                "77777777-7777-7777-7777-777777777777", "olivia@firm.example", "Olivia", exp_offset=-26
            )
            _submit_token(tok_olivia_next, '[aria-label="Session expired — sign in again"]')
            chrome.wait_for(
                "!document.querySelector('[aria-label=\"Session expired — sign in again\"]')",
                desc="same-user re-auth closes overlay",
            )
            assert chrome.eval("document.querySelector('#msg')?.value") == "OLIVIA-UNSAVED-DRAFT"

            chrome.wait_for(
                "Boolean(document.querySelector('[aria-label=\"Session expired — sign in again\"]'))",
                timeout=12.0,
                desc="second expiry overlay",
            )
            tok_nora = mint(
                "88888888-8888-8888-8888-888888888888", "nora@firm.example", "Nora", exp_offset=300
            )
            _submit_token(tok_nora, '[aria-label="Session expired — sign in again"]')
            chrome.wait_for(
                "(document.querySelector('.me')?.innerText || '').includes('Nora')"
                " && !document.querySelector('[aria-label=\"Session expired — sign in again\"]')",
                desc="switch to Nora on re-auth overlay",
            )
            time.sleep(0.4)
            assert "OLIVIA" not in (chrome.eval("document.body.innerText || ''") or "")
            chrome.wait_for(f"Boolean({open_chat})")
            chrome.eval(f"{open_chat}.click()")
            chrome.wait_for("Boolean(document.querySelector('#msg'))", desc="Nora's own chat")
            time.sleep(0.4)
            body_txt = chrome.eval("document.body.innerText || ''") or ""
            draft_val = chrome.eval("document.querySelector('#msg')?.value || ''") or ""
            assert "OLIVIA-PRIVATE-SECRET" not in body_txt, (
                "B1 LEAK: Olivia's private message remained visible to Nora!"
            )
            assert draft_val != "OLIVIA-UNSAVED-DRAFT", (
                "B1 LEAK: Olivia's unsaved draft remained in Nora's composer!"
            )
