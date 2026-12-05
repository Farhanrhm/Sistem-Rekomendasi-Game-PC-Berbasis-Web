"""Module for training, feature extraction, and serializing TF-IDF recommendation artifacts.

This module ingests processed Steam game catalog metadata, performs HTML entity
unescaping, text preprocessing, catalog schema validation, and platform noise
reduction, extracts textual features using Scikit-Learn's TfidfVectorizer,
serializes runtime artifacts (.pkl) atomically, and updates models/checksums.sha256.
"""

import argparse
import hashlib
import html
import os
import pickle
import re
from typing import Any, Dict, Set, Tuple

import pandas as pd
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer

DEFAULT_INPUT_PATH = os.path.join('dataset', 'processed', 'steam_new_and_fav_final_4.csv')
DEFAULT_MODELS_DIR = 'models'

ARTIFACT_MANIFEST_ORDER: Tuple[str, ...] = (
    'game_data.pkl',
    'tfidf_matrix.pkl',
    'tfidf_vectorizer.pkl',
    'indices.pkl',
)

# ==============================================================================
# NOISE REDUCTION: FILTER PLATFORM & ACCESSIBILITY NON-CONTENT TAGS
# ==============================================================================
PLATFORM_FEATURE_TAGS: Set[str] = {
    # Platform & Licensing Tags
    "steam cloud", "steam achievements", "steam trading cards",
    "surround sound", "stereo sound", "cross-platform multiplayer",
    "steam workshop", "full controller support", "partial controller support",
    "remote play on phone", "remote play on tablet", "remote play on tv",
    "remote play together", "steam turn-notifications", "steam leaderboards",
    "captions available", "commentary available", "includes level editor",
    "hdr available", "tracked controller support", "family sharing",
    # Technical & Accessibility Non-Content Tags
    "custom volume controls", "playable without timed input", "save anytime",
    "mouse only option", "keyboard only option", "touch only option",
    "camera comfort", "adjustable difficulty", "adjustable text size",
    "subtitle options", "dualshock controller support", "dualsense controller support",
    "color alternatives", "stats", "shared/split screen", "vr only",
    "gamepad recommended", "in-app purchases", "shared/split screen pvp",
    "shared/split screen co-op", "#category_playable_at_your_own_pace",
}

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


def _clean_text_field(value: Any) -> str:
    """Clean control characters, missing placeholders, and trailing semicolon padding."""
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    text = str(value)
    if text.strip().lower() in ('nan', 'none', 'null'):
        return ""
    text = re.sub(r'[\r\n\t\x00]+', ' ', text).strip()
    if text:
        text = _TRAILING_SEMICOLON_PADDING_RE.sub('', text).strip()
    if not text or text.lower() in ('nan', 'none', 'null'):
        return ""
    return text


def _is_valid_catalog_row(row: Dict[str, Any]) -> bool:
    """Validate structural integrity of a catalog row (consistent with app._is_valid_catalog_row)."""
    raw_name = row.get('name', '')
    if not isinstance(raw_name, str) or not raw_name.strip():
        return False
    if raw_name.strip().lower() in ('nan', 'none', 'null'):
        return False
    if (
        _CORRUPT_NAME_MULTI_SEMICOLON_RE.search(raw_name)
        or _CORRUPT_NAME_HTML_TAG_RE.search(raw_name)
        or _CORRUPT_NAME_CONTROL_CHAR_RE.search(raw_name)
    ):
        return False

    try:
        appid = int(row.get('steam_appid', 0) or 0)
    except (TypeError, ValueError):
        return False
    if appid <= 0:
        return False

    img_s = str(row.get('header_image', '') or '').strip()
    has_valid_img = False
    if img_s:
        if img_s.startswith(('http://', 'https://')):
            has_valid_img = True
        else:
            return False

    rating_s = re.sub(r'\s+', ' ', str(row.get('rating', '') or '').strip())
    has_valid_rating = False
    if rating_s:
        if _VALID_STEAM_RATING_RE.fullmatch(rating_s):
            has_valid_rating = True
        else:
            return False

    if not has_valid_img and not has_valid_rating:
        return False
    return True


def clean_platform_tags(tags_str: str) -> str:
    """Filter out non-content, platform, and hardware-specific tags from Steam metadata.

    Args:
        tags_str (str): Semicolon-delimited tag string directly extracted from Steam.

    Returns:
        str: Semicolon-delimited string containing only meaningful gameplay/genre tags.
    """
    if not tags_str or not isinstance(tags_str, str):
        return ""
    tags = [t.strip() for t in tags_str.split(';') if t.strip()]
    pure_tags = [t for t in tags if t.lower() not in PLATFORM_FEATURE_TAGS]
    return "; ".join(pure_tags)


