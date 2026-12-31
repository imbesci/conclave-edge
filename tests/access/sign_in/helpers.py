"""Tests for Microsoft Entra ID + ACG auth, multi-session Personal workspaces, and write-only provider secrets."""

from __future__ import annotations

import json
import os
from contextlib import contextmanager

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from edge_api.auth.current import reset_auth


def _make_rsa_keypair(kid: str = "entra-key-1"):
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
    pub_jwk["kid"] = kid
    pub_jwk["use"] = "sig"
    pub_jwk["alg"] = "RS256"
    return priv, pub_jwk


@contextmanager
def _entra_env(overrides: dict[str, str]):
    saved = {k: os.environ.get(k) for k in overrides}
    try:
        for k, v in overrides.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        reset_auth()
        yield
    finally:
        for k, prev in saved.items():
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev
        reset_auth()
