"""LevelFind: PC Game Recommendation Web Application Backend.

This module provides the Flask backend, RESTful API endpoints, in-memory model
loaders, content-based recommendation logic using TF-IDF and Cosine Similarity,
ranking optimizations (tie-breaking with review counts & sparse penalties),
diversification via Levenshtein distance, and Explainable AI (XAI) extraction.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple, Union
from functools import lru_cache
from urllib.parse import urlparse
import hashlib
import hmac
import html
import io
import ipaddress
import math
import os
import pickle
import re
import threading
import time
import unicodedata
import zlib

from flask import Flask, Response, jsonify, make_response, render_template, request
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from werkzeug.middleware.proxy_fix import ProxyFix
import Levenshtein

if TYPE_CHECKING:
    import pandas as pd
    from scipy.sparse import csr_matrix
    from sklearn.feature_extraction.text import TfidfVectorizer

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 64 * 1024  # 64 KB payload limit against oversized POST DoS


def _is_trusted_proxy_env() -> bool:
    """Return True only when running behind Vercel Edge or an explicitly trusted reverse proxy."""
    return bool(os.environ.get("VERCEL")) or (
        os.environ.get("TRUST_PROXY_HEADERS", "").strip().lower() in ("1", "true", "yes")
    )


class _TrustedProxyMiddleware:
    """Apply Werkzeug ProxyFix (x_for=1, x_proto=1, x_host=0) only in trusted proxy environments."""

    def __init__(self, wsgi_app: Any) -> None:
        self._raw_app = wsgi_app
        self._proxied_app = ProxyFix(wsgi_app, x_for=1, x_proto=1, x_host=0)

    def __call__(self, environ: Dict[str, Any], start_response: Any) -> Any:
        if _is_trusted_proxy_env():
            return self._proxied_app(environ, start_response)
        return self._raw_app(environ, start_response)


app.wsgi_app = _TrustedProxyMiddleware(app.wsgi_app)


def _extract_valid_ip(raw_header: Optional[str]) -> Optional[str]:
    """Parse and canonicalize the first IP address from a trusted proxy header."""
    if not raw_header:
        return None
    candidate = raw_header.split(",")[0].strip()
    if not candidate:
        return None
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def _get_client_ip() -> str:
    """Resolve client IP from canonical Vercel Edge headers or direct socket address."""
    if os.environ.get("VERCEL"):
        for header_name in ("X-Vercel-Forwarded-For", "X-Real-IP"):
            parsed_ip = _extract_valid_ip(request.headers.get(header_name))
            if parsed_ip:
                return parsed_ip
    return get_remote_address() or "127.0.0.1"


# Fallback to in-memory storage if Redis URI is not configured in the environment.
# For multi-instance Vercel production, configure RATELIMIT_STORAGE_URI (e.g. Upstash Redis)
# and pair with Vercel Firewall edge rate limiting.
RATELIMIT_STORAGE_URI: str = os.environ.get("RATELIMIT_STORAGE_URI", "memory://")

limiter: Limiter = Limiter(
    _get_client_ip,
    app=app,
    default_limits=["300 per day", "100 per hour"],
    storage_uri=RATELIMIT_STORAGE_URI
)


def _get_allowed_origins() -> List[str]:
    """Resolve CORS allowed origins from environment with safe Vercel/local defaults."""
    raw_origins = os.environ.get("ALLOWED_ORIGINS", "").strip()
    if raw_origins:
        return [o.strip().rstrip("/") for o in raw_origins.split(",") if o.strip()]
    prod_origins = [
        "https://www.levelfind.my.id",
        "https://levelfind.my.id",
        "https://levelfind.vercel.app",
    ]
    if os.environ.get("VERCEL"):
        origins = list(prod_origins)
        for env_key in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"):
            vercel_host = os.environ.get(env_key, "").strip()
            if vercel_host:
                parsed_v = urlparse(vercel_host if "://" in vercel_host else f"https://{vercel_host}")
                if parsed_v.scheme == "https" and parsed_v.netloc:
                    origins.append(f"https://{parsed_v.netloc}")
        return list(dict.fromkeys(origins))
    return ["http://localhost:5000", "http://127.0.0.1:5000"] + prod_origins


CORS(app, resources={r"/api/*": {"origins": _get_allowed_origins(), "methods": ["GET", "POST"]}})


@app.after_request
def set_secure_headers(response: Response) -> Response:
    """Attach baseline HTTP security headers, CSP, and static caching rules to responses.

    Args:
        response (Response): Outgoing Flask HTTP response object.

    Returns:
        Response: Mutated HTTP response equipped with standard security headers.
    """
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['Permissions-Policy'] = 'geolocation=(), microphone=(), camera=()'
    response.headers['Cross-Origin-Opener-Policy'] = 'same-origin'
    response.headers['Cross-Origin-Resource-Policy'] = (
        'same-site' if request.path.startswith('/api/') else 'same-origin'
    )
    is_https_or_prod = request.is_secure or bool(os.environ.get("VERCEL"))
    if is_https_or_prod:
        response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'

    # Content Security Policy (CSP): Strict script-src pinned to exact jQuery asset, no 'unsafe-inline'
    csp_directives = [
        "default-src 'self'",
        "script-src 'self' https://code.jquery.com/jquery-3.6.0.min.js",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
        "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com data:",
        "img-src 'self' data: https://cdn.akamai.steamstatic.com https://shared.akamai.steamstatic.com https://shared.cloudflare.steamstatic.com https://shared.fastly.steamstatic.com https://avatars.steamstatic.com",
        "connect-src 'self'",
        "object-src 'none'",
        "frame-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'"
    ]
    if is_https_or_prod:
        csp_directives.append("upgrade-insecure-requests")
    response.headers['Content-Security-Policy'] = "; ".join(csp_directives)

    if response.status_code >= 400:
        response.headers['Cache-Control'] = 'no-store'
    elif request.path.startswith('/static/'):
        response.headers['Cache-Control'] = 'public, max-age=604800'
    elif 'Cache-Control' not in response.headers:
        if request.path.startswith('/api/') or request.method == 'POST' or bool(request.args):
            response.headers['Cache-Control'] = 'no-store'
    return response


_CONFUSABLE_ASCII_CHARS = frozenset('<>/"\'&;()\\')


def _normalize_confusable_unicode(text: str) -> str:
    """Normalize fullwidth ASCII and syntax homoglyphs while keeping catalog symbols like ™."""
    normalized_chars: List[str] = []
    for ch in text:
        code = ord(ch)
        if 0xFF01 <= code <= 0xFF5E or code == 0x3000:
            normalized_chars.append(unicodedata.normalize('NFKC', ch))
        else:
            compat = unicodedata.normalize('NFKC', ch)
            if compat != ch and any(c in _CONFUSABLE_ASCII_CHARS for c in compat):
                normalized_chars.append(compat)
            else:
                normalized_chars.append(ch)
    return unicodedata.normalize('NFC', ''.join(normalized_chars))


def _strip_html_tags_iterative(text: str) -> str:
    """Iteratively strip nested or malformed HTML tags and residual angle brackets."""
    clean_str = text
    prev = None
    while prev != clean_str:
        prev = clean_str
        clean_str = re.sub(r'<[^>]*>', '', clean_str)
    return clean_str.replace('<', '').replace('>', '')


def sanitize_input(user_input: Optional[str]) -> str:
    """Sanitize user search queries against XSS, double-encoding, homoglyphs, and log injection.

    Pre-truncates oversized input, iteratively unescapes HTML entities, normalizes
    confusable Unicode characters, strips nested HTML tags, and removes all C0/C1
    control, CRLF/tab, and BiDi/zero-width format characters.

    Args:
        user_input (Optional[str]): Raw input string received from query parameters or form data.

    Returns:
        str: Cleaned, normalized, and length-capped single-line text query.
    """
    if not user_input or not isinstance(user_input, str):
        return ""
    # Pre-truncate before unescape/regex loop to prevent CPU exhaustion on oversized strings
    clean_str = user_input[:500]

    # Iteratively unescape HTML entities (defeats double/triple-encoded payloads)
    for _ in range(5):
        unescaped = html.unescape(clean_str)
        if unescaped == clean_str:
            break
        clean_str = unescaped

    # Normalize fullwidth ASCII & HTML syntax homoglyphs before tag stripping
    clean_str = _normalize_confusable_unicode(clean_str)
    clean_str = _strip_html_tags_iterative(clean_str)

    # Replace line breaks/tabs with single spaces and drop all Unicode Cc/Cf control & format chars
    clean_str = re.sub(r'[\r\n\t]+', ' ', clean_str)
    clean_str = ''.join(
        ch for ch in clean_str
        if ch != '\ufffd' and unicodedata.category(ch) not in ('Cc', 'Cf')
    )
    return clean_str.strip()[:100]


TRUSTED_IMAGE_HOSTS = frozenset({
    "cdn.akamai.steamstatic.com",
    "shared.akamai.steamstatic.com",
    "shared.cloudflare.steamstatic.com",
    "shared.fastly.steamstatic.com",
    "avatars.steamstatic.com",
})


_SAFE_IMAGE_URL_RE = re.compile(r'^[A-Za-z0-9._~:/?#\[\]@!$&*+,=%-]+$')


def sanitize_image_url(raw_url: Any, appid: int = 0) -> str:
    """Validate Steam image URL against trusted HTTPS hosts and strict ASCII CSS-safe characters.

    Rejects non-HTTPS schemes, untrusted hosts, semicolons, angle/curly braces, quotes,
    parentheses, backslashes, whitespace, non-ASCII, and control characters so the URL
    is safe in both <img> src and CSS url('...').
    """
    fallback_url = (
        f"https://cdn.akamai.steamstatic.com/steam/apps/{appid}/header.jpg"
        if isinstance(appid, int) and not isinstance(appid, bool) and appid > 0
        else ""
    )
    if raw_url is None:
        return fallback_url
    if isinstance(raw_url, float) and math.isnan(raw_url):
        return fallback_url
    if pd is not None:
        try:
            if pd.isna(raw_url):
                return fallback_url
        except (TypeError, ValueError):
            pass

    url_str = str(raw_url).strip()
    if not url_str or url_str.lower() == 'nan':
        return fallback_url

    # Enforce strict ASCII URL character allowlist (blocks quotes, parens, ;, <>, {}, `, \, spaces, controls)
    if not _SAFE_IMAGE_URL_RE.fullmatch(url_str):
        return fallback_url

    parsed = urlparse(url_str)
    if (
        parsed.scheme != 'https'
        or (parsed.hostname or '').lower() not in TRUSTED_IMAGE_HOSTS
        or parsed.port is not None
        or parsed.username is not None
        or parsed.password is not None
        or not parsed.path.startswith('/')
    ):
        return fallback_url

    return url_str


def _get_safe_base_url() -> str:
    """Return a validated, canonical base URL for robots.txt and sitemap.xml."""
    env_url = os.environ.get("PUBLIC_BASE_URL", "").strip().rstrip("/")
    if env_url:
        parsed = urlparse(env_url)
        if parsed.scheme in ("http", "https") and parsed.netloc and not re.search(r'[\s\'"<>\\]', env_url):
            return f"{parsed.scheme}://{parsed.netloc}"

    trusted_hosts = {
        "www.levelfind.my.id",
        "levelfind.my.id",
        "levelfind.vercel.app",
    }
    if not os.environ.get("VERCEL"):
        trusted_hosts.update({
            "localhost:5000",
            "127.0.0.1:5000",
            "localhost",
            "127.0.0.1",
        })
    for env_key in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"):
        vercel_host = os.environ.get(env_key, "").strip()
        if vercel_host:
            parsed_v = urlparse(vercel_host if "://" in vercel_host else f"https://{vercel_host}")
            if parsed_v.netloc:
                trusted_hosts.add(parsed_v.netloc.lower())

    req_host = (request.host or "").strip().lower()
    if req_host in trusted_hosts:
        scheme = "https" if (request.is_secure or bool(os.environ.get("VERCEL"))) else "http"
        return f"{scheme}://{req_host}"

    return "https://www.levelfind.my.id"


def _build_game_json_ld(game: Dict[str, Any]) -> Dict[str, Any]:
    """Build a structured Schema.org VideoGame JSON-LD object."""
    raw_desc = str(game.get('short_description', '') or '').strip()
    if raw_desc and raw_desc.lower() != 'nan':
        clean_desc = _strip_html_tags_iterative(html.unescape(raw_desc)).strip()
    else:
        clean_desc = ""
    if not clean_desc:
        clean_desc = "Game PC di LevelFind"

    return {
        "@context": "https://schema.org",
        "@type": "VideoGame",
        "name": str(game.get('name', '')),
        "description": clean_desc,
        "image": str(game.get('header_image', '')),
        "offers": {
            "@type": "Offer",
            "price": f"{safe_float(game.get('price', 0.0), 0.0):.2f}",
            "priceCurrency": "USD"
        }
    }


def safe_float(value: Any, default: float = 0.0) -> float:
    """Safely convert a value to a finite float, guarding against None/NaN/Inf."""
    if value is None or isinstance(value, bool):
        return default
    if pd is not None:
        try:
            if pd.isna(value):
                return default
        except (TypeError, ValueError):
            pass
    try:
        num = float(value)
        return num if math.isfinite(num) else default
    except (ValueError, TypeError):
        return default


def safe_int(value: Any, default: int = 0) -> int:
    """Safely convert a value to an int, guarding against None/NaN/Inf."""
    if value is None or isinstance(value, bool):
        return default
    if isinstance(value, int) or (np is not None and isinstance(value, np.integer)):
        return int(value)
    if pd is not None:
        try:
            if pd.isna(value):
                return default
        except (TypeError, ValueError):
            pass
    try:
        num = float(value)
        return int(num) if math.isfinite(num) else default
    except (ValueError, TypeError, OverflowError):
        return default


VALID_TOP_N = frozenset({6, 12, 18, 24})


def parse_valid_top_n(raw_value: Any, default: int = 12) -> int:
    """Validate top_n against the allowed whitelist, falling back to default."""
    if raw_value is None or isinstance(raw_value, (bool, float)):
        return default
    try:
        parsed = int(raw_value)
        return parsed if parsed in VALID_TOP_N else default
    except (ValueError, TypeError):
        return default


_TRAILING_SEMICOLON_PADDING_RE = re.compile(r';{2,}\s*$')
_CORRUPT_NAME_MULTI_SEMICOLON_RE = re.compile(r';{2,}')
_CORRUPT_NAME_HTML_TAG_RE = re.compile(
    r'<\s*/?\s*(?:br|p|div|span|img|a|b|i|strong|em|ul|ol|li|h[1-6]|hr)\b[^>]*>',
    re.IGNORECASE,
)
_CORRUPT_NAME_CONTROL_CHAR_RE = re.compile(r'[\x00-\x1f\x7f]')
_VALID_STEAM_RATING_RE = re.compile(
    r'^(?:'
    r'(?:overwhelmingly|very|mostly)?\s*(?:positive|negative)'
    r'|mixed'
    r'|no\s+user\s+reviews'
    r'|belum\s+ada\s+ulasan'
    r'|\d+\s+user\s+reviews?'
    r')$',
    re.IGNORECASE,
)


def _is_missing_scalar(value: Any) -> bool:
    """Return True if scalar value is None or NaN without requiring pandas at import time."""
    if value is None:
        return True
    if isinstance(value, float) and math.isnan(value):
        return True
    if pd is not None:
        try:
            if pd.isna(value):
                return True
        except (TypeError, ValueError):
            pass
    return False


def normalize_text_field(value: Any, default: str = "") -> str:
    """Normalize optional metadata text, stripping trailing ';;+' export padding."""
    if _is_missing_scalar(value):
        return default
    text = str(value).strip()
    if text:
        text = _TRAILING_SEMICOLON_PADDING_RE.sub('', text).strip()
    if not text or text.lower() in ('nan', 'none', 'null'):
        return default
    return text


def _is_valid_catalog_row(row: Any) -> bool:
    """Return True if a catalog row has structurally valid game metadata.

    Quarantines CSV-shifted rows (repeated semicolons, HTML tags, or control characters in
    title; non-positive appid; non-URL header_image prose; invalid Steam rating text; or rows
    missing both header_image and rating) while staying compatible with minimal mock rows.
    """
    if not hasattr(row, 'get'):
        return False

    raw_name = row.get('name', None)
    if _is_missing_scalar(raw_name):
        return False
    name = str(raw_name)
    name_stripped = name.strip()
    if not name_stripped or name_stripped.lower() in ('nan', 'none', 'null'):
        return False
    if (
        _CORRUPT_NAME_MULTI_SEMICOLON_RE.search(name)
        or _CORRUPT_NAME_HTML_TAG_RE.search(name)
        or _CORRUPT_NAME_CONTROL_CHAR_RE.search(name)
    ):
        return False

    try:
        has_appid = 'steam_appid' in row
        has_img = 'header_image' in row
        has_rating = 'rating' in row
    except TypeError:
        return False

    if has_appid and safe_int(row.get('steam_appid'), 0) <= 0:
        return False

    has_valid_img = False
    if has_img:
        raw_img = row.get('header_image')
        if not _is_missing_scalar(raw_img):
            img_s = str(raw_img).strip()
            if img_s and img_s.lower() not in ('nan', 'none', 'null'):
                if img_s.startswith(('http://', 'https://')):
                    has_valid_img = True
                else:
                    return False

    has_valid_rating = False
    if has_rating:
        raw_rating = row.get('rating')
        if not _is_missing_scalar(raw_rating):
            rating_s = re.sub(r'\s+', ' ', str(raw_rating).strip())
            if rating_s and rating_s.lower() not in ('nan', 'none', 'null'):
                if _VALID_STEAM_RATING_RE.fullmatch(rating_s):
                    has_valid_rating = True
                else:
                    return False

    if has_img and has_rating and not has_valid_img and not has_valid_rating:
        return False

    return True


def _compute_valid_row_mask(df_target: pd.DataFrame) -> Any:
    """Build a boolean NumPy mask marking valid catalog rows in a single pass."""
    n_rows = len(df_target)
    if n_rows == 0 or 'name' not in df_target.columns:
        return np.zeros(n_rows, dtype=bool)

    has_appid = 'steam_appid' in df_target.columns
    has_img = 'header_image' in df_target.columns
    has_rating = 'rating' in df_target.columns

    names = df_target['name'].tolist()
    appids = df_target['steam_appid'].tolist() if has_appid else None
    imgs = df_target['header_image'].tolist() if has_img else None
    ratings = df_target['rating'].tolist() if has_rating else None

    mask = np.empty(n_rows, dtype=bool)
    for i in range(n_rows):
        row_dict: Dict[str, Any] = {'name': names[i]}
        if has_appid:
            row_dict['steam_appid'] = appids[i]
        if has_img:
            row_dict['header_image'] = imgs[i]
        if has_rating:
            row_dict['rating'] = ratings[i]
        mask[i] = _is_valid_catalog_row(row_dict)
    return mask


def _get_valid_row_mask(df_target: pd.DataFrame) -> Any:
    """Return cached boolean validity mask for the active catalog or compute for custom DataFrames."""
    if (
        _valid_row_mask is not None
        and _title_index_df_id == id(df_target)
        and len(_valid_row_mask) == len(df_target)
    ):
        return _valid_row_mask
    return _compute_valid_row_mask(df_target)


def _is_valid_pos(pos: int, df_target: pd.DataFrame) -> bool:
    """Check whether positional row index pos passes catalog integrity validation."""
    if pos < 0 or pos >= len(df_target):
        return False
    if _valid_pos_set is not None and _title_index_df_id == id(df_target):
        return pos in _valid_pos_set
    return _is_valid_catalog_row(df_target.iloc[pos])


def parse_delimited_list(value: Any, sep: str = ';') -> List[str]:
    """Parse a delimited metadata string into clean, deduplicated tokens preserving order."""
    cleaned = normalize_text_field(value, "")
    if not cleaned:
        return []
    seen_lower: set = set()
    items: List[str] = []
    for raw_part in cleaned.split(sep):
        part = raw_part.strip()
        if not part or part.lower() in ('nan', 'none', 'null'):
            continue
        key = part.lower()
        if key not in seen_lower:
            seen_lower.add(key)
            items.append(part)
    return items


def normalize_delimited_field(value: Any, sep: str = ';') -> str:
    """Normalize a delimited metadata field such as genres or tags."""
    return sep.join(parse_delimited_list(value, sep=sep))


def normalize_game_metadata(row: Any) -> Dict[str, Any]:
    """Extract and normalize core game metadata from a Series or mapping without KeyError or 'nan'."""
    getter = row.get if hasattr(row, 'get') else (lambda k, d=None: d)
    appid = max(0, safe_int(getter('steam_appid', 0), 0))
    price = max(0.0, safe_float(getter('price', 0.0), 0.0))
    pos_reviews = max(0.0, safe_float(getter('positive_reviews', 0), 0.0))
    tot_reviews = max(0.0, safe_float(getter('total_reviews', 0), 0.0))
    if tot_reviews > 0 and pos_reviews > tot_reviews:
        pos_reviews = tot_reviews
    rating_score = safe_float(getter('rating_score', 0), 0.0)
    if rating_score <= 0 and tot_reviews > 0:
        rating_score = round((pos_reviews / tot_reviews) * 100, 1)
    rating_score = min(100.0, max(0.0, rating_score))

    return {
        'steam_appid': appid,
        'name': normalize_text_field(getter('name', ''), ''),
        'price': price,
        'genres': normalize_delimited_field(getter('genres', '')),
        'tags': normalize_delimited_field(getter('tags', '')),
        'header_image': sanitize_image_url(getter('header_image', ''), appid),
        'short_description': normalize_text_field(getter('short_description', ''), ''),
        'detailed_description': normalize_text_field(getter('detailed_description', ''), ''),
        'rating_score': rating_score,
        'rating': normalize_text_field(getter('rating', ''), 'Very Positive'),
        'positive_reviews': pos_reviews,
        'total_reviews': tot_reviews,
    }


def _rank_substring_matches(df_target: pd.DataFrame, term: str) -> pd.DataFrame:
    """Filter valid catalog titles containing term and rank by prefix match then positive reviews."""
    if df_target is None or df_target.empty or 'name' not in df_target.columns:
        return df_target.iloc[0:0] if df_target is not None else df_target
    valid_mask = _get_valid_row_mask(df_target)
    name_lower = df_target['name'].fillna('').str.lower()
    substring_matches = df_target[valid_mask & name_lower.str.contains(term, regex=False, na=False)]
    if substring_matches.empty:
        return substring_matches

    starts_with_series = substring_matches['name'].fillna('').str.lower().str.startswith(term).astype(int)
    if 'positive_reviews' in substring_matches.columns:
        pos_reviews_series = pd.to_numeric(substring_matches['positive_reviews'], errors='coerce').fillna(0.0)
    else:
        pos_reviews_series = pd.Series(0.0, index=substring_matches.index)

    return (
        substring_matches.assign(
            _starts_with=starts_with_series,
            _pos_reviews=pos_reviews_series
        )
        .sort_values(by=['_starts_with', '_pos_reviews'], ascending=[False, False])
        .drop(columns=['_starts_with', '_pos_reviews'])
    )


# Security: ensure model pickle files are only loaded from trusted internal builds.
BASE_DIR: str = os.path.dirname(os.path.abspath(__file__))


_SHA256_HEX_RE = re.compile(r'^[0-9a-f]{64}$')
_ALLOWED_PICKLE_GLOBALS = frozenset({
    ("builtins", "slice"),
    ("numpy", "dtype"),
    ("numpy", "float64"),
    ("numpy", "ndarray"),
    ("numpy._core.multiarray", "_reconstruct"),
    ("numpy._core.numeric", "_frombuffer"),
    ("pandas._libs.internals", "_unpickle_block"),
    ("pandas.core.frame", "DataFrame"),
    ("pandas.core.indexes.base", "Index"),
    ("pandas.core.indexes.base", "_new_Index"),
    ("pandas.core.indexes.range", "RangeIndex"),
    ("pandas.core.internals.managers", "BlockManager"),
    ("pandas.core.internals.managers", "SingleBlockManager"),
    ("pandas.core.series", "Series"),
    ("scipy.sparse._csr", "csr_matrix"),
    ("sklearn.feature_extraction.text", "TfidfTransformer"),
    ("sklearn.feature_extraction.text", "TfidfVectorizer"),
})


class _RestrictedUnpickler(pickle.Unpickler):
    """Unpickler restricted strictly to allowlisted NumPy/Pandas/SciPy/Scikit-Learn symbols."""

    def find_class(self, module: str, name: str) -> Any:
        if (module, name) not in _ALLOWED_PICKLE_GLOBALS:
            raise pickle.UnpicklingError(
                f"Simbol pickle tidak diizinkan diblokir: {module}.{name}"
            )
        return super().find_class(module, name)


def _load_checksum_manifest(models_dir: str) -> Dict[str, str]:
    """Parse and validate SHA-256 checksum manifest located at models/checksums.sha256."""
    manifest_path = os.path.join(models_dir, 'checksums.sha256')
    if os.path.islink(manifest_path):
        raise ValueError("Manifest checksum tidak boleh berupa symlink.")
    checksums: Dict[str, str] = {}
    with open(manifest_path, 'r', encoding='utf-8') as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line or line.startswith('#'):
                continue
            parts = line.split()
            if len(parts) != 2:
                raise ValueError("Format baris manifest checksum tidak valid.")
            digest_hex = parts[0].lower()
            raw_name = parts[1].lstrip('*')
            if not _SHA256_HEX_RE.fullmatch(digest_hex):
                raise ValueError("Digest SHA-256 pada manifest tidak valid.")
            if '/' in raw_name or '\\' in raw_name or raw_name in ('', '.', '..'):
                raise ValueError("Nama berkas pada manifest checksum tidak valid.")
            if raw_name in checksums:
                raise ValueError(f"Entri duplikat pada manifest untuk '{raw_name}'.")
            checksums[raw_name] = digest_hex
    return checksums


def _verify_file_sha256(filepath: str, expected_hex: str) -> bool:
    """Verify a local file's SHA-256 digest using constant-time comparison."""
    if not _SHA256_HEX_RE.fullmatch(expected_hex.lower()):
        return False
    hasher = hashlib.sha256()
    with open(filepath, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            hasher.update(chunk)
    return hmac.compare_digest(hasher.hexdigest().lower(), expected_hex.lower())


def _safe_load_verified_pickle(models_dir: str, filename: str, expected_hashes: Dict[str, str]) -> Any:
    """Read once, verify SHA-256 digest, and deserialize via _RestrictedUnpickler (no TOCTOU)."""
    if (
        not filename
        or os.path.basename(filename) != filename
        or '/' in filename
        or '\\' in filename
        or filename in ('.', '..')
    ):
        raise ValueError("Nama berkas artefak model tidak valid.")
    expected_hex = expected_hashes.get(filename)
    if not expected_hex or not _SHA256_HEX_RE.fullmatch(expected_hex.lower()):
        raise ValueError(f"Checksum untuk '{filename}' tidak ditemukan di models/checksums.sha256.")
    filepath = os.path.join(models_dir, filename)
    if os.path.islink(filepath):
        raise ValueError(f"Berkas model '{filename}' tidak boleh berupa symlink.")
    with open(filepath, 'rb') as f:
        raw_bytes = f.read()
    actual_hex = hashlib.sha256(raw_bytes).hexdigest().lower()
    if not hmac.compare_digest(actual_hex, expected_hex.lower()):
        raise ValueError(f"Integritas checksum SHA-256 gagal untuk '{filename}'.")
    return _RestrictedUnpickler(io.BytesIO(raw_bytes)).load()


# True lazy-loaded model & ML module state guarded by reentrant lock
_model_lock = threading.RLock()
_models_loaded: bool = False
np: Any = None
pd: Any = None
csr_matrix: Any = None
TfidfVectorizer: Any = None
linear_kernel: Any = None
df: Optional[pd.DataFrame] = None
tfidf_matrix: Optional[csr_matrix] = None
tfidf_vectorizer: Optional[TfidfVectorizer] = None
indices: Optional[pd.Series] = None
_title_search_entries: Optional[Tuple[Tuple[str, str, int, Tuple[str, ...]], ...]] = None
_title_entries_by_len: Optional[Dict[int, Tuple[Tuple[str, str, int, Tuple[str, ...]], ...]]] = None
_title_index_df_id: Optional[int] = None
_valid_row_mask: Optional[Any] = None
_valid_pos_set: Optional[frozenset] = None


def _build_title_search_index(df_target: pd.DataFrame) -> None:
    """Build catalog quarantine mask, valid position set, and title search index once after load."""
    global _title_search_entries, _title_entries_by_len, _title_index_df_id, _valid_row_mask, _valid_pos_set
    valid_mask = _compute_valid_row_mask(df_target)
    entries: List[Tuple[str, str, int, Tuple[str, ...]]] = []
    buckets: Dict[int, List[Tuple[str, str, int, Tuple[str, ...]]]] = {}
    seen_names: set = set()
    valid_positions: List[int] = []
    raw_names = df_target['name'].tolist() if 'name' in df_target.columns else []
    for pos, (is_valid, raw_name) in enumerate(zip(valid_mask, raw_names)):
        if not is_valid:
            continue
        valid_positions.append(pos)
        name = str(raw_name)
        if name in seen_names:
            continue
        seen_names.add(name)
        name_lower = name.lower()
        n_len = len(name_lower)
        words = tuple(re.findall(r'\w+', name_lower))
        entry = (name, name_lower, n_len, words)
        entries.append(entry)
        buckets.setdefault(n_len, []).append(entry)
    _valid_row_mask = valid_mask
    _valid_pos_set = frozenset(valid_positions)
    _title_search_entries = tuple(entries)
    _title_entries_by_len = {length: tuple(items) for length, items in buckets.items()}
    _title_index_df_id = id(df_target)
    _cached_compute_recommendations.cache_clear()
    _cached_fuzzy_not_found.cache_clear()
    _cached_search_suggestions.cache_clear()


def load_model_artifacts(
    base_dir: str = BASE_DIR
) -> Tuple[Optional[pd.DataFrame], Optional[csr_matrix], Optional[TfidfVectorizer], Optional[pd.Series]]:
    """Lazily import ML libraries under lock and load model artifacts after SHA-256 verification.

    Args:
        base_dir (str, optional): Root directory containing the models folder. Defaults to BASE_DIR.

    Returns:
        Tuple[Optional[pd.DataFrame], Optional[csr_matrix], Optional[TfidfVectorizer], Optional[pd.Series]]:
            Loaded DataFrame, Sparse TF-IDF CSR Matrix, fitted Vectorizer, and Title-to-Index Series.
    """
    global np, pd, csr_matrix, TfidfVectorizer, linear_kernel
    print("[LAZY LOADING] Memverifikasi checksum SHA-256 dan memuat file model .pkl ke dalam RAM peladen...")
    loaded_df = None
    loaded_matrix = None
    loaded_vec = None
    loaded_indices = None

    try:
        with _model_lock:
            if (
                np is None
                or pd is None
                or csr_matrix is None
                or TfidfVectorizer is None
                or linear_kernel is None
            ):
                import numpy as _np
                import pandas as _pd
                from scipy.sparse import csr_matrix as _csr_matrix
                from sklearn.feature_extraction.text import TfidfVectorizer as _TfidfVectorizer
                from sklearn.metrics.pairwise import linear_kernel as _linear_kernel

                np = _np
                pd = _pd
                csr_matrix = _csr_matrix
                TfidfVectorizer = _TfidfVectorizer
                linear_kernel = _linear_kernel

        models_dir = os.path.join(base_dir, 'models')
        expected_hashes = _load_checksum_manifest(models_dir)
        loaded_df = _safe_load_verified_pickle(models_dir, 'game_data.pkl', expected_hashes)
        loaded_matrix = _safe_load_verified_pickle(models_dir, 'tfidf_matrix.pkl', expected_hashes)
        loaded_vec = _safe_load_verified_pickle(models_dir, 'tfidf_vectorizer.pkl', expected_hashes)
        loaded_indices = _safe_load_verified_pickle(models_dir, 'indices.pkl', expected_hashes)
        print("[OK] Model dan data sparse TF-IDF berhasil diverifikasi & dimuat ke RAM peladen!")
    except Exception as e:
        print(f"[ERROR] Error memverifikasi/memuat file model .pkl: {e}")
        print("Harap pastikan file models/*.pkl dan models/checksums.sha256 valid.")

    return loaded_df, loaded_matrix, loaded_vec, loaded_indices


def ensure_models_loaded(base_dir: str = BASE_DIR) -> bool:
    """Lazily verify SHA-256 and load model artifacts once using double-checked locking."""
    global df, tfidf_matrix, tfidf_vectorizer, indices, _models_loaded
    if _models_loaded and df is not None and tfidf_matrix is not None and tfidf_vectorizer is not None:
        return True
    with _model_lock:
        if _models_loaded and df is not None and tfidf_matrix is not None and tfidf_vectorizer is not None:
            return True
        loaded_df, loaded_matrix, loaded_vec, loaded_indices = load_model_artifacts(base_dir=base_dir)
        if loaded_df is not None and loaded_matrix is not None and loaded_vec is not None:
            df = loaded_df
            tfidf_matrix = loaded_matrix
            tfidf_vectorizer = loaded_vec
            indices = loaded_indices
            _build_title_search_index(loaded_df)
            _models_loaded = True
            return True
        return False


_EDITION_CORE_TERMS = (
    r"game\s+of\s+the\s+year|"
    r"director['’]?s?\s+cut|"
    r"definitive|"
    r"remastered|"
    r"remaster|"
    r"complete|"
    r"deluxe|"
    r"ultimate|"
    r"goty|"
    r"edition|"
    r"bundle|"
    r"pack"
)
_EDITION_QUALIFIERS = (
    r"(?:dlc|expansion|starter|season|soundtrack|ost|digital|gold|silver|platinum|"
    r"special|anniversary|collector['’]?s?|enhanced|extended|legendary|royal|"
    r"expanded|standard|hd|super|franchise|collection|trilogy|anthology)"
)
_TRAILING_BRACKETED_EDITION_RE = re.compile(
    rf"[\s:\-–—/|+]*(?:\(|\[)\s*(?:(?:{_EDITION_QUALIFIERS}|{_EDITION_CORE_TERMS})[\s:\-–—/|+]*)+(?:\)|\])\s*$",
    flags=re.IGNORECASE
)
_TRAILING_EDITION_SUFFIX_RE = re.compile(
    rf"(?:[\s:\-–—/|+]+|\b)(?:{_EDITION_QUALIFIERS}[\s:\-–—/|+]+)*(?:{_EDITION_CORE_TERMS})\s*$",
    flags=re.IGNORECASE
)


def normalize_title_for_dedup(title: str) -> str:
    """Normalize a game title by stripping trailing edition, bundle, or pack suffixes.

    Used before Levenshtein comparison so long edition variants (e.g., 'Definitive Edition',
    'Game of the Year Edition', 'GOTY', 'Remastered', "Director's Cut", 'DLC Bundle') map
    to the same base game title while preserving standalone titles.
    """
    cleaned = re.sub(r'[™®©]', '', normalize_text_field(title, '')).lower()
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()
    if not cleaned:
        return ""

    base = cleaned
    while True:
        updated = _TRAILING_BRACKETED_EDITION_RE.sub('', base)
        updated = _TRAILING_EDITION_SUFFIX_RE.sub('', updated)
        updated = re.sub(r'[\s:\-–—/|+]+$', '', updated).strip()
        if not updated or updated == base:
            break
        base = updated

    return base if base else cleaned


def calc_edit_distance_ratio(title1: str, title2: str) -> float:
    """Calculate normalized Levenshtein edit distance ratio between two edition-normalized titles.

    Used by the diversification filter to prune consecutive sequels and duplicate
    editions (e.g., 'Elden Ring' vs 'Elden Ring Deluxe Edition'). A ratio below 0.3
    indicates greater than 70% string similarity.

    Args:
        title1 (str): First game title string.
        title2 (str): Second game title string.

    Returns:
        float: Normalized edit distance between 0.0 (identical) and 1.0 (completely distinct).
    """
    t1 = normalize_title_for_dedup(title1)
    t2 = normalize_title_for_dedup(title2)
    max_len = max(len(t1), len(t2))
    if max_len == 0:
        return 0.0
    dist = Levenshtein.distance(t1, t2)
    return dist / max_len


def _find_exact_match_pos(
    query_lower: str,
    df_target: pd.DataFrame,
    indices_map: Optional[pd.Series]
) -> Optional[int]:
    """Locate positional row index for an exact valid title match using prebuilt indices lookup.

    Handles scalar labels and duplicate-title Series entries from indices.pkl, skips quarantined
    rows, and falls back to DataFrame comparison only when indices_map is absent or out of sync.
    """
    if df_target is None or df_target.empty or not query_lower:
        return None

    if indices_map is not None:
        if query_lower in indices_map.index:
            matched = indices_map.loc[query_lower]
            labels = list(matched.iloc[:]) if hasattr(matched, 'iloc') else [matched]
            for label in labels:
                if label not in df_target.index:
                    continue
                raw_pos = df_target.index.get_loc(label)
                if isinstance(raw_pos, (int, np.integer)):
                    positions = [int(raw_pos)]
                elif isinstance(raw_pos, slice):
                    positions = list(range(*raw_pos.indices(len(df_target))))
                elif isinstance(raw_pos, (list, tuple)):
                    positions = [int(p) for p in raw_pos]
                else:
                    positions = [int(p) for p in np.flatnonzero(raw_pos)]
                for pos_int in positions:
                    if not _is_valid_pos(pos_int, df_target):
                        continue
                    matched_name = normalize_text_field(df_target.iloc[pos_int].get('name', ''), '').lower()
                    if matched_name == query_lower:
                        return pos_int
            if len(indices_map) == len(df_target):
                return None
        elif len(indices_map) == len(df_target):
            # indices_map covers the active dataset; skip O(N) exact scan on miss
            return None

    valid_mask = _get_valid_row_mask(df_target)
    name_eq = df_target['name'].fillna('').str.lower().to_numpy() == query_lower
    matched_positions = np.flatnonzero(valid_mask & name_eq)
    if len(matched_positions) == 0:
        return None
    return int(matched_positions[0])


def _resolve_target_game_pos(
    query_clean: str,
    df_target: pd.DataFrame,
    indices_map: Optional[pd.Series],
    fuzzy_finder: Any = None
) -> Tuple[Optional[int], Optional[str], List[str]]:
    """Resolve query text to a positional DataFrame index with substring and fuzzy fallbacks."""
    target_pos = _find_exact_match_pos(query_clean, df_target, indices_map)
    if target_pos is not None:
        return target_pos, None, []

    sub_matches = _rank_substring_matches(df_target, query_clean)
    if not sub_matches.empty:
        return int(df_target.index.get_loc(sub_matches.index[0])), None, []

    closest_candidates = (
        list(fuzzy_finder(query_clean))
        if fuzzy_finder is not None
        else fuzzy_find_closest_titles(query_clean, df_target, limit=5)
    )
    if closest_candidates:
        best_match = closest_candidates[0]
        dist = Levenshtein.distance(query_clean, best_match.lower())
        if dist <= (2 if len(query_clean) >= 5 else 1):
            corrected_pos = _find_exact_match_pos(best_match.lower(), df_target, indices_map)
            if corrected_pos is None:
                corrected_sub = _rank_substring_matches(df_target, best_match.lower())
                if not corrected_sub.empty:
                    corrected_pos = int(df_target.index.get_loc(corrected_sub.index[0]))
            if corrected_pos is not None:
                return corrected_pos, query_clean, []
        return None, None, closest_candidates

    return None, None, []


def _score_fuzzy_candidate(
    query_lower: str,
    name_lower: str,
    max_distance: int,
    q_words: List[str],
    n_words: Optional[Union[Tuple[str, ...], List[str]]],
    max_allowed_word_dist: int
) -> Optional[int]:
    """Return edit distance if candidate qualifies via full-title or token-level match, else None."""
    dist = Levenshtein.distance(query_lower, name_lower, score_cutoff=max_distance)
    if dist <= max_distance:
        return dist
    if not q_words:
        return None
    resolved_words = n_words if n_words is not None else re.findall(r'\w+', name_lower)
    if len(resolved_words) != len(q_words):
        return None
    total_word_dist = 0
    for qw, nw in zip(q_words, resolved_words):
        remaining = max_allowed_word_dist - total_word_dist
        total_word_dist += Levenshtein.distance(qw, nw, score_cutoff=remaining)
        if total_word_dist > max_allowed_word_dist:
            return None
    return total_word_dist


def fuzzy_find_closest_titles(
    query: str,
    df_target: Optional[pd.DataFrame],
    limit: int = 7,
    max_distance_ratio: float = 0.35
) -> List[str]:
    """Find closest game titles using Levenshtein distance and token-level matching.

    Acts as a typo-tolerant fallback when exact or substring matching yields no results.

    Args:
        query (str): Cleaned search term.
        df_target (Optional[pd.DataFrame]): Game dataset DataFrame containing the 'name' column.
        limit (int, optional): Maximum number of suggested titles. Defaults to 7.
        max_distance_ratio (float, optional): Tolerable edit ratio threshold. Defaults to 0.35.

    Returns:
        List[str]: List of closest matching game titles ordered by similarity.
    """
    if df_target is None or not query:
        return []

    query_lower = query.lower().strip()[:50]
    q_len = len(query_lower)
    if q_len == 0:
        return []

    raw_q_words = [w for w in re.findall(r'\w+', query_lower) if len(w) >= 2]
    active_q_words = raw_q_words if 2 <= len(raw_q_words) <= 6 else []
    max_allowed_word_dist = sum(1 if len(qw) <= 4 else 2 for qw in active_q_words)

    if q_len <= 3:
        max_distance = 1
    elif q_len <= 6:
        max_distance = 2
    else:
        max_distance = min(12, max(2, int(q_len * max_distance_ratio)))

    max_len_diff = max(max_distance + 3, int(q_len * 0.5))
    min_target_len = max(1, q_len - max_len_diff)
    max_target_len = q_len + max_len_diff

    candidates: List[Tuple[str, int]] = []
    if _title_entries_by_len is not None and _title_index_df_id == id(df_target):
        for bucket_len in range(min_target_len, max_target_len + 1):
            bucket = _title_entries_by_len.get(bucket_len)
            if not bucket:
                continue
            for name, name_lower, _, n_words in bucket:
                score = _score_fuzzy_candidate(
                    query_lower, name_lower, max_distance, active_q_words, n_words, max_allowed_word_dist
                )
                if score is not None:
                    candidates.append((name, score))
    else:
        valid_df = df_target[_get_valid_row_mask(df_target)]
        for raw_name in valid_df['name'].dropna().unique():
            name = str(raw_name)
            name_lower = name.lower()
            n_len = len(name_lower)
            if n_len < min_target_len or n_len > max_target_len:
                continue
            score = _score_fuzzy_candidate(
                query_lower, name_lower, max_distance, active_q_words, None, max_allowed_word_dist
            )
            if score is not None:
                candidates.append((name, score))

    candidates.sort(key=lambda x: (x[1], abs(len(x[0]) - q_len)))

    seen: set = set()
    result: List[str] = []
    for name, _ in candidates:
        if name not in seen:
            seen.add(name)
            result.append(name)
            if len(result) >= limit:
                break
    return result


def _compute_shared_feature_contributions(
    prod: Any,
    vocab: Dict[str, int],
    common_genres: List[str],
    common_tags: List[str]
) -> List[Dict[str, Any]]:
    """Compute non-double-counted TF-IDF contributions and relative percentages for shared labels.

    When a token appears across multiple shared genre/tag labels (e.g. 'action' in Genre 'Action'
    and Tag 'Action RPG'), its TF-IDF dot-product weight is split evenly across those labels so
    total attributed score never exceeds the unique shared tokens' actual TF-IDF product mass.
    """
    labeled_tokens: List[Tuple[str, str, List[str]]] = []
    for category, labels in (('genres', common_genres), ('tags', common_tags)):
        for label in labels:
            unique_tokens = sorted({
                tok for tok in re.findall(r'\w+', label.lower()) if tok in vocab
            })
            labeled_tokens.append((category, label, unique_tokens))

    token_label_counts: Dict[str, int] = {}
    for _, _, tokens in labeled_tokens:
        for tok in tokens:
            token_label_counts[tok] = token_label_counts.get(tok, 0) + 1

    all_contributions: List[Dict[str, Any]] = []
    for category, name, tokens in labeled_tokens:
        score = sum(
            float(prod[0, vocab[tok]]) / token_label_counts[tok]
            for tok in tokens
        )
        all_contributions.append({
            'category': category,
            'name': name,
            'score': score,
        })

    all_contributions.sort(key=lambda x: x['score'], reverse=True)

    total_score = sum(item['score'] for item in all_contributions)
    if total_score > 0:
        for item in all_contributions:
            item['pct'] = round((item['score'] / total_score) * 100)
    else:
        for item in all_contributions:
            item['pct'] = 0

    return all_contributions


def _build_xai_narrative(
    cand_name: str,
    top_items: List[Dict[str, Any]]
) -> Tuple[str, str]:
    """Build deterministic bilingual XAI explanations clarifying relative genre/tag contributions."""
    variant_idx = zlib.crc32(cand_name.encode('utf-8')) % 4
    top_genres_str = ", ".join(item['name'] for item in top_items if item['category'] == 'genres')
    top_tags_str = ", ".join(item['name'] for item in top_items if item['category'] == 'tags')

    if top_genres_str and top_tags_str:
        templates_id = [
            f"Game ini direkomendasikan karena berbagi Genre {top_genres_str} serta Tag {top_tags_str} dengan game pilihan Anda; persentase menunjukkan kontribusi relatif dari fitur genre & tag bersama (bukan total keseluruhan cosine similarity).",
            f"Kemiripan pada Genre {top_genres_str} dan Tag {top_tags_str} menjadi pendorong utama rekomendasi ini; persentase fitur menggambarkan kontribusi relatif dari fitur genre & tag bersama, bukan total keseluruhan cosine similarity.",
            f"Genre {top_genres_str} dan Tag {top_tags_str} pada game ini selaras dengan preferensi game Anda; angka persentase menyatakan kontribusi relatif dari fitur genre & tag bersama (terpisah dari total skor cosine similarity).",
            f"Kecocokan kuat terdeteksi pada Genre {top_genres_str} dan Tag {top_tags_str}; persentase pada tiap label mencerminkan kontribusi relatif dari fitur genre & tag bersama, bukan keseluruhan nilai cosine similarity."
        ]
        templates_en = [
            f"This game is recommended because it shares the {top_genres_str} Genre and {top_tags_str} Tags with your selected game; feature percentages show the relative contribution of shared genre & tag features (not total cosine similarity).",
            f"Similarity in the {top_genres_str} Genre and {top_tags_str} Tags drives this recommendation; listed percentages reflect the relative contribution among shared genre & tag features rather than overall cosine similarity.",
            f"The {top_genres_str} Genre and {top_tags_str} Tags align directly with your reference game; feature percentages indicate the relative contribution of shared genre & tag features (separate from total cosine similarity).",
            f"Strong shared elements were found in the {top_genres_str} Genre and {top_tags_str} Tags; badge percentages represent the relative contribution of shared genre & tag features, not overall cosine similarity."
        ]
    elif top_genres_str:
        templates_id = [
            f"Game ini direkomendasikan karena memiliki kesamaan Genre {top_genres_str} dengan game pilihan Anda; persentase menunjukkan kontribusi relatif dari fitur genre & tag bersama (bukan total keseluruhan cosine similarity).",
            f"Kesamaan pada Genre {top_genres_str} menjadi faktor utama rekomendasi game ini; angka persentase mencerminkan kontribusi relatif dari fitur genre & tag bersama, bukan total skor cosine similarity.",
            f"Unsur Genre {top_genres_str} pada game ini selaras dengan karakteristik game yang Anda cari; persentase fitur menunjukkan kontribusi relatif dari fitur genre & tag bersama (terpisah dari total cosine similarity).",
            f"Sistem menemukan kecocokan kuat pada Genre {top_genres_str} dibanding game utama; persentase pada label menyatakan kontribusi relatif dari fitur genre & tag bersama, bukan total keseluruhan cosine similarity."
        ]
        templates_en = [
            f"This game is recommended because it shares the {top_genres_str} Genre with your selected game; feature percentages show the relative contribution of shared genre & tag features (not total cosine similarity).",
            f"Shared characteristics in the {top_genres_str} Genre are the main factor behind this recommendation; listed percentages reflect the relative contribution of shared genre & tag features rather than total cosine similarity.",
            f"The {top_genres_str} Genre elements closely match your selected game; feature percentages represent the relative contribution among shared genre & tag features (separate from overall cosine similarity).",
            f"Our system identified strong genre alignment around {top_genres_str}; percentages indicate the relative contribution of shared genre & tag features, not total cosine similarity."
        ]
    elif top_tags_str:
        templates_id = [
            f"Game ini direkomendasikan karena memiliki kesamaan Tag {top_tags_str} dengan game pilihan Anda; persentase menunjukkan kontribusi relatif dari fitur genre & tag bersama (bukan total keseluruhan cosine similarity).",
            f"Kesamaan pada Tag {top_tags_str} menjadi penentu utama rekomendasi game ini; angka persentase mencerminkan kontribusi relatif dari fitur genre & tag bersama, bukan total skor cosine similarity.",
            f"Pengelompokan Tag {top_tags_str} pada game ini sangat sejalan dengan game pilihan Anda; persentase fitur menunjukkan kontribusi relatif dari fitur genre & tag bersama (terpisah dari total cosine similarity).",
            f"Sistem mendeteksi keterikatan tema yang kuat pada Tag {top_tags_str}; persentase pada label menyatakan kontribusi relatif dari fitur genre & tag bersama, bukan total keseluruhan cosine similarity."
        ]
        templates_en = [
            f"This game is recommended because it shares the {top_tags_str} Tags with your selected game; feature percentages show the relative contribution of shared genre & tag features (not total cosine similarity).",
            f"Key matching elements in {top_tags_str} Tags drive this recommendation; listed percentages reflect the relative contribution of shared genre & tag features rather than total cosine similarity.",
            f"The {top_tags_str} Tags align strongly with your reference game; feature percentages represent the relative contribution among shared genre & tag features (separate from overall cosine similarity).",
            f"Our system detected solid thematic alignment around {top_tags_str} Tags; percentages indicate the relative contribution of shared genre & tag features, not total cosine similarity."
        ]
    else:
        templates_id = [
            "Game ini direkomendasikan berdasarkan kemiripan teks deskripsi & fitur konten keseluruhan (tidak ada label genre atau tag identik yang dibagi bersama).",
            "Kemiripan karakteristik umum pada deskripsi konten menjadi dasar rekomendasi ini karena tidak ada fitur genre atau tag yang identik.",
            "Sistem mencocokkan profil keseluruhan deskripsi game ini dengan game referensi Anda meskipun tidak memiliki label genre atau tag bersama.",
            "Rekomendasi ini didasarkan pada kesamaan narasi dan mekanisme pada teks konten keseluruhan tanpa irisan langsung pada label genre atau tag."
        ]
        templates_en = [
            "This game is recommended based on overall content and description similarity (no identical shared genre or tag labels were found).",
            "Overall text and feature similarity drives this recommendation as there are no overlapping genre or tag labels.",
            "The system matched the general description profile with your reference game despite having no shared genre or tag labels.",
            "This recommendation is derived from shared narrative and gameplay text features without direct genre or tag label overlap."
        ]

    return templates_id[variant_idx], templates_en[variant_idx]


def _format_xai_payload(
    all_contributions: List[Dict[str, Any]],
    cand_name: str
) -> Dict[str, Any]:
    """Format contribution records into the canonical XAI payload structure."""
    top_items = all_contributions[:3]
    other_items = all_contributions[3:]

    top_features: Dict[str, List[Dict[str, Any]]] = {"genres": [], "tags": []}
    for item in top_items:
        top_features[item['category']].append({
            "name": item['name'],
            "score": round(float(item['score']), 4),
            "pct": item['pct'],
        })

    other_features: Dict[str, List[Dict[str, Any]]] = {"genres": [], "tags": []}
    for item in other_items:
        other_features[item['category']].append({
            "name": item['name'],
            "score": round(float(item['score']), 4),
            "pct": item['pct'],
        })

    xai_text_id, xai_text_en = _build_xai_narrative(cand_name, top_items)
    return {
        "top_matching_genres": [g['name'] for g in all_contributions if g['category'] == 'genres'][:3],
        "top_matching_tags": [t['name'] for t in all_contributions if t['category'] == 'tags'][:5],
        "top_features": top_features,
        "other_features": other_features,
        "xai_text_id": xai_text_id,
        "xai_text_en": xai_text_en,
        "dynamic_text": xai_text_id,
    }


def extract_tfidf_xai_explanation(
    target_pos: int,
    cand_pos: int,
    target_row: pd.Series,
    cand_row: pd.Series
) -> Dict[str, Any]:
    """Extract granular feature-level XAI rationale via TF-IDF dot-product element multiplication.

    Decomposes shared genre & tag TF-IDF token contributions without double-counting tokens
    across overlapping labels, returning relative contributions and bilingual explanations.

    Args:
        target_pos (int): Positional integer index of the query game in the TF-IDF matrix.
        cand_pos (int): Positional integer index of the recommended game in the TF-IDF matrix.
        target_row (pd.Series): DataFrame row of the query game.
        cand_row (pd.Series): DataFrame row of the recommended candidate game.

    Returns:
        Dict[str, Any]: Dictionary containing top matching features, scores, percentages,
            and bilingual narrative explanations (ID & EN).
    """
    cand_name = normalize_text_field(cand_row.get('name', '') if hasattr(cand_row, 'get') else '', '')
    if tfidf_matrix is None or tfidf_vectorizer is None:
        return _format_xai_payload([], cand_name)

    q_genres = parse_delimited_list(target_row.get('genres', '') if hasattr(target_row, 'get') else '')
    c_genres = parse_delimited_list(cand_row.get('genres', '') if hasattr(cand_row, 'get') else '')
    q_genres_lower = {g.lower() for g in q_genres}
    common_genres = [g for g in c_genres if g.lower() in q_genres_lower]

    q_tags = parse_delimited_list(target_row.get('tags', '') if hasattr(target_row, 'get') else '')
    c_tags = parse_delimited_list(cand_row.get('tags', '') if hasattr(cand_row, 'get') else '')
    q_tags_lower = {t.lower() for t in q_tags}
    common_tags = [t for t in c_tags if t.lower() in q_tags_lower]

    if not common_genres and not common_tags:
        return _format_xai_payload([], cand_name)

    prod = tfidf_matrix[target_pos].multiply(tfidf_matrix[cand_pos])
    vocab = tfidf_vectorizer.vocabulary_
    all_contributions = _compute_shared_feature_contributions(prod, vocab, common_genres, common_tags)
    return _format_xai_payload(all_contributions, cand_name)


def get_corpus_word_count(row: pd.Series) -> int:
    """Calculate total token count within combined game corpus fields.

    Args:
        row (pd.Series): Single game record from metadata DataFrame.

    Returns:
        int: Number of discrete words across descriptions, genres, and tags.
    """
    getter = row.get if hasattr(row, 'get') else (lambda k, d='': d)
    desc = normalize_text_field(getter('short_description', ''), '')
    if not desc:
        desc = normalize_text_field(getter('detailed_description', ''), '')
    genres = normalize_delimited_field(getter('genres', '')).replace(';', ' ')
    tags = normalize_delimited_field(getter('tags', '')).replace(';', ' ')
    text = f"{desc} {genres} {tags}".strip()
    return len([w for w in text.split() if w])


def check_is_sparse_corpus(row: pd.Series) -> bool:
    """Verify if a game entry suffers from sparse or insufficient metadata.

    Args:
        row (pd.Series): Single game metadata row.

    Returns:
        bool: True if descriptions are missing or total token count is under 15.
    """
    getter = row.get if hasattr(row, 'get') else (lambda k, d='': d)
    both_empty = (
        not normalize_text_field(getter('short_description', ''), '')
        and not normalize_text_field(getter('detailed_description', ''), '')
    )
    return bool(both_empty or get_corpus_word_count(row) < 15)


def _rank_recommendation_candidates(
    target_pos: int,
    df_target: pd.DataFrame,
    matrix: csr_matrix,
    max_candidates: int = 100
) -> Tuple[List[Dict[str, Any]], float, float, float]:
    """Compute raw cosine scores, apply sparse soft penalty, and rank with 3-decimal tie-breaker."""
    t_cos_start = time.time()
    query_vec = matrix[target_pos]
    sim_scores = linear_kernel(query_vec, matrix).flatten()
    t_cosine_dur = time.time() - t_cos_start

    is_sparse_arr = (
        df_target['is_sparse_corpus'].fillna(False).astype(bool).values
        if 'is_sparse_corpus' in df_target.columns
        else np.zeros(len(df_target), dtype=bool)
    )
    pos_rev_arr = (
        pd.to_numeric(df_target['positive_reviews'], errors='coerce').fillna(0.0).values
        if 'positive_reviews' in df_target.columns
        else np.zeros(len(df_target), dtype=float)
    )

    t_sparse_start = time.time()
    target_is_sparse = bool(is_sparse_arr[target_pos]) if 0 <= target_pos < len(is_sparse_arr) else False
    sparse_penalty_factor = 0.90 if target_is_sparse else 0.75
    penalty_factors = np.where(is_sparse_arr, sparse_penalty_factor, 1.00)
    final_ranking_scores = sim_scores * penalty_factors
    t_sparse_dur = time.time() - t_sparse_start

    valid_mask = _get_valid_row_mask(df_target)
    if len(valid_mask) == len(final_ranking_scores):
        final_ranking_scores[~valid_mask] = -1.0
    final_ranking_scores[target_pos] = -1.0

    # Round primary sort key to 3 decimals so positive_reviews breaks near-ties (< 0.001)
    # while preserving exact raw cosine scores for display and XAI computation.
    t_sort_start = time.time()
    primary_rank_key = np.round(final_ranking_scores, 3)
    sorted_indices = np.lexsort((pos_rev_arr, primary_rank_key))[::-1]
    t_sort_dur = time.time() - t_sort_start

    candidates: List[Dict[str, Any]] = []
    for idx in sorted_indices[:max_candidates]:
        idx_int = int(idx)
        if idx_int == target_pos or final_ranking_scores[idx_int] < 0:
            break
        candidates.append({
            'index': idx_int,
            'sim_score': float(sim_scores[idx_int]),
            'final_score': float(final_ranking_scores[idx_int]),
            'is_sparse_corpus': bool(is_sparse_arr[idx_int]),
            'positive_reviews': float(pos_rev_arr[idx_int]),
        })

    return candidates, t_cosine_dur, t_sparse_dur, t_sort_dur


def _is_duplicate_or_variant(
    cand_name: str,
    accepted_titles: List[str],
    threshold: float = 0.3
) -> bool:
    """Return True if cand_name is a close sequel or edition variant of any accepted title."""
    return any(
        calc_edit_distance_ratio(cand_name, acc_title) < threshold
        for acc_title in accepted_titles
    )


def _build_recommendation_item(
    cand: Dict[str, Any],
    cand_row: Any,
    xai_explanation: Dict[str, Any],
    target_is_sparse: bool = False
) -> Dict[str, Any]:
    """Build normalized recommendation dictionary preserving API and Jinja2 template keys."""
    meta = normalize_game_metadata(cand_row)
    sim_score_raw = safe_float(cand.get('sim_score', 0.0), 0.0)
    sim_percentage = round(sim_score_raw * 100, 1)
    sim_score_val = round(sim_score_raw, 2)
    cand_is_sparse = bool(cand.get('is_sparse_corpus', False))
    is_sparse_match = bool(target_is_sparse or cand_is_sparse)

    return {
        'game_title': meta['name'],
        'steam_appid': meta['steam_appid'],
        'name': meta['name'],
        'price': meta['price'],
        'genres': meta['genres'],
        'tags': meta['tags'],
        'header_image': meta['header_image'],
        'short_description': meta['short_description'],
        'detailed_description': meta['detailed_description'],
        'rating_score': meta['rating_score'],
        'rating': meta['rating'],
        'positive_reviews': meta['positive_reviews'],
        'total_reviews': meta['total_reviews'],
        'similarity_score': sim_score_val,
        'similarity_percentage': sim_percentage,
        'similarity_pct': safe_int(round(sim_percentage), 0),
        'cosine_score': f"{sim_score_val:.2f}",
        'is_sparse_corpus': cand_is_sparse,
        'is_sparse_match': is_sparse_match,
        'top_features': xai_explanation['top_features'],
        'other_features': xai_explanation['other_features'],
        'xai_text_id': xai_explanation['xai_text_id'],
        'xai_text_en': xai_explanation['xai_text_en'],
        'xai_explanation': xai_explanation,
        'explanation_en': xai_explanation['xai_text_en'],
    }


def _build_target_game_payload(
    target_row: Any,
    target_is_sparse: Optional[bool] = None,
    target_is_zero_vector: bool = False
) -> Dict[str, Any]:
    """Build normalized target game dictionary preserving API and Jinja2 template keys."""
    meta = normalize_game_metadata(target_row)
    resolved_sparse = (
        check_is_sparse_corpus(target_row)
        if target_is_sparse is None
        else bool(target_is_sparse)
    )
    return {
        **meta,
        'similarity_score': 100.0,
        'is_sparse_corpus': resolved_sparse,
        'target_is_sparse': resolved_sparse,
        'target_is_zero_vector': bool(target_is_zero_vector),
        'explanation': "Game target pencarian utama.",
    }


def _apply_tight_cluster_flags(recommendations: List[Dict[str, Any]]) -> None:
    """Flag recommendations belonging to a tight top-similarity cluster (<= 1.5 pp spread)."""
    if not recommendations:
        return
    max_sim_pct = max(r['similarity_percentage'] for r in recommendations)
    tight_count = sum(
        1 for r in recommendations if (max_sim_pct - r['similarity_percentage']) <= 1.5
    )
    is_tight_group = tight_count >= 3
    for r in recommendations:
        r['is_tight_cluster'] = bool(
            is_tight_group and (max_sim_pct - r['similarity_percentage']) <= 1.5
        )


@lru_cache(maxsize=128)
def _cached_fuzzy_not_found(query_clean: str) -> Tuple[str, ...]:
    """Cache fuzzy suggestions separately so 404 misses never evict valid recommendation cache slots."""
    return tuple(fuzzy_find_closest_titles(query_clean, df, limit=5))


@lru_cache(maxsize=256)
def _cached_compute_recommendations(
    target_pos: int,
    top_n: int = 12
) -> Dict[str, Any]:
    """Compute and cache recommendations strictly for valid resolved target_pos indices."""
    t0 = time.time()
    target_row = df.iloc[target_pos]
    game_target_name = normalize_text_field(target_row.get('name', ''), '')
    target_is_zero_vector = bool(getattr(tfidf_matrix[target_pos], 'nnz', 0) == 0)
    if 'is_sparse_corpus' in df.columns:
        raw_target_sparse = target_row.get('is_sparse_corpus', False)
        target_is_sparse = bool(
            (False if _is_missing_scalar(raw_target_sparse) else raw_target_sparse)
            or target_is_zero_vector
        )
    else:
        target_is_sparse = bool(check_is_sparse_corpus(target_row) or target_is_zero_vector)

    candidates, t_cosine_dur, t_sparse_dur, t_sort_dur = _rank_recommendation_candidates(
        target_pos, df, tfidf_matrix, max_candidates=100
    )

    accepted_recommendations: List[Dict[str, Any]] = []
    accepted_titles: List[str] = [game_target_name]
    t_xai_sum = 0.0
    t_lev_sum = 0.0

    for cand in candidates:
        cand_row = df.iloc[cand['index']]
        cand_name = normalize_text_field(cand_row.get('name', ''), '')

        t_lev_start = time.time()
        is_duplicate = _is_duplicate_or_variant(cand_name, accepted_titles)
        t_lev_sum += (time.time() - t_lev_start)

        if not is_duplicate:
            accepted_titles.append(cand_name)

            t_xai_start = time.time()
            xai_explanation = extract_tfidf_xai_explanation(
                target_pos, cand['index'], target_row, cand_row
            )
            t_xai_sum += (time.time() - t_xai_start)

            accepted_recommendations.append(
                _build_recommendation_item(
                    cand,
                    cand_row,
                    xai_explanation,
                    target_is_sparse=target_is_sparse,
                )
            )

        if len(accepted_recommendations) >= top_n:
            break

    _apply_tight_cluster_flags(accepted_recommendations)
    target_data = _build_target_game_payload(
        target_row,
        target_is_sparse=target_is_sparse,
        target_is_zero_vector=target_is_zero_vector,
    )
    t_end = time.time()

    # Latency profiling log with sanitized target name to prevent log forging
    try:
        safe_log_title = re.sub(r'[\r\n\x00-\x1f\x7f-\x9f]+', ' ', game_target_name)
        print(f"\n=== PROFILING RESULTS FOR {safe_log_title!r} (top_n={top_n}) ===")
        print(f"1. Cosine Similarity   : {t_cosine_dur*1000:.2f} ms")
        print(f"2. Soft Penalty Vector : {t_sparse_dur*1000:.2f} ms")
        print(f"3. Sorting Candidates  : {t_sort_dur*1000:.2f} ms")
        print(f"4. Levenshtein Loop    : {t_lev_sum*1000:.2f} ms")
        print(f"5. XAI Extraction      : {t_xai_sum*1000:.2f} ms")
        print(f"TOTAL EXCLUSIVELY      : {(t_end - t0)*1000:.2f} ms\n")
    except Exception:
        pass

    return {
        'target_game': target_data,
        'recommendations': accepted_recommendations,
        'target_is_sparse': target_is_sparse,
        'target_is_zero_vector': target_is_zero_vector,
    }


def _cached_get_recommendations(
    query_clean: str,
    top_n: int = 12
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Resolve query and retrieve cached recommendations without letting 404 misses evict valid entries."""
    target_pos, corrected_from, fuzzy_suggestions = _resolve_target_game_pos(
        query_clean, df, indices, fuzzy_finder=_cached_fuzzy_not_found
    )
    if target_pos is None:
        return {
            'error_type': 'not_found',
            'fuzzy_suggestions': fuzzy_suggestions
        }, f"Game '{query_clean}' tidak ditemukan dalam sistem kami."

    base_payload = _cached_compute_recommendations(target_pos, top_n)
    return {
        'target_game': base_payload['target_game'],
        'recommendations': base_payload['recommendations'],
        'target_is_sparse': base_payload['target_is_sparse'],
        'target_is_zero_vector': base_payload['target_is_zero_vector'],
        'corrected_from': corrected_from
    }, None


def get_recommendations_data(
    title: str,
    top_n: int = 12
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Public wrapper to fetch recommendations through the in-memory LRU cache.

    Args:
        title (str): Raw or sanitized query game title.
        top_n (int, optional): Recommendation count threshold. Defaults to 12.

    Returns:
        Tuple[Optional[Dict[str, Any]], Optional[str]]: Result payload or error message.
    """
    if not ensure_models_loaded():
        return {'error_type': 'model_unavailable'}, "Layanan rekomendasi sedang tidak tersedia karena model belum dapat dimuat."
    query_clean = sanitize_input(title).lower().strip()
    valid_top_n = parse_valid_top_n(top_n, default=12)
    return _cached_get_recommendations(query_clean, valid_top_n)


@app.route('/', methods=['GET', 'POST'])
@limiter.limit("30 per minute", override_defaults=False)
def home() -> Union[Response, str, Tuple[str, int]]:
    """Handle home page rendering and recommendation queries via GET or POST.

    Returns:
        Union[Response, str, Tuple[str, int]]: Rendered HTML template or response with Cache-Control / status.
    """
    search_query = ""
    error = None
    error_type = None
    target_game = None
    target_is_sparse = False
    target_is_zero_vector = False
    recommendations = None
    status_code = 200

    raw_top_n = request.form.get('top_n') if request.method == 'POST' else request.args.get('top_n')
    # Security: whitelist valid top_n to prevent memory exhaustion / DoS
    top_n = parse_valid_top_n(raw_top_n, default=12)

    if request.method == 'POST':
        search_query = sanitize_input(request.form.get('game_title', ''))
    else:
        search_query = sanitize_input(request.args.get('q', '') or request.args.get('game_title', ''))

    popular_suggestions = ["Elden Ring", "The Witcher 3: Wild Hunt", "Hades", "Palworld", "Baldur's Gate 3", "Grand Theft Auto V"]
    suggestions = None
    corrected_from = None

    if search_query:
        result, error_msg = get_recommendations_data(search_query, top_n=top_n)
        if error_msg:
            error = error_msg
            if isinstance(result, dict) and result.get('error_type') == 'model_unavailable':
                error_type = 'model_unavailable'
                status_code = 503
            elif isinstance(result, dict) and result.get('fuzzy_suggestions'):
                error_type = 'not_found'
                suggestions = result['fuzzy_suggestions']
            else:
                error_type = 'not_found'
                suggestions = popular_suggestions
        else:
            target_game = result['target_game']
            target_is_sparse = bool(result.get('target_is_sparse', False))
            target_is_zero_vector = bool(result.get('target_is_zero_vector', False))
            rec_list = result['recommendations']
            corrected_from = result.get('corrected_from')

            # Prepend target game as index 0 item for Jinja template rendering compatibility
            recommendations = [target_game] + rec_list

    rendered = render_template(
        'index.html',
        search_query=search_query,
        top_n=top_n,
        actual_title=target_game['name'] if target_game else search_query,
        target_game=target_game,
        target_is_sparse=target_is_sparse,
        target_is_zero_vector=target_is_zero_vector,
        json_ld=_build_game_json_ld(target_game) if target_game else None,
        recommendations=recommendations if target_game else None,
        suggestions=suggestions,
        corrected_from=corrected_from,
        error=error,
        error_type=error_type
    )
    if status_code != 200:
        return rendered, status_code
    if request.method in ('GET', 'HEAD') and not request.args:
        response = make_response(rendered)
        response.headers['Cache-Control'] = 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'
        return response
    return rendered


@app.route('/robots.txt', methods=['GET'])
def robots_txt() -> Tuple[str, int, Dict[str, str]]:
    """Serve robots.txt file allowing crawler indexing of root and sitemap.

    Returns:
        Tuple[str, int, Dict[str, str]]: Plain text response, HTTP status, and headers.
    """
    base_url = re.sub(r'[\r\n]', '', _get_safe_base_url())
    content = f"User-agent: *\nAllow: /\nSitemap: {base_url}/sitemap.xml\n"
    return content, 200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    }


@app.route('/sitemap.xml', methods=['GET'])
def sitemap_xml() -> Tuple[str, int, Dict[str, str]]:
    """Serve XML sitemap for search engine optimization and discovery.

    Returns:
        Tuple[str, int, Dict[str, str]]: XML payload, HTTP status code, and Content-Type headers.
    """
    safe_loc = html.escape(f"{_get_safe_base_url()}/", quote=True)
    xml_content = f"""<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>{safe_loc}</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>"""
    return xml_content, 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    }