def clean_html_and_urls(text: str) -> str:
    """Unescape HTML entities, strip URLs and HTML tags, and normalize to alphanumeric words.

    Args:
        text (str): Raw textual description or synopsis.

    Returns:
        str: Normalized, lowercase alphanumeric text without HTML entities or formatting tags.
    """
    if not isinstance(text, str):
        return ""
    # Unescape HTML entities first so tokens like quot, amp, or rsquo never enter TF-IDF
    text = html.unescape(text)
    # Strip web hyperlinks (HTTP/HTTPS/WWW)
    text = re.sub(r'https?://\S+|www\.\S+', ' ', text)
    # Strip HTML tags
    text = re.sub(r'<[^>]*>', ' ', text)
    # Retain standard alphanumeric words and whitespaces
    text = re.sub(r'[^a-zA-Z0-9\s]', ' ', text)
    return text.lower().strip()


def combine_features(row: pd.Series) -> str:
    """Combine text features (descriptions, genres, and filtered tags) into a single corpus.

    Args:
        row (pd.Series): Single row of DataFrame representing a game entry.

    Returns:
        str: Concatenated textual representation ready for TF-IDF tokenization.
    """
    raw_desc = f"{row.get('short_description', '')} {row.get('detailed_description', '')}"
    desc = clean_html_and_urls(raw_desc)
    genres_val = str(row.get('genres', ''))
    tags_val = str(row.get('tags', ''))
    genres = genres_val.replace(';', ' ') if genres_val != 'nan' else ""
    tags = tags_val.replace(';', ' ') if tags_val != 'nan' else ""
    return f"{desc} {genres} {tags}".strip()


def check_is_sparse(row: pd.Series) -> bool:
    """Determine whether a game possesses an insufficiently descriptive text corpus.

    Matches app.check_is_sparse_corpus() so sparse classification stays consistent
    between offline model training and runtime evaluation.

    Args:
        row (pd.Series): Row of game metadata containing descriptions, genres, and tags.

    Returns:
        bool: True if descriptions are missing or the token count is under 15 words.
    """
    short_d = str(row.get('short_description', '')).strip()
    detail_d = str(row.get('detailed_description', '')).strip()
    both_empty = (short_d in ['', 'nan']) and (detail_d in ['', 'nan'])

    desc_text = short_d if (short_d and short_d != 'nan') else detail_d
    if desc_text == 'nan':
        desc_text = ""
    genres = str(row.get('genres', '')).replace(';', ' ') if str(row.get('genres', '')).strip() != 'nan' else ""
    tags = str(row.get('tags', '')).replace(';', ' ') if str(row.get('tags', '')).strip() != 'nan' else ""
    full_text = f"{desc_text} {genres} {tags}".strip()
    word_cnt = len([w for w in full_text.split() if w])
    return bool(both_empty or word_cnt < 15)


