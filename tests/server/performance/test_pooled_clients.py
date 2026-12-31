from __future__ import annotations

import asyncio


def test_file_sources_pooled_client_rejects_cookies():
    from edge_api.file_sources import microsoft

    async def _run():
        c = microsoft._client()
        try:
            import httpx

            req = httpx.Request("GET", "https://graph.microsoft.com/v1.0/me")
            resp = httpx.Response(200, headers={"Set-Cookie": "sid=user-a; Path=/"}, request=req)
            c.cookies.extract_cookies(resp)
            assert len(c.cookies) == 0
        finally:
            await microsoft.close_file_sources_clients()

    asyncio.run(_run())
