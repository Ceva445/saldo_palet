import re

import pytest

from app.main import templates


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/", "/dashboard", "/stock", "/admin"])
async def test_no_strip_in_production(client, path):
    html = (await client.get(path)).text
    assert "env-banner" not in html
    assert "<title>[" not in html


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/", "/dashboard", "/stock", "/admin"])
async def test_strip_on_a_test_copy(client, monkeypatch, path):
    monkeypatch.setitem(templates.env.globals, "env_banner", "TEST")
    html = (await client.get(path)).text
    assert '<div class="env-banner">TEST' in html
    assert "<title>[TEST] " in html


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path", ["/", "/dashboard", "/stock", "/admin", "/change-password"]
)
async def test_static_links_carry_the_asset_version(client, path):
    """A deploy must not leave browsers on cached CSS/JS (old JS logs users out)."""
    version = templates.env.globals["asset_version"]
    html = (await client.get(path)).text
    links = re.findall(r'/static/[^"]+', html)
    assert links
    assert all(link.endswith(f"?v={version}") for link in links)