@lru_cache(maxsize=256)
def _cached_search_suggestions(query: str) -> Tuple[str, ...]:
    """Return cached autocomplete matches using precomputed title index with fuzzy fallback."""
    matches: List[str] = []
    if _title_search_entries is not None and _title_index_df_id == id(df):
        for name, name_lower, _, _ in _title_search_entries:
            if query in name_lower:
                matches.append(name)
                if len(matches) >= 7:
                    break
    elif df is not None:
        valid_df = df[_get_valid_row_mask(df)]
        matches = valid_df[valid_df['name'].fillna('').str.lower().str.contains(query, regex=False, na=False)]['name'].head(7).tolist()

    if not matches and df is not None:
        matches = fuzzy_find_closest_titles(query, df, limit=7)
    return tuple(matches)


@app.route('/api/search-suggestions', methods=['GET'])
@limiter.limit("60 per minute", override_defaults=False)
def api_search_titles() -> Union[Response, Tuple[Response, int]]:
    """Provide title suggestions for frontend search autocomplete.

    Accepts 'term' or 'q' parameter and performs substring search followed by fuzzy fallback.

    Returns:
        Union[Response, Tuple[Response, int]]: JSON array containing up to 7 matching game titles, or 503 on model failure.
    """
    raw_query = request.args.get('term', '').strip() or request.args.get('q', '').strip()
    query = sanitize_input(raw_query).lower()[:50]
    if not query:
        return jsonify([])
    if not ensure_models_loaded() or df is None:
        return jsonify({
            'status': 'error',
            'message': 'Layanan rekomendasi sedang tidak tersedia karena model belum dapat dimuat.'
        }), 503

    return jsonify(list(_cached_search_suggestions(query)))


