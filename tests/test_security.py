"""Automated security and regression verification suite for LevelFind."""

import json
import os
import re
import shutil
import sys
import tempfile
import time

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

import app as levelfind


def run_security_tests() -> None:
    """Execute all 11 automated security & regression assertions."""
    # 1. Verify models loaded via SHA-256 verified loader
    assert levelfind.df is not None, "Model df failed to load"
    assert levelfind.tfidf_matrix is not None, "Model tfidf_matrix failed to load"
    assert levelfind.tfidf_vectorizer is not None, "Model tfidf_vectorizer failed to load"
    assert levelfind.indices is not None, "Model indices failed to load"
    print("[PASS] 1. Model artifacts verified via SHA-256 & loaded cleanly")

    # 2. Verify tamper rejection on SHA-256 mismatch
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_models = os.path.join(tmpdir, "models")
        os.makedirs(tmp_models)
        shutil.copy(
            os.path.join(PROJECT_ROOT, "models", "checksums.sha256"),
            os.path.join(tmp_models, "checksums.sha256"),
        )
        with open(os.path.join(tmp_models, "game_data.pkl"), "wb") as f:
            f.write(b"tampered payload")
        t_df, t_mat, t_vec, t_idx = levelfind.load_model_artifacts(base_dir=tmpdir)
        assert t_df is None and t_mat is None and t_vec is None and t_idx is None, (
            "Tampered pickle should be rejected"
        )
    print("[PASS] 2. Tampered .pkl artifact rejected by SHA-256 check")

    # 3. Verify sanitize_input pre-truncation & nested tag stripping
    t0 = time.perf_counter()
    huge_payload = ("<" * 50000) + "script>alert(1)</script>" + ("a" * 50000)
    cleaned = levelfind.sanitize_input(huge_payload)
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert len(cleaned) <= 100 and "<" not in cleaned and ">" not in cleaned, (
        f"Unexpected sanitized output: {cleaned!r}"
    )
    assert elapsed_ms < 50, f"sanitize_input too slow: {elapsed_ms:.2f}ms"
    nested = levelfind.sanitize_input("<<scr<script>ipt>alert(1)</script>>Hades")
    assert "script" not in nested.lower() and "hades" in nested.lower(), (
        f"Nested tag not stripped: {nested!r}"
    )
    print(f"[PASS] 3. sanitize_input pre-truncation & nested stripping ({elapsed_ms:.2f} ms)")

    # 4. Verify sanitize_image_url
    assert levelfind.sanitize_image_url(
        "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg",
        1145360,
    ).startswith("https://shared.cloudflare.steamstatic.com/")
    bad_urls = [
        "convenient to record your death number",
        "https://cdn.akamai.steamstatic.com/a');background:red;('",
        'https://cdn.akamai.steamstatic.com/a"b.jpg',
        "https://cdn.akamai.steamstatic.com/a b.jpg",
        "https://cdn.akamai.steamstatic.com/a\nb.jpg",
        "https://cdn.akamai.steamstatic.com/a\\b.jpg",
        "http://cdn.akamai.steamstatic.com/steam/apps/1145360/header.jpg",
        "https://evil.example.com/header.jpg",
        "javascript:alert(1)",
        None,
        float("nan"),
    ]
    for u in bad_urls:
        res = levelfind.sanitize_image_url(u, 1145360)
        assert res == "https://cdn.akamai.steamstatic.com/steam/apps/1145360/header.jpg", (
            f"Bad URL passed: {u!r} -> {res!r}"
        )
    assert levelfind.sanitize_image_url("bad", 0) == ""
    print("[PASS] 4. sanitize_image_url rejects all invalid/CSS-unsafe URLs")

    # 5. Flask test_client tests
    client = levelfind.app.test_client()

    # 5a. CSP & HSTS on HTTP vs HTTPS
    r_http = client.get("/", base_url="http://127.0.0.1:5000")
    assert r_http.status_code == 200
    csp = r_http.headers.get("Content-Security-Policy", "")
    assert "script-src 'self' https://code.jquery.com" in csp, f"Bad script-src in CSP: {csp}"
    script_src_part = [d.strip() for d in csp.split(";") if d.strip().startswith("script-src")][0]
    assert "'unsafe-inline'" not in script_src_part, f"unsafe-inline still in script-src: {script_src_part}"
    assert "object-src 'none'" in csp
    assert "base-uri 'self'" in csp
    assert "form-action 'self'" in csp
    assert "frame-ancestors 'none'" in csp
    assert "Strict-Transport-Security" not in r_http.headers, "HSTS should not be set on plain HTTP"

    r_https = client.get("/", base_url="https://levelfind.vercel.app")
    assert r_https.status_code == 200
    assert "Strict-Transport-Security" in r_https.headers, "HSTS missing on HTTPS"
    print("[PASS] 5. Strict CSP (no unsafe-inline in script-src, object-src none, base-uri/form-action self) & conditional HSTS")

    # 5b. No inline executable <script> and no onerror= in rendered HTML
    r_hades = client.get("/?q=Hades", base_url="http://127.0.0.1:5000")
    assert r_hades.status_code == 200
    html_body = r_hades.get_data(as_text=True)
    assert "onerror=" not in html_body.lower(), "Found inline onerror= in rendered HTML"
    assert 'src="/static/js/theme-init.js?v=2.14"' in html_body
    assert 'integrity="sha384-iw3OoTErCYJJB9mCa8LNS2hbsQ7M3C0EpIsO/H5+EGAkPGc6rk+V8i04oW/K5xq0"' in html_body
    assert 'integrity="sha384-vtXRMe3mGCbOeY7l30aIg8H9p3GdeSe4IFlP6G8JMa7o7lXvnz3GFKzPxzJdPfGK"' in html_body
    inline_scripts = re.findall(r"<script(?![^>]*\bsrc=)(?![^>]*application/ld\+json)[^>]*>", html_body, re.I)
    assert len(inline_scripts) == 0, f"Found inline executable scripts: {inline_scripts}"
    print("[PASS] 6. Zero inline executable scripts, zero onerror=, SRI attributes present")

    # 5c. JSON-LD valid JSON + breakout safety
    ld_matches = re.findall(r'<script type="application/ld\+json">(.*?)</script>', html_body, re.S)
    assert len(ld_matches) == 1, f"Expected 1 JSON-LD block, found {len(ld_matches)}"
    ld_parsed = json.loads(ld_matches[0])
    assert ld_parsed["@type"] == "VideoGame" and ld_parsed["name"] == "Hades"
    with levelfind.app.test_request_context("/"):
        hostile_ld = levelfind._build_game_json_ld({
            "name": 'Evil "</script><script>alert(1)</script> \\',
            "short_description": "<b>Desc</b> </script> \"quote\"",
            "header_image": "https://cdn.akamai.steamstatic.com/steam/apps/1/header.jpg",
            "price": 9.99,
        })
        rendered_ld = levelfind.render_template(
            "index.html",
            json_ld=hostile_ld,
            search_query="",
            top_n=12,
            actual_title="",
            target_game=None,
            recommendations=None,
            suggestions=None,
            corrected_from=None,
            error=None,
        )
        assert "</script><script>" not in rendered_ld, "JSON-LD script breakout not escaped!"
        m_hostile = re.findall(r'<script type="application/ld\+json">(.*?)</script>', rendered_ld, re.S)
        assert len(m_hostile) == 1
        assert json.loads(m_hostile[0])["name"] == 'Evil "</script><script>alert(1)</script> \\'
    print("[PASS] 7. JSON-LD valid JSON & safe against </script> breakout")

    # 5d. Payload > 64 KB returns 413
    oversized_body = json.dumps({"game_title": "A" * (70 * 1024)})
    r_413 = client.post("/api/recommend", data=oversized_body, content_type="application/json")
    assert r_413.status_code == 413, f"Expected 413, got {r_413.status_code}"
    assert r_413.get_json()["status"] == "error"
    print("[PASS] 8. Oversized payload (>64 KB) rejected with HTTP 413 JSON")

    # 5e. Hostile Host / X-Forwarded-Host header & custom domain support
    r_robots_evil = client.get("/robots.txt", headers={"Host": "evil.example.com", "X-Forwarded-Host": "evil.example.com"})
    assert r_robots_evil.status_code == 200
    assert "evil.example.com" not in r_robots_evil.get_data(as_text=True)
    assert "https://www.levelfind.my.id/sitemap.xml" in r_robots_evil.get_data(as_text=True)

    r_sitemap_evil = client.get("/sitemap.xml", headers={"Host": 'evil.com"><script>alert(1)</script>'})
    assert r_sitemap_evil.status_code == 200
    sm_text = r_sitemap_evil.get_data(as_text=True)
    assert "evil.com" not in sm_text and "<script>" not in sm_text
    assert "<loc>https://www.levelfind.my.id/</loc>" in sm_text

    r_sitemap_custom = client.get("/sitemap.xml", base_url="https://www.levelfind.my.id")
    assert "<loc>https://www.levelfind.my.id/</loc>" in r_sitemap_custom.get_data(as_text=True)

    r_sitemap_local = client.get("/sitemap.xml", base_url="http://127.0.0.1:5000")
    assert "<loc>http://127.0.0.1:5000/</loc>" in r_sitemap_local.get_data(as_text=True)
    print("[PASS] 9. robots.txt & sitemap.xml reject hostile Host header and preserve trusted hosts")

    # 5f. ALLOWED_ORIGINS & _get_safe_base_url behavior on local vs Vercel env (incl. VERCEL_PROJECT_PRODUCTION_URL)
    saved_env = {
        k: os.environ.get(k)
        for k in ("VERCEL", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL", "ALLOWED_ORIGINS", "PUBLIC_BASE_URL")
    }
    try:
        for k in saved_env:
            os.environ.pop(k, None)
        os.environ["VERCEL"] = "1"
        os.environ["VERCEL_PROJECT_PRODUCTION_URL"] = "levelfind-prod.vercel.app"
        os.environ["VERCEL_URL"] = "levelfind-git-main.vercel.app"

        v_origins = levelfind._get_allowed_origins()
        assert "https://www.levelfind.my.id" in v_origins
        assert "https://levelfind.my.id" in v_origins
        assert "https://levelfind.vercel.app" in v_origins
        assert "https://levelfind-prod.vercel.app" in v_origins
        assert "https://levelfind-git-main.vercel.app" in v_origins
        assert "http://localhost:5000" not in v_origins

        r_sitemap_prod = client.get("/sitemap.xml", base_url="https://levelfind-prod.vercel.app")
        assert "<loc>https://levelfind-prod.vercel.app/</loc>" in r_sitemap_prod.get_data(as_text=True)

        os.environ.pop("VERCEL", None)
        os.environ.pop("VERCEL_URL", None)
        os.environ.pop("VERCEL_PROJECT_PRODUCTION_URL", None)
        l_origins = levelfind._get_allowed_origins()
        assert "http://127.0.0.1:5000" in l_origins and "https://levelfind.vercel.app" in l_origins
    finally:
        for k, v in saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
    print("[PASS] 10. ALLOWED_ORIGINS & _get_safe_base_url support VERCEL_PROJECT_PRODUCTION_URL and local dev")

    # 5g. API recommend & non-dict JSON regression check
    r_api_ok = client.post("/api/recommend", json={"game_title": "Hades", "top_n": 6})
    assert r_api_ok.status_code == 200 and len(r_api_ok.get_json()["data"]["recommendations"]) == 6
    r_api_bad = client.post("/api/recommend", json=["not-a-dict"])
    assert r_api_bad.status_code == 400
    r_api_404 = client.get("/api/recommend?q=zzz_nonexistent_game_999")
    assert r_api_404.status_code == 404 and "fuzzy_suggestions" in r_api_404.get_json()
    print("[PASS] 11. /api/recommend GET/POST/400/404 regression tests passed")

    print("\nALL 11 SECURITY & REGRESSION TESTS PASSED!")


if __name__ == "__main__":
    run_security_tests()
