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