def _has_excessive_json_depth(raw_bytes: bytes, max_depth: int = 10) -> bool:
    """Reject deeply nested JSON containers before json.loads() to prevent RecursionError DoS."""
    depth = 0
    in_string = False
    escaped = False
    for byte in raw_bytes:
        if in_string:
            if escaped:
                escaped = False
            elif byte == 92:  # '\\'
                escaped = True
            elif byte == 34:  # '"'
                in_string = False
            continue
        if byte == 34:  # '"'
            in_string = True
        elif byte in (123, 91):  # '{' or '['
            depth += 1
            if depth > max_depth:
                return True
        elif byte in (125, 93):  # '}' or ']'
            if depth > 0:
                depth -= 1
    return False


def _parse_recommend_request() -> Tuple[str, int, Optional[Tuple[Response, int]]]:
    """Extract and validate game_title and top_n from GET/POST /api/recommend requests."""
    if request.method == 'POST':
        if request.mimetype != 'application/json':
            return '', 12, (jsonify({
                'status': 'error',
                'message': 'Header Content-Type harus berupa application/json.'
            }), 415)
        raw_body = request.get_data(cache=True)
        if not raw_body or _has_excessive_json_depth(raw_body, max_depth=10):
            return '', 12, (jsonify({
                'status': 'error',
                'message': 'Payload JSON tidak valid atau terlalu dalam.'
            }), 400)
        try:
            raw_json = request.get_json(silent=True)
        except (ValueError, RecursionError, UnicodeDecodeError):
            raw_json = None
        if raw_json is None or not isinstance(raw_json, dict):
            return '', 12, (jsonify({
                'status': 'error',
                'message': 'Payload JSON tidak valid atau harus berupa objek (JSON object).'
            }), 400)
        raw_title = raw_json.get('game_title', '')
        raw_top_n = raw_json.get('top_n')
    else:
        raw_title = request.args.get('q') or request.args.get('game_title', '')
        raw_top_n = request.args.get('top_n')

    top_n = parse_valid_top_n(raw_top_n, default=12)
    game_title = sanitize_input(raw_title)
    if not game_title:
        return '', top_n, (jsonify({
            'status': 'error',
            'message': 'Parameter game_title tidak boleh kosong.'
        }), 400)
    return game_title, top_n, None


