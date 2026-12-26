"""Tests for shorthand acronym RAG, PDF viewer endpoint, and answer feedback isolation."""

import uuid

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app


def _login_admin(client: TestClient) -> dict:
    s = get_settings()
    r = client.post(
        "/api/v1/auth/login",
        json={"email": s.default_admin_email, "password": s.default_admin_password},
    )
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_shorthand_acronym_queries_retrieve_correct_docs():
    with TestClient(app) as client:
        h = _login_admin(client)

        # Standalone "hey fd rate" after an unrelated turn MUST still hit sample_1.pdf
        r1 = client.post(
            "/api/v1/chat/ask",
            headers=h,
            json={"query": "What is the contactless tap limit?"},
        )
        assert r1.status_code == 200
        conv_id = r1.json()["conversation_id"]

        r2 = client.post(
            "/api/v1/chat/ask",
            headers=h,
            json={"query": "hey fd rate", "conversation_id": conv_id},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["insufficient_evidence"] is False
        assert any(s["filename"] == "sample_1.pdf" for s in d2["sources"])
        assert "7.50%" in d2["answer"] or "5.50%" in d2["answer"]


def test_pdf_file_and_feedback_endpoints_isolation():
    with TestClient(app) as client:
        admin_h = _login_admin(client)

        # Unauthenticated MUST be 401
        assert client.get("/api/v1/chat/feedback/summary").status_code == 401

        docs = client.get("/api/v1/documents", headers=admin_h).json()
        doc_id = docs[0]["id"]
        assert client.get(f"/api/v1/documents/{doc_id}/file").status_code == 401

        # Admin gets real PDF
        pdf_resp = client.get(f"/api/v1/documents/{doc_id}/file", headers=admin_h)
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers.get("content-type") == "application/pdf"
        assert pdf_resp.content.startswith(b"%PDF")

        # Ask a question & submit thumbs-up feedback
        ask = client.post(
            "/api/v1/chat/ask",
            headers=admin_h,
            json={"query": "Does FinBase offer cryptocurrency trading?"},
        )
        assert ask.status_code == 200
        msg_id = ask.json()["message_id"]

        fb_post = client.post(
            f"/api/v1/chat/messages/{msg_id}/feedback",
            headers=admin_h,
            json={"rating": "up", "note": "Clear and cited"},
        )
        assert fb_post.status_code == 200
        assert fb_post.json()["rating"] == "up"

        fb_sum = client.get("/api/v1/chat/feedback/summary", headers=admin_h)
        assert fb_sum.status_code == 200
        assert fb_sum.json()["up"] >= 1

        # Separate isolated tenant MUST get 404 on admin's PDF file & message feedback
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "email": f"iso_{uuid.uuid4().hex[:8]}@otherorg.example.com",
                "full_name": "Iso User",
                "password": "StrongPassword1!",
                "workspace_name": f"Iso Org {uuid.uuid4().hex[:4]}",
            },
        )
        assert reg.status_code == 201
        iso_h = {"Authorization": f"Bearer {reg.json()['access_token']}"}
        assert client.get(f"/api/v1/documents/{doc_id}/file", headers=iso_h).status_code == 404
        assert client.post(
            f"/api/v1/chat/messages/{msg_id}/feedback",
            headers=iso_h,
            json={"rating": "down"},
        ).status_code == 404