def load_and_preprocess_dataset(data_path: str) -> pd.DataFrame:
    """Load dataset, validate rows, align RangeIndex, and synthesize TF-IDF corpus columns.

    Args:
        data_path (str): Relative or absolute filesystem path to the dataset CSV.

    Returns:
        pd.DataFrame: Preprocessed DataFrame with reset 0..N-1 index and feature columns.

    Raises:
        FileNotFoundError: If the specified CSV file does not exist.
        ValueError: If no valid rows remain after structural validation.
    """
    if not os.path.exists(data_path):
        raise FileNotFoundError(f"File dataset {data_path} tidak ditemukan. Jalankan smart_scraper.py terlebih dahulu.")

    print(f"Membaca dataset dari: {data_path}...")
    df = pd.read_csv(data_path, on_bad_lines='skip', low_memory=False)
    initial_count = len(df)

    text_cols = (
        'name',
        'header_image',
        'rating',
        'detailed_description',
        'genres',
        'tags',
        'short_description',
    )
    for col in text_cols:
        if col not in df.columns:
            df[col] = ''

    # Detect embedded HTML/control corruption before whitespace normalization
    raw_names = df['name'].fillna('').astype(str)
    bad_raw_names = (
        raw_names.str.contains(_CORRUPT_NAME_HTML_TAG_RE, regex=True, na=False)
        | raw_names.str.contains(_CORRUPT_NAME_CONTROL_CHAR_RE, regex=True, na=False)
    )
    df = df[~bad_raw_names].copy()

    # Ensure positive integer steam_appid
    if 'steam_appid' not in df.columns:
        df['steam_appid'] = 0
    df['steam_appid'] = pd.to_numeric(df['steam_appid'], errors='coerce')
    df = df[df['steam_appid'].notna() & (df['steam_appid'] > 0)].copy()
    df['steam_appid'] = df['steam_appid'].astype(int)

    for col in text_cols:
        df[col] = df[col].apply(_clean_text_field)

    # Ensure numerical metrics are sanitized and typed
    for col in ('positive_reviews', 'total_reviews', 'rating_score', 'price'):
        if col not in df.columns:
            df[col] = 0.0
        df[col] = pd.to_numeric(df[col], errors='coerce').fillna(0.0).clip(lower=0.0)

    df['positive_reviews'] = df['positive_reviews'].round().astype('int64')
    df['total_reviews'] = df['total_reviews'].round().astype('int64')
    over_pos = (df['total_reviews'] > 0) & (df['positive_reviews'] > df['total_reviews'])
    df.loc[over_pos, 'positive_reviews'] = df.loc[over_pos, 'total_reviews']

    need_score = (df['total_reviews'] > 0) & (df['rating_score'] <= 0)
    df.loc[need_score, 'rating_score'] = (
        (df.loc[need_score, 'positive_reviews'] / df.loc[need_score, 'total_reviews']) * 100.0
    ).round(1)
    df['rating_score'] = df['rating_score'].clip(lower=0.0, upper=100.0)

    # Structural validation aligned with app._is_valid_catalog_row
    records = df[['steam_appid', 'name', 'header_image', 'rating']].to_dict('records')
    valid_mask = [_is_valid_catalog_row(rec) for rec in records]
    df = df[valid_mask].copy()
    df = df.drop_duplicates(subset=['steam_appid'], keep='first')

    # Reset index before TF-IDF & indices.pkl so DataFrame rows map 1:1 to matrix rows
    df = df.reset_index(drop=True)
    if df.empty:
        raise ValueError("Tidak ada baris valid tersisa setelah validasi katalog.")

    dropped_count = initial_count - len(df)
    if dropped_count > 0:
        print(f"Validasi katalog: {dropped_count} baris invalid/duplikat disaring -> {len(df)} game valid.")

    # Clean non-content platform tags
    df['tags'] = df['tags'].apply(clean_platform_tags)

    # Generate combined text corpus
    print("Menggabungkan fitur teks (deskripsi, genre, tags)...")
    df['combined_features'] = df.apply(combine_features, axis=1)

    # Mark sparse corpus flags for tie-breaking/penalty
    df['is_sparse_corpus'] = df.apply(check_is_sparse, axis=1)

    return df


def extract_tfidf_features(
    corpus: pd.Series,
    stop_words: str = 'english',
    min_df: int = 2,
    max_df: float = 0.50,
) -> Tuple[csr_matrix, TfidfVectorizer]:
    """Fit TfidfVectorizer on corpus and return sparse matrix and vectorizer model.

    Args:
        corpus (pd.Series): Series containing concatenated game feature texts.
        stop_words (str, optional): Language stop words collection. Defaults to 'english'.
        min_df (int, optional): Minimum document frequency threshold. Defaults to 2.
        max_df (float, optional): Maximum document frequency threshold to cut universal terms. Defaults to 0.50.

    Returns:
        Tuple[csr_matrix, TfidfVectorizer]: Sparse CSR TF-IDF matrix and fitted vectorizer.
    """
    print("Melakukan ekstraksi fitur teks gabungan dengan TfidfVectorizer (Scikit-Learn)...")
    tfidf_vectorizer = TfidfVectorizer(stop_words=stop_words, min_df=min_df, max_df=max_df)
    tfidf_matrix = tfidf_vectorizer.fit_transform(corpus)
    return tfidf_matrix, tfidf_vectorizer


def _atomic_pickle_dump(obj: Any, dest_path: str) -> None:
    """Serialize obj cleanly to a sibling temp file then replace dest_path atomically."""
    tmp_path = f"{dest_path}.tmp"
    with open(tmp_path, 'wb') as f:
        pickle.dump(obj, f)
    os.replace(tmp_path, dest_path)