def _build_recommend_error_response(result: Any, error_msg: str) -> Tuple[Response, int]:
    """Map recommendation engine error payloads to standardized JSON HTTP responses."""
    is_unavailable = isinstance(result, dict) and result.get('error_type') == 'model_unavailable'
    is_not_found = (isinstance(result, dict) and result.get('error_type') == 'not_found') or ('tidak ditemukan' in error_msg)
    if is_unavailable:
        status_code = 503
    elif is_not_found:
        status_code = 404
    else:
        status_code = 500
    error_payload: Dict[str, Any] = {'status': 'error', 'message': error_msg}
    if status_code == 404:
        error_payload['fuzzy_suggestions'] = result.get('fuzzy_suggestions', []) if isinstance(result, dict) else []
    return jsonify(error_payload), status_code


@app.route('/api/recommend', methods=['GET', 'POST'])
@limiter.limit("30 per minute", override_defaults=False)
def api_recommend() -> Tuple[Response, int]:
    """REST API endpoint returning structured game recommendations and XAI metrics in JSON.

    Supports query parameter 'q' or 'game_title' via GET, as well as JSON body via POST.

    Returns:
        Tuple[Response, int]: JSON response payload accompanied by appropriate HTTP status code.
    """
    game_title, top_n, parse_error = _parse_recommend_request()
    if parse_error is not None:
        return parse_error

    result, error_msg = get_recommendations_data(game_title, top_n=top_n)
    if error_msg:
        return _build_recommend_error_response(result, error_msg)

    return jsonify({
        'status': 'success',
        'data': result
    }), 200


