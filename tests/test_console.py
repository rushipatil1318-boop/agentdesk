from fastapi.testclient import TestClient

from agentdesk.api import create_app


def test_console_is_served_when_built(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<app-root></app-root>")
    monkeypatch.setenv("CONSOLE_DIR", str(tmp_path))
    client = TestClient(create_app())
    page = client.get("/console/")
    assert page.status_code == 200 and "app-root" in page.text
    assert client.get("/console", follow_redirects=False).status_code == 307


def test_api_runs_without_console(tmp_path, monkeypatch):
    monkeypatch.setenv("CONSOLE_DIR", str(tmp_path / "missing"))
    client = TestClient(create_app())
    assert client.get("/console/").status_code == 404
    assert client.get("/health").json()["status"] == "ok"