def _compute_file_sha256(filepath: str) -> str:
    """Compute lowercase hexadecimal SHA-256 digest of a file."""
    hasher = hashlib.sha256()
    with open(filepath, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            hasher.update(chunk)
    return hasher.hexdigest().lower()


def write_checksum_manifest(output_dir: str) -> str:
    """Generate and atomically write models/checksums.sha256 for serialized .pkl artifacts."""
    lines = []
    for filename in ARTIFACT_MANIFEST_ORDER:
        artifact_path = os.path.join(output_dir, filename)
        if not os.path.exists(artifact_path):
            raise FileNotFoundError(f"Artefak model '{artifact_path}' tidak ditemukan untuk checksum.")
        digest_hex = _compute_file_sha256(artifact_path)
        lines.append(f"{digest_hex}  {filename}\n")

    manifest_path = os.path.join(output_dir, 'checksums.sha256')
    tmp_manifest_path = f"{manifest_path}.tmp"
    with open(tmp_manifest_path, 'w', encoding='utf-8', newline='\n') as f:
        f.writelines(lines)
    os.replace(tmp_manifest_path, manifest_path)
    return manifest_path


def save_model_artifacts(
    df: pd.DataFrame,
    tfidf_matrix: csr_matrix,
    tfidf_vectorizer: TfidfVectorizer,
    output_dir: str = DEFAULT_MODELS_DIR,
) -> None:
    """Serialize data models, index mappings, and checksums.sha256 atomically.

    Args:
        df (pd.DataFrame): Processed DataFrame with RangeIndex(0..N-1).
        tfidf_matrix (csr_matrix): Sparse CSR matrix representing TF-IDF weights.
        tfidf_vectorizer (TfidfVectorizer): Fitted Scikit-Learn TfidfVectorizer instance.
        output_dir (str, optional): Destination directory for .pkl files. Defaults to 'models'.

    Returns:
        None
    """
    os.makedirs(output_dir, exist_ok=True)
    df_aligned = df.reset_index(drop=True)
    if len(df_aligned) != tfidf_matrix.shape[0]:
        raise ValueError(
            f"Ketidakcocokan ukuran DataFrame ({len(df_aligned)}) dan tfidf_matrix ({tfidf_matrix.shape[0]})."
        )

    print(f"Menyimpan file model .pkl ke folder '{output_dir}'...")

    cols_to_keep = [
        'steam_appid',
        'name',
        'price',
        'genres',
        'header_image',
        'short_description',
        'detailed_description',
        'rating',
        'positive_reviews',
        'total_reviews',
        'rating_score',
        'tags',
        'is_sparse_corpus',
    ]
    for col in cols_to_keep:
        if col not in df_aligned.columns:
            if col in ('positive_reviews', 'total_reviews', 'rating_score', 'price'):
                df_aligned[col] = 0
            elif col == 'is_sparse_corpus':
                df_aligned[col] = False
            else:
                df_aligned[col] = ''

    df_clean = df_aligned[cols_to_keep].copy()
    indices = pd.Series(df_clean.index, index=df_clean['name'].astype(str).str.lower())

    _atomic_pickle_dump(tfidf_matrix, os.path.join(output_dir, 'tfidf_matrix.pkl'))
    _atomic_pickle_dump(tfidf_vectorizer, os.path.join(output_dir, 'tfidf_vectorizer.pkl'))
    _atomic_pickle_dump(df_clean, os.path.join(output_dir, 'game_data.pkl'))
    _atomic_pickle_dump(indices, os.path.join(output_dir, 'indices.pkl'))

    manifest_path = write_checksum_manifest(output_dir)

    print(f"Bentuk Matriks TF-IDF Sparse: {tfidf_matrix.shape}")
    print(f"Total Game Terindeks: {len(df_clean)}")
    print(f"Manifest Checksum Diperbarui: {manifest_path}")
    print("[OK] --- PROSES PEMODELAN IN-MEMORY (.PKL) SELESAI ---")


def build_pipeline(
    data_path: str = DEFAULT_INPUT_PATH,
    output_dir: str = DEFAULT_MODELS_DIR,
) -> None:
    """Execute end-to-end training and artifact generation pipeline.

    Args:
        data_path (str, optional): Path to input dataset CSV.
        output_dir (str, optional): Target folder for serialized models.

    Returns:
        None
    """
    df_processed = load_and_preprocess_dataset(data_path)
    tfidf_matrix, tfidf_vectorizer = extract_tfidf_features(df_processed['combined_features'])
    save_model_artifacts(df_processed, tfidf_matrix, tfidf_vectorizer, output_dir=output_dir)


def parse_args() -> argparse.Namespace:
    """Parse CLI arguments for model building."""
    parser = argparse.ArgumentParser(
        description="Bangun artefak TF-IDF (.pkl) dan checksums.sha256 untuk LevelFind."
    )
    parser.add_argument(
        "--input",
        type=str,
        default=DEFAULT_INPUT_PATH,
        help=f"Path file CSV dataset sumber (default: {DEFAULT_INPUT_PATH}).",
    )
    parser.add_argument(
        "--models-dir",
        type=str,
        default=DEFAULT_MODELS_DIR,
        help=f"Direktori target penyimpanan .pkl dan checksums.sha256 (default: {DEFAULT_MODELS_DIR}).",
    )
    return parser.parse_args()


if __name__ == '__main__':
    args = parse_args()
    build_pipeline(data_path=args.input, output_dir=args.models_dir)