@app.errorhandler(400)
def bad_request_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle malformed requests safely without leaking internals."""
    if request.path.startswith('/api/'):
        return jsonify({'status': 'error', 'message': 'Permintaan tidak valid.'}), 400
    return render_template('index.html', error="Permintaan tidak valid.", error_type='bad_request'), 400


@app.errorhandler(413)
def payload_too_large_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle oversized request payloads cleanly."""
    if request.path.startswith('/api/'):
        return jsonify({'status': 'error', 'message': 'Ukuran payload melebihi batas maksimum yang diizinkan.'}), 413
    return render_template('index.html', error="Ukuran permintaan terlalu besar.", error_type='payload_too_large'), 413


@app.errorhandler(429)
def ratelimit_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle rate limit breach without leaking server internals.

    Args:
        e (Any): Raised exception or error details.

    Returns:
        Tuple[Union[Response, str], int]: JSON response for API or rendered HTML for web.
    """
    if request.path.startswith('/api/'):
        return jsonify({'status': 'error', 'message': 'Batas permintaan terlampaui. Silakan tunggu 1 menit.'}), 429
    return render_template(
        'index.html',
        error="Batas permintaan pencarian terlampaui. Silakan tunggu 1 menit.",
        error_type='rate_limited'
    ), 429


@app.errorhandler(500)
def internal_error_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle internal application errors securely.

    Args:
        e (Any): Raised internal error.

    Returns:
        Tuple[Union[Response, str], int]: Sanitized generic error payload.
    """
    if request.path.startswith('/api/'):
        return jsonify({'status': 'error', 'message': 'Terjadi kesalahan internal peladen.'}), 500
    return render_template(
        'index.html',
        error="Terjadi kesalahan internal peladen saat mengolah rekomendasi.",
        error_type='server_error'
    ), 500


