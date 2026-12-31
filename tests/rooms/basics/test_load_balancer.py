from __future__ import annotations

import base64
import json

import pytest


async def test_alb_auth_rejects_malformed_token_and_bad_kid(monkeypatch):
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from edge_api.auth.service import Auth
    from fastapi import HTTPException

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "alb")
    monkeypatch.setenv("CONCLAVE_ALB_ARN", "")
    monkeypatch.delenv("CONCLAVE_ALB_ARN_ALLOW_ANY", raising=False)
    with pytest.raises(RuntimeError, match="CONCLAVE_ALB_ARN"):
        Auth()
    monkeypatch.setenv("CONCLAVE_ALB_ARN_ALLOW_ANY", "1")
    monkeypatch.setenv("CONCLAVE_EMAIL_DOMAIN", "corp.com")
    assert Auth().alb_arn == ""
    monkeypatch.delenv("CONCLAVE_ALB_ARN_ALLOW_ANY", raising=False)

    monkeypatch.setenv(
        "CONCLAVE_ALB_ARN", "arn:aws:elasticloadbalancing:us-east-1:123:loadbalancer/app/conclave/abc"
    )
    a = Auth()
    bad_head = (
        base64.urlsafe_b64encode(json.dumps({"signer": a.alb_arn, "kid": "../evil"}).encode())
        .decode()
        .rstrip("=")
    )
    for bad_tok in ("not-a-jwt", f"{bad_head}.e30.sig"):
        with pytest.raises(HTTPException) as exc:
            await a._verify_alb(bad_tok)
        assert exc.value.status_code == 401

    priv = ec.generate_private_key(ec.SECP256R1())
    pub = priv.public_key()
    tok = jwt.encode(
        {"preferred_username": "ana@corp.com"},
        priv,
        algorithm="ES256",
        headers={"kid": "kid-1", "signer": a.alb_arn},
    )

    async def key(_region, _kid):
        return pub

    monkeypatch.setattr("edge_api.auth.service._alb_key", key)
    assert await a._verify_alb(tok) == "ana"

    monkeypatch.setenv("CONCLAVE_EMAIL_DOMAIN", "example.com")
    with pytest.raises(HTTPException) as exc3:
        await Auth()._verify_alb(tok)
    assert exc3.value.status_code == 401