@app.errorhandler(405)
def method_not_allowed_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle unsupported HTTP methods without leaking default Werkzeug HTML."""
    if request.path.startswith('/api/'):
        return jsonify({'status': 'error', 'message': 'Metode HTTP tidak diizinkan untuk endpoint ini.'}), 405
    return render_template('index.html', error="Metode HTTP tidak diizinkan.", error_type='method_not_allowed'), 405


@app.errorhandler(415)
def unsupported_media_type_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle unsupported Content-Type payloads cleanly."""
    if request.path.startswith('/api/'):
        return jsonify({'status': 'error', 'message': 'Tipe konten permintaan tidak didukung.'}), 415
    return render_template(
        'index.html',
        error="Tipe konten permintaan tidak didukung.",
        error_type='unsupported_media_type'
    ), 415


@app.errorhandler(503)
def service_unavailable_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle service unavailable responses without exposing server internals."""
    if request.path.startswith('/api/'):
        return jsonify({
            'status': 'error',
            'message': 'Layanan rekomendasi sedang tidak tersedia sementara.'
        }), 503
    return render_template(
        'index.html',
        error="Layanan rekomendasi sedang tidak tersedia sementara.",
        error_type='model_unavailable'
    ), 503


@app.errorhandler(404)
def not_found_handler(e: Any) -> Tuple[Union[Response, str], int]:
    """Handle resource not found errors.

    Args:
        e (Any): 404 exception object.

    Returns:
        Tuple[Union[Response, str], int]: Not found response for API or web view.
    """
    if request.path.startswith('/api/'):
        return jsonify({'status': 'error', 'message': 'Endpoint tidak ditemukan.'}), 404
    return render_template('index.html', error="Halaman tidak ditemukan.", error_type='page_not_found'), 404


if __name__ == '__main__':
    # Production note: debug disabled to prevent stack trace leaks and arbitrary execution
    app.run(debug=False, port=5000)
