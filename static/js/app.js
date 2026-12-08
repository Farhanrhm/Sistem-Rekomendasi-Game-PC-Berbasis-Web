/**
 * LevelFind: PC Game Recommendation System JS Application Code
 */

// SAFE STORAGE & VALIDATION HELPERS
const hasOwn = (obj, key) => obj !== null && obj !== undefined && Object.prototype.hasOwnProperty.call(obj, key);

function safeStorageGet(key) {
    try {
        return localStorage.getItem(key);
    } catch (e) {
        return null;
    }
}

function safeStorageSet(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch (e) {
        // Ignore storage errors in restricted browser modes
    }
}

function safeStorageRemove(key) {
    try {
        localStorage.removeItem(key);
    } catch (e) {
        // Ignore storage errors in restricted browser modes
    }
}

function normalizeLang(lang) {
    return lang === 'en' ? 'en' : 'id';
}

const TRUSTED_STEAM_IMAGE_HOSTS = {
    'cdn.akamai.steamstatic.com': true,
    'shared.akamai.steamstatic.com': true,
    'shared.cloudflare.steamstatic.com': true,
    'shared.fastly.steamstatic.com': true,
    'avatars.steamstatic.com': true
};
const SAFE_IMAGE_URL_RE = /^[A-Za-z0-9._~:/?#[\]@!$&*+,=%-]+$/;
const POSITIVE_INT_RE = /^[1-9]\d*$/;

function isPositiveIntId(val) {
    return typeof val === 'string' && POSITIVE_INT_RE.test(val.trim());
}

function isSafeSteamImageUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || !SAFE_IMAGE_URL_RE.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        return (
            parsed.protocol === 'https:' &&
            parsed.port === '' &&
            parsed.username === '' &&
            parsed.password === '' &&
            parsed.pathname.startsWith('/') &&
            hasOwn(TRUSTED_STEAM_IMAGE_HOSTS, parsed.hostname.toLowerCase())
        );
    } catch (e) {
        return false;
    }
}

function getI18nValue(lang, key) {
    const safeLang = normalizeLang(lang);
    const dict = hasOwn(i18nDict, safeLang) ? i18nDict[safeLang] : null;
    return dict && hasOwn(dict, key) ? dict[key] : null;
}

// 1. STATE TERPUSAT (SINGLE SOURCE OF TRUTH)
let currentLang = normalizeLang(safeStorageGet('lf-lang'));
let langLabelTimer = null;
let langDomTimer = null;

function setLang(lang, animate = false, isInitialLoad = false) {
    const safeLang = normalizeLang(lang);
    currentLang = safeLang;
    safeStorageSet('lf-lang', safeLang);
    document.documentElement.setAttribute('lang', safeLang);

    clearTimeout(langLabelTimer);
    clearTimeout(langDomTimer);

    const $langBtn = $('#lang-btn');
    const $langLabel = $('#lang-label');

    if (animate) {
        $langBtn.addClass('rotating');
        $langLabel.addClass('flip');
        langLabelTimer = setTimeout(() => {
            $langLabel.text(safeLang.toUpperCase());
            $langLabel.removeClass('flip');
            $langBtn.removeClass('rotating');
        }, 200);
    } else {
        $langLabel.text(safeLang.toUpperCase());
        $langLabel.removeClass('flip');
        $langBtn.removeClass('rotating');
    }

    const $i18nElements = $('[data-i18n]');
    const $placeholders = $('[data-i18n-placeholder]');
    const $xaiCards = $('.rec-card');

    if (animate) {
        $i18nElements.addClass('i18n-transition i18n-fade-out');
        $placeholders.addClass('placeholder-transition placeholder-fade');
        $xaiCards.find('.xai-text').addClass('i18n-transition i18n-fade-out');

        langDomTimer = setTimeout(() => {
            updateDOMText(safeLang, false);
            $i18nElements.removeClass('i18n-fade-out');
            $placeholders.removeClass('placeholder-fade');
            $xaiCards.find('.xai-text').removeClass('i18n-fade-out');
        }, 200);
    } else {
        if (isInitialLoad && safeLang === 'id') {
            $i18nElements.not('[data-i18n="hero-title"], [data-i18n="hero-sub"]').addClass('i18n-transition');
        } else {
            $i18nElements.addClass('i18n-transition');
        }
        updateDOMText(safeLang, isInitialLoad);
    }
}

// MATCH THRESHOLDS & HELPER (calibrated to rich TF-IDF cosine distribution)
const MATCH_THRESHOLDS = { HIGH: 40, MEDIUM: 20 };

function getMatchTier(simPct, isSparseMatch = false) {
    if (isSparseMatch) {
        return { tier: 'sparse', color: 'var(--text-2)', badgeClass: 'badge-match-sparse' };
    }
    let score = parseFloat(simPct) || 0;
    if (score >= MATCH_THRESHOLDS.HIGH) {
        return { tier: 'high', color: 'var(--gold-bright)', badgeClass: 'badge-match-high' };
    } else if (score >= MATCH_THRESHOLDS.MEDIUM) {
        return { tier: 'med', color: 'var(--gold)', badgeClass: 'badge-match-med' };
    } else {
        return { tier: 'low', color: 'var(--text-3)', badgeClass: 'badge-match-low' };
    }
}

function formatMatchScoreHtml(valStr) {
    return `<span class="match-val">${valStr}</span>%`;
}

function formatMatchScoreText(valStr) {
    return `${valStr}%`;
}

function getSteamRatingInfo(score, totalReviews, positiveReviews, lang) {
    const safeLang = normalizeLang(lang);
    let s = parseFloat(score) || 0;
    const tot = parseInt(totalReviews, 10) || 0;
    const pos = parseInt(positiveReviews, 10) || 0;
    if (s <= 0 && tot > 0 && pos > 0) {
        s = (pos / tot) * 100.0;
    }

    let tier = '';
    let iconClass = 'fas fa-star rating-icon-na';
    if (s >= 95) {
        tier = 'Overwhelmingly Positive';
        iconClass = 'fas fa-star rating-icon-positive';
    } else if (s >= 80) {
        tier = 'Very Positive';
        iconClass = 'fas fa-star rating-icon-positive';
    } else if (s >= 70) {
        tier = 'Mostly Positive';
        iconClass = 'fas fa-star rating-icon-positive';
    } else if (s >= 40) {
        tier = 'Mixed';
        iconClass = 'fas fa-star-half-alt rating-icon-positive';
    } else if (s > 0) {
        tier = 'Mostly Negative';
        iconClass = 'fas fa-star-half-alt rating-icon-negative';
    }

    const pctInt = Math.round(s);
    const reviewsUnit = getI18nValue(safeLang, 'reviews-unit') || (safeLang === 'en' ? 'reviews' : 'ulasan');
    let fullLabel;
    if (s > 0) {
        fullLabel = `${tier} (${pctInt}%)`;
        if (tot > 0) {
            fullLabel += ` \u2022 ${formatNumber(tot, safeLang)} ${reviewsUnit}`;
        }
    } else {
        fullLabel = safeLang === 'en' ? 'Not enough reviews yet' : 'Belum ada ulasan yang cukup';
    }

    return { tier, iconClass, pctInt, hasScore: s > 0, fullLabel };
}

function formatCompactCardXai(fullText) {
    if (!fullText) return '';
    const cleaned = String(fullText).trim();
    const stripped = cleaned.replace(
        /;\s*(?:persentase|angka persentase|feature percentages|listed percentages|badge percentages|percentages)\b[\s\S]*$/i,
        ''
    ).trim();
    if (!stripped || stripped === cleaned) {
        return cleaned;
    }
    return /[.!?]$/.test(stripped) ? stripped : `${stripped}.`;
}

// BILINGUAL DICTIONARY
const i18nDict = {
    id: {
        "hero-title": "Temukan game dengan<br>mekanik &amp; narasi <em>serupa</em>",
        "hero-sub": "Mesin pencocokan berbasis TF-IDF &amp; Cosine Similarity dari metadata 26.000+ katalog Steam.",
        "search-placeholder": "Contoh: Elden Ring, Palworld...",
        "mini-search-placeholder": "Cari game...",
        "mini-search-submit-aria": "Cari game",
        "logo-home-aria": "LevelFind - Beranda",
        "loading-status-text": "Mencari rekomendasi game serupa...",
        "search-btn": "Temukan",
        "theme-btn-title": "Ganti Tema Mode",
        "theme-btn-aria": "Ganti Tema",
        "lang-btn-title": "Ganti Bahasa ke Inggris",
        "lang-btn-aria": "Ganti Bahasa",
        "top-n-title": "Jumlah Rekomendasi",
        "top-n-aria": "Jumlah Rekomendasi",
        "info-btn-title": "Cara Kerja Sistem",
        "info-btn-aria": "Cara Kerja Sistem",
        "history-label": "Terakhir Dicari:",
        "hist-delete-title": "Hapus dari riwayat",
        "hist-delete-aria": "Hapus {query}",
        "hist-clear-title": "Bersihkan semua riwayat pencarian",
        "hist-clear-aria": "Bersihkan semua riwayat",
        "spotlight-card-title": "Cari rekomendasi {title}",
        "suggestion-title": "Coba salah satu game populer berikut:",
        "empty-suggestions-label": "Atau coba game populer ini:",
        "matched-label": "Cocok dengan:",
        "analysis-result": "Hasil Analisis",
        "main-game": "Game Utama",
        "game-profile": "Profil & Karakteristik Game",
        "profile-sub": "Sistem mempelajari dan mencocokkan game ini dengan game lain berdasarkan informasi berikut:",
        "synopsis-label": "Sinopsis / Deskripsi Game",
        "fallback_desc": "Informasi detail untuk game ini belum tersedia di sistem kami.",
        "synopsis-fallback": "Sinopsis lengkap untuk game ini belum tersedia di sistem kami. Game ini dikategorikan berdasarkan fitur &amp; genre:",
        "categories-label": "Kategori & Fitur (Tags & Genres)",
        "open-steam": "Buka di Steam",
        "similar-rec": "Rekomendasi Serupa",
        "share-btn": "Bagikan",
        "share-btn-title": "Salin Link Hasil",
        "share-btn-aria": "Salin Link Hasil",
        "filter-genre-aria": "Filter genre",
        "filter-price-aria": "Filter harga",
        "sort-grid-aria": "Urutkan rekomendasi",
        "genre-all": "Semua Genre",
        "price-all": "Semua Harga",
        "price-free": "Gratis (Free to Play)",
        "spotlight-price-free": "Gratis (Free to Play)",
        "card-price-free": "Gratis",
        "price-under10": "Di bawah $10",
        "price-under30": "Di bawah $30",
        "price-above30": "Di atas $30",
        "sort-match": "Kecocokan Tertinggi",
        "sort-rating": "Rating Terbaik",
        "sort-price": "Harga Terendah",
        "no-search-title": "Belum ada pencarian",
        "no-search-sub": "Ketik nama game favoritmu di atas untuk menghitung kecocokan mekanik, tag, dan sinopsis dari katalog Steam.",
        "not-found-title": "Game Tidak Ditemukan",
        "not-found-sub": "Coba periksa kembali ejaan Anda atau masukkan judul game populer lain.",
        "rank-1": "Game Referensi Anda",
        "read-more": "Baca selengkapnya",
        "show-less": "Sembunyikan",
        "indexed": "Terindeks",
        "modal-title": "Cara Kerja Sistem LevelFind",
        "modal-intro": "Sistem ini merekomendasikan game berdasarkan kemiripan konten melalui 3 langkah sederhana:",
        "modal-step1": "<strong>Pembersihan Data:</strong> Sistem merapikan teks deskripsi, tag, dan genre game agar mudah dibaca oleh mesin.",
        "modal-step2": "<strong>Pemberian Nilai Kata:</strong> Sistem mencari kata kunci unik dari sebuah game yang paling membedakannya dari game lain.",
        "modal-step3": "<strong>Pencocokan Kemiripan:</strong> Sistem menghitung seberapa mirip kata kunci game target dengan ribuan game lain di sistem kami untuk menemukan kecocokan terbaik.",
        "modal-note": "*Persentase Kecocokan menunjukkan seberapa identik elemen cerita, mekanik, dan atmosfer game dibandingkan dengan judul pencarian Anda.",
        "rating-na": "<i class=\"fas fa-minus-circle rating-icon-na\" aria-hidden=\"true\"></i> N/A (Belum ada ulasan yang cukup)",
        "card-rating-na": "Belum ada ulasan",
        "search-empty-error": "Ketik judul game terlebih dahulu sebelum mencari.",
        "reset-filter-btn": "Atur Ulang Filter",
        "reviews-unit": "ulasan",
        "xai-title": "Penjelasan Rekomendasi (XAI)",
        "load-more-btn": "Tampilkan Lebih Banyak",
        "similarity_label": "Tingkat Kemiripan",
        "similarity-tooltip-label": "Informasi Tingkat Kemiripan",
        "top_contrib_title": "Kecocokan Utama",
        "other_shared_title": "Kesamaan Lainnya",
        "calc_method_title": "Metode Pencocokan",
        "calc_method_desc": "TF-IDF + Cosine Similarity",
        "view_xai_btn": "Kenapa Game Ini Cocok?",
        "tight_cluster_badge": "Skor Serupa",
        "tight_cluster_badge_aria": "Beberapa game memiliki tingkat kemiripan yang sangat berdekatan.",
        "tight-cluster-notice": "Beberapa game dalam daftar ini memiliki skor kemiripan yang sangat berdekatan, sehingga urutannya turut mempertimbangkan popularitas ulasan.",
        "sparse_only_badge": "Hanya Genre &amp; Tag",
        "sparse_only_badge_title": "Skor dihitung hanya dari kecocokan genre dan tag.",
        "target-sparse-banner": "Game referensi ini belum memiliki sinopsis lengkap di katalog kami. Skor kemiripan dihitung hanya dari genre dan tag, sehingga angka 100% menunjukkan kecocokan label dasar, bukan kesamaan cerita atau mekanik secara mendalam.",
        "target-zero-vector-banner": "Game referensi ini belum memiliki deskripsi maupun kata kunci unik di indeks TF-IDF, sehingga seluruh skor kemiripan bernilai 0,0% dan daftar berikut hanya disusun berdasarkan popularitas ulasan.",
        "synopsis-lang-notice-text": "Sinopsis ini ditampilkan dalam Bahasa Inggris karena developer game belum menyediakan terjemahan resmi Bahasa Indonesia di Steam.",
        "sparse-notice": "Skor kemiripan ini dihitung hanya dari genre & tag karena deskripsi lengkap game ini belum tersedia di database kami, sehingga tingkat akurasinya mungkin lebih terbatas dibanding game dengan deskripsi lengkap.",
        "similarity-tooltip": "Skor ini dihitung menggunakan Cosine Similarity dari fitur game (genre, tag, deskripsi). Semakin tinggi persentasenya, semakin mirip dengan game referensimu.",
        "no-other-matches": "Tidak ada kecocokan tambahan",
        "gmodal-copy-btn": "Salin Link Game",
        "gmodal-copy-title": "Salin Link Game Ini",
        "scroll-top-title": "Kembali ke atas",
        "scroll-top-aria": "Kembali ke atas",
        "copied-text": "Tersalin!",
        "autocorrect-notice": "Hasil untuk '{actual}' (dikoreksi dari '{query}')",
        "error-not-found": "Game '{game_name}' tidak ditemukan dalam sistem kami.",
        "error-unavailable-title": "Layanan Rekomendasi Tidak Tersedia",
        "error-unavailable-sub": "Peladen gagal memuat data model saat ini. Silakan coba beberapa saat lagi.",
        "error-ratelimit-title": "Batas Permintaan Tercapai",
        "error-ratelimit-sub": "Terlalu banyak permintaan pencarian dalam waktu singkat. Tunggu sekitar 1 menit lalu coba lagi.",
        "error-server-title": "Terjadi Kesalahan Peladen",
        "error-server-sub": "Permintaan Anda belum dapat diproses saat ini. Silakan coba kembali beberapa saat lagi.",
        "error-page404-title": "Halaman Tidak Ditemukan",
        "error-page404-sub": "Tautan halaman yang Anda buka tidak tersedia. Gunakan pencarian atau kembali ke beranda.",
        "error-request-title": "Permintaan Tidak Valid",
        "error-request-sub": "Permintaan yang dikirim tidak dapat diproses oleh peladen.",
        "empty-filter-msg": "Tidak ada game rekomendasi yang cocok dengan kombinasi filter ini.",
        "modal-close-label": "Tutup",
        "hero-showcase-badge": "Katalog Pilihan Steam",
        "hero-showcase-hint": "Klik kartu untuk analisis rekomendasi instan",
        "footer-text": "LevelFind &copy; 2026 | Sistem Rekomendasi Game PC"
    },
    en: {
        "hero-title": "Discover games with<br>similar mechanics &amp; <em>lore</em>",
        "hero-sub": "Matching engine powered by TF-IDF &amp; Cosine Similarity across 26,000+ Steam catalog titles.",
        "hero-showcase-badge": "Live Catalog Spotlight",
        "hero-showcase-hint": "Click card to explore instant recommendations",
        "search-placeholder": "e.g., Elden Ring, Palworld...",
        "mini-search-placeholder": "Search game...",
        "mini-search-submit-aria": "Search game",
        "logo-home-aria": "LevelFind - Home",
        "loading-status-text": "Finding similar game recommendations...",
        "search-btn": "Find Similar",
        "theme-btn-title": "Switch Theme Mode",
        "theme-btn-aria": "Switch Theme",
        "lang-btn-title": "Switch Language to Indonesian",
        "lang-btn-aria": "Switch Language",
        "top-n-title": "Recommendation Count",
        "top-n-aria": "Recommendation Count",
        "info-btn-title": "How It Works",
        "info-btn-aria": "How It Works",
        "history-label": "Recently Searched:",
        "hist-delete-title": "Remove from history",
        "hist-delete-aria": "Remove {query}",
        "hist-clear-title": "Clear all search history",
        "hist-clear-aria": "Clear all history",
        "spotlight-card-title": "Find recommendations for {title}",
        "suggestion-title": "Try one of these popular games instead:",
        "empty-suggestions-label": "Or try these popular titles:",
        "matched-label": "Matched:",
        "analysis-result": "Analysis Results",
        "main-game": "Main Game",
        "game-profile": "Game Profile & Characteristics",
        "profile-sub": "The system analyzes and matches this game with others based on the following information:",
        "synopsis-label": "Synopsis / Game Description",
        "fallback_desc": "Detailed information for this game is not yet available in our system.",
        "synopsis-fallback": "A detailed synopsis for this game is not yet available in our system. The game is categorized by its features &amp; genres:",
        "categories-label": "Category & Features (Tags & Genres)",
        "open-steam": "Open on Steam",
        "similar-rec": "Similar Recommendations",
        "share-btn": "Share",
        "share-btn-title": "Copy Result Link",
        "share-btn-aria": "Copy Result Link",
        "filter-genre-aria": "Filter by genre",
        "filter-price-aria": "Filter by price",
        "sort-grid-aria": "Sort recommendations",
        "genre-all": "All Genres",
        "price-all": "All Prices",
        "price-free": "Free to Play",
        "spotlight-price-free": "Free to Play",
        "card-price-free": "Free",
        "price-under10": "Under $10",
        "price-under30": "Under $30",
        "price-above30": "Over $30",
        "sort-match": "Highest Match",
        "sort-rating": "Best Rating",
        "sort-price": "Lowest Price",
        "no-search-title": "No search performed yet",
        "no-search-sub": "Type your favorite game title above to evaluate mechanics, tags, and synopsis similarity across the Steam catalog.",
        "not-found-title": "Game Not Found",
        "not-found-sub": "Please check your spelling or try searching for another popular game.",
        "rank-1": "Your Reference Game",
        "read-more": "Read more",
        "show-less": "Show less",
        "indexed": "Indexed",
        "modal-title": "How LevelFind Works",
        "modal-intro": "This system recommends games based on content similarity through 3 simple steps:",
        "modal-step1": "<strong>Data Cleaning:</strong> Cleans and organizes game descriptions, tags, and genres to make them machine-readable.",
        "modal-step2": "<strong>Keyword Weighting:</strong> Identifies unique keywords of a game that distinguish it most from other games.",
        "modal-step3": "<strong>Similarity Matching:</strong> Calculates how similar the target game keywords are to thousands of other games in our system to find the best match.",
        "modal-note": "*Match Percentage reflects how identical the story elements, mechanics, and atmosphere are compared to your search title.",
        "rating-na": "<i class=\"fas fa-minus-circle rating-icon-na\" aria-hidden=\"true\"></i> N/A (Not enough reviews yet)",
        "card-rating-na": "No reviews yet",
        "search-empty-error": "Enter a game title before searching.",
        "reset-filter-btn": "Reset Filters",
        "reviews-unit": "reviews",
        "xai-title": "Recommendation Explanation (XAI)",
        "load-more-btn": "Load More",
        "similarity_label": "Similarity Level",
        "similarity-tooltip-label": "Similarity Level Information",
        "top_contrib_title": "Top Matches",
        "other_shared_title": "Other Similarities",
        "calc_method_title": "Matching Method",
        "calc_method_desc": "TF-IDF + Cosine Similarity",
        "view_xai_btn": "View XAI Explanation",
        "tight_cluster_badge": "Similar Scores",
        "tight_cluster_badge_aria": "Several games share a very close similarity level.",
        "tight-cluster-notice": "Several games in this result set have nearly identical similarity scores, so ordering also reflects positive review volume.",
        "sparse_only_badge": "Genre &amp; Tag Only",
        "sparse_only_badge_title": "Score is based on genre and tag overlap only.",
        "target-sparse-banner": "This reference game has no full synopsis in our catalog. Similarity scores come from genres and tags only, so 100% reflects matching base labels rather than deep story or gameplay overlap.",
        "target-zero-vector-banner": "This reference game has no synopsis or distinctive keywords in our TF-IDF index, so all similarity scores are 0.0% and the list below is ordered by review count only.",
        "synopsis-lang-notice-text": "This synopsis is displayed in English because the game developer has not provided an official Indonesian translation on Steam.",
        "sparse-notice": "This similarity score is based only on genre & tag data, as a full description for this game is not yet available in our database, so accuracy may be more limited compared to games with full descriptions.",
        "similarity-tooltip": "This score is calculated using Cosine Similarity across game features (genre, tags, description). Higher percentage means more similar to your reference game.",
        "no-other-matches": "No additional matches found",
        "gmodal-copy-btn": "Copy Game Link",
        "gmodal-copy-title": "Copy This Game Link",
        "scroll-top-title": "Scroll to top",
        "scroll-top-aria": "Scroll to top",
        "copied-text": "Copied!",
        "autocorrect-notice": "Showing results for '{actual}' (corrected from '{query}')",
        "error-not-found": "Game '{game_name}' was not found in our system.",
        "error-unavailable-title": "Recommendation Service Unavailable",
        "error-unavailable-sub": "The server could not load model data right now. Please try again shortly.",
        "error-ratelimit-title": "Rate Limit Reached",
        "error-ratelimit-sub": "Too many search requests in a short period. Please wait about a minute and try again.",
        "error-server-title": "Server Error Occurred",
        "error-server-sub": "Your request could not be processed right now. Please try again shortly.",
        "error-page404-title": "Page Not Found",
        "error-page404-sub": "The page you requested does not exist. Use the search box or return home.",
        "error-request-title": "Invalid Request",
        "error-request-sub": "The submitted request could not be processed by the server.",
        "empty-filter-msg": "No recommended games match this filter combination.",
        "modal-close-label": "Close",
        "footer-text": "LevelFind &copy; 2026 | PC Game Recommendation System"
    }
};

function normalizeTopFeaturesList(rawFeatures) {
    if (!rawFeatures) return [];
    if (Array.isArray(rawFeatures)) return rawFeatures;
    if (typeof rawFeatures !== 'object') return [];

    const normalized = [];
    if (Array.isArray(rawFeatures.genres)) {
        rawFeatures.genres.forEach(g => {
            if (typeof g === 'object' && g !== null && g.name) {
                normalized.push({ type: 'Genre', name: g.name, score: g.score || 0, pct: g.pct || 0 });
            } else if (typeof g === 'string' && g.trim()) {
                normalized.push({ type: 'Genre', name: g.trim(), score: 0, pct: 0 });
            }
        });
    }
    if (Array.isArray(rawFeatures.tags)) {
        rawFeatures.tags.forEach(t => {
            if (typeof t === 'object' && t !== null && t.name) {
                normalized.push({ type: 'Tag', name: t.name, score: t.score || 0, pct: t.pct || 0 });
            } else if (typeof t === 'string' && t.trim()) {
                normalized.push({ type: 'Tag', name: t.trim(), score: 0, pct: 0 });
            }
        });
    }
    normalized.sort((a, b) => (b.score || b.pct || 0) - (a.score || a.pct || 0));
    return normalized;
}

window.generateXaiText = function(features, lang) {
    let isEn = (lang === 'en');
    let featureList = normalizeTopFeaturesList(features);
    
    if (featureList.length === 0) {
        return isEn 
            ? "This game is recommended based on overall key feature similarity."
            : "Game ini direkomendasikan berdasarkan tingkat kemiripan fitur utama.";
    }

    if (featureList.length === 1) {
        let f1 = featureList[0];
        let t1 = f1.type || (isEn ? 'Feature' : 'Fitur');
        let n1 = f1.name || '';
        return isEn
            ? `This game is recommended because it shares similar ${t1} ${n1} with your selected game.`
            : `Game ini direkomendasikan karena memiliki ${t1} ${n1} yang serupa dengan game yang Anda pilih.`;
    }

    let f1 = featureList[0];
    let f2 = featureList[1];
    let t1 = f1.type || (isEn ? 'Feature' : 'Fitur');
    let n1 = f1.name || '';
    let t2 = f2.type || (isEn ? 'Feature' : 'Fitur');
    let n2 = f2.name || '';

    if (isEn) {
        return `This game is recommended because it shares similar ${t1} ${n1} and ${t2} ${n2} with your selected game.`;
    } else {
        return `Game ini direkomendasikan karena memiliki ${t1} ${n1} dan ${t2} ${n2} yang serupa dengan game yang Anda pilih.`;
    }
};

function formatNumber(num, lang) {
    let n = typeof num === 'number' ? num : parseFloat(num);
    if (isNaN(n)) return num;
    return new Intl.NumberFormat(lang === 'id' ? 'id-ID' : 'en-US').format(n);
}

function syncOpenGameModalLanguage(safeLang) {
    const activeCard = $('.rec-card.active-modal-card').first();
    const gmodalEl = document.getElementById('game-detail-modal');
    if (!gmodalEl || !gmodalEl.classList.contains('show') || activeCard.length === 0) return;

    const xaiId = activeCard.attr('data-xai-id') || activeCard.attr('data-exp-id') || '';
    const xaiEn = activeCard.attr('data-xai-en') || activeCard.attr('data-exp-en') || '';
    let activeXaiText = (safeLang === 'en') ? (xaiEn || xaiId) : (xaiId || xaiEn);
    if (!activeXaiText) {
        let parsedFeatures = null;
        try {
            parsedFeatures = JSON.parse(activeCard.attr('data-top-features') || '{}');
        } catch (err) {
            parsedFeatures = null;
        }
        const normalizedFeatures = normalizeTopFeaturesList(parsedFeatures);
        if (normalizedFeatures.length > 0) {
            activeXaiText = generateXaiText(normalizedFeatures, safeLang);
        }
    }
    $('#gmodal-xai').text(activeXaiText);

    const simPct = activeCard.attr('data-similarity-pct') || activeCard.attr('data-match-val') || '90';
    const isSparseMatch = (activeCard.attr('data-is-sparse-match') === 'true') || (activeCard.attr('data-is-sparse') === 'true');
    const isTightCluster = activeCard.attr('data-is-tight-cluster') === 'true';
    $('#gmodal-match').text(formatMatchScoreText(simPct, safeLang, isSparseMatch));

    const priceNum = parseFloat(activeCard.attr('data-price'));
    $('#gmodal-price').text(
        (!isNaN(priceNum) && priceNum === 0)
            ? (getI18nValue(safeLang, 'spotlight-price-free') || (safeLang === 'en' ? 'Free to Play' : 'Gratis (Free to Play)'))
            : (Number.isFinite(priceNum) ? `$${priceNum.toFixed(2)}` : '')
    );

    const ratingInfo = getSteamRatingInfo(
        activeCard.attr('data-rating'),
        activeCard.attr('data-rating-total'),
        activeCard.attr('data-rating-positive'),
        safeLang
    );
    $('#gmodal-rating').html(
        `<i class="${ratingInfo.iconClass}" aria-hidden="true"></i> <span>${escapeHtml(ratingInfo.fullLabel)}</span>`
    );

    if (isSparseMatch) {
        const sparseMsg = getI18nValue(safeLang, 'sparse-notice') || '';
        $('#gmodal-sparse-notice-text').text(sparseMsg);
    }
    if (isTightCluster) {
        const tightMsg = getI18nValue(safeLang, 'tight-cluster-notice') || '';
        $('#gmodal-tight-notice-text').text(tightMsg);
    }
}

function updateDOMText(lang, isInitialLoad = false) {
    const safeLang = normalizeLang(lang);
    const reviewsUnit = getI18nValue(safeLang, 'reviews-unit') || (safeLang === 'en' ? 'reviews' : 'ulasan');

    $('[data-num]').each(function() {
        let rawNum = $(this).attr('data-num');
        if (rawNum) {
            let formatted = formatNumber(rawNum, safeLang);
            if ($(this).hasClass('review-count-span')) {
                $(this).text(`(${formatted} ${reviewsUnit})`);
            } else {
                $(this).text(formatted);
            }
        }
    });

    $('[data-i18n]').each(function() {
        let key = $(this).attr('data-i18n');
        // Preserve server-rendered Indonesian hero nodes on initial load to avoid resetting LCP
        if (isInitialLoad && safeLang === 'id' && (key === 'hero-title' || key === 'hero-sub')) {
            return;
        }
        const translated = getI18nValue(safeLang, key);
        if (translated !== null) {
            $(this).html(translated);
        }
    });

    $('[data-i18n-title]').each(function() {
        const key = $(this).attr('data-i18n-title');
        const translated = getI18nValue(safeLang, key);
        if (translated !== null) {
            $(this).attr('title', translated);
        }
    });

    $('[data-i18n-aria-label]').each(function() {
        const key = $(this).attr('data-i18n-aria-label');
        const translated = getI18nValue(safeLang, key);
        if (translated !== null) {
            $(this).attr('aria-label', translated);
        }
    });

    // Update history button labels and ARIA attributes
    const clearText = safeLang === 'en' ? 'Clear' : 'Hapus';
    const delTitle = getI18nValue(safeLang, 'hist-delete-title') || (safeLang === 'en' ? 'Remove from history' : 'Hapus dari riwayat');
    const delAriaTpl = getI18nValue(safeLang, 'hist-delete-aria') || (safeLang === 'en' ? 'Remove {query}' : 'Hapus {query}');
    const clearTitle = getI18nValue(safeLang, 'hist-clear-title') || (safeLang === 'en' ? 'Clear all search history' : 'Bersihkan semua riwayat pencarian');
    const clearAria = getI18nValue(safeLang, 'hist-clear-aria') || (safeLang === 'en' ? 'Clear all history' : 'Bersihkan semua riwayat');
    $('.hist-clear-text').text(clearText);
    $('.hist-clear-all').attr('title', clearTitle).attr('aria-label', clearAria);
    $('.hist-chip-del').each(function() {
        const q = $(this).attr('data-query') || '';
        $(this).attr('title', delTitle).attr('aria-label', delAriaTpl.replace('{query}', q));
    });

    const spotlightTipTpl = getI18nValue(safeLang, 'spotlight-card-title')
        || (safeLang === 'en' ? 'Find recommendations for {title}' : 'Cari rekomendasi {title}');
    $('.preview-mini-card[data-spotlight-game]').each(function() {
        const gTitle = $(this).attr('data-spotlight-game') || '';
        if (gTitle) {
            $(this).attr('title', spotlightTipTpl.replace('{title}', gTitle));
        }
    });
    $('.suggestion-chip[data-suggestion-game]').each(function() {
        const gTitle = $(this).attr('data-suggestion-game') || '';
        if (gTitle) {
            $(this).attr('title', spotlightTipTpl.replace('{title}', gTitle));
        }
    });
    $('.rec-rating[data-rating-tier]').each(function() {
        const $r = $(this);
        const info = getSteamRatingInfo($r.attr('data-rating-pct'), $r.attr('data-rating-total'), 0, safeLang);
        $r.attr('aria-label', info.fullLabel);
    });

    $('[data-i18n-placeholder]').each(function() {
        let key = $(this).attr('data-i18n-placeholder') || $(this).data('i18n-placeholder');
        const val = getI18nValue(safeLang, key);
        if (val !== null) {
            $(this).attr('placeholder', val);
            this.placeholder = val;
        }
    });

    const miniInput = document.querySelector('#mini-search input');
    const miniPlaceholder = getI18nValue(safeLang, 'mini-search-placeholder');
    if (miniInput && miniPlaceholder !== null) {
        miniInput.placeholder = miniPlaceholder;
        miniInput.setAttribute('placeholder', miniPlaceholder);
    }

    const $errorMsg = $('.error-msg');
    const errorType = ($errorMsg.attr('data-error-type') || 'not_found').trim();
    if ($errorMsg.length > 0 && errorType === 'not_found') {
        let gameName = $errorMsg.attr('data-search-query') || '';
        let templateStr = getI18nValue(safeLang, 'error-not-found');
        if (templateStr && gameName) {
            let translatedError = templateStr.replace('{game_name}', gameName);
            $errorMsg.find('.error-text').text(translatedError);
        }
    }

    const $autocorrectNotice = $('[data-i18n="autocorrect-notice"]');
    if ($autocorrectNotice.length > 0) {
        let actual = $autocorrectNotice.attr('data-actual') || '';
        let query = $autocorrectNotice.attr('data-query') || '';
        let tpl = getI18nValue(safeLang, 'autocorrect-notice');
        if (tpl && actual && query) {
            let translatedNotice = tpl.replace('{actual}', actual).replace('{query}', query);
            $autocorrectNotice.text(translatedNotice);
        }
    }

    $('.rec-card').each(function() {
        const card = $(this);
        const xaiId = card.attr('data-xai-id') || card.attr('data-exp-id') || '';
        const xaiEn = card.attr('data-xai-en') || card.attr('data-exp-en') || '';
        let resolvedXai = (safeLang === 'en') ? (xaiEn || xaiId) : (xaiId || xaiEn);

        if (!resolvedXai) {
            let parsedFeatures = null;
            try {
                parsedFeatures = JSON.parse(card.attr('data-top-features') || '{}');
            } catch(err) {
                parsedFeatures = null;
            }
            const normalizedFeatures = normalizeTopFeaturesList(parsedFeatures);
            if (normalizedFeatures.length > 0) {
                resolvedXai = generateXaiText(normalizedFeatures, safeLang);
            }
        }
        if (resolvedXai) {
            card.find('.xai-text').text(formatCompactCardXai(resolvedXai));
            card.attr('data-dynamic-text', resolvedXai);
        }

        const simPct = card.attr('data-similarity-pct') || card.attr('data-match-val');
        const isSparse = (card.attr('data-is-sparse-match') === 'true') || (card.attr('data-is-sparse') === 'true');
        if (simPct) {
            card.find('.match-badge').html(formatMatchScoreHtml(simPct, safeLang, isSparse));
        }
    });

    let remainingCards = $('.extra-card:hidden').length;
    if (remainingCards > 0) {
        let btnText = (safeLang === 'en') ? `Load More (${remainingCards} Games)` : `Tampilkan Lebih Banyak (${remainingCards} Game)`;
        $('[data-i18n="load-more-btn"]').text(btnText);
    }

    if (safeLang === 'id') {
        $('.spotlight-main-synopsis-notice').show();
        let modalDesc = $('#gmodal-desc').text().trim();
        let isFallback = $('#gmodal-desc').find('[data-i18n="fallback_desc"]').length > 0;
        if (modalDesc && modalDesc !== 'nan' && !isFallback) {
            $('.gmodal-synopsis-notice').show();
        } else {
            $('.gmodal-synopsis-notice').hide();
        }
    } else {
        $('.synopsis-lang-notice').hide();
    }

    syncOpenGameModalLanguage(safeLang);
    syncAllCustomSelects();

    let activeToggleBtn = $('.btn-toggle-other-features');
    if (activeToggleBtn.length > 0) {
        let extraContainer = activeToggleBtn.siblings('.xai-badge-group-extra');
        let textSpan = activeToggleBtn.find('.toggle-text');
        let hiddenCount = extraContainer.attr('data-hidden-count');
        if (extraContainer.is(':visible')) {
            textSpan.text(safeLang === 'en' ? 'Show Less' : 'Sembunyikan');
        } else {
            textSpan.text(safeLang === 'en' ? `Show All (${hiddenCount} more)` : `Tampilkan Semua (${hiddenCount} lainnya)`);
        }
    }
}

// XSS SANITIZATION HELPER FOR FRONTEND
function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// 2. NATIVE VANILLA AUTOCOMPLETE DENGAN DEBOUNCE (280ms) & KEYBOARD NAVIGATION
function attachAutocomplete(inputEl, wrapEl, options = {}) {
    if (!inputEl || !wrapEl) return;

    const isSticky = Boolean(options.isSticky);
    const minWidth = options.minWidth || 0;
    const menuId = options.menuId || `${inputEl.id || 'autocomplete'}-listbox`;

    const menu = document.createElement("ul");
    menu.id = menuId;
    menu.className = "custom-autocomplete-menu";
    menu.setAttribute("role", "listbox");
    if (isSticky) {
        menu.classList.add("is-sticky-menu");
    }
    document.body.appendChild(menu);

    inputEl.setAttribute("role", "combobox");
    inputEl.setAttribute("aria-autocomplete", "list");
    inputEl.setAttribute("aria-haspopup", "listbox");
    inputEl.setAttribute("aria-expanded", "false");
    inputEl.setAttribute("aria-controls", menuId);

    let debounceTimer = null;
    let activeIndex = -1;
    let latestRequestId = 0;
    let activeAbortController = null;

    function positionMenu() {
        const rect = wrapEl.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
            hideMenu();
            return;
        }
        const viewportH = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 600;
        const availableBelow = viewportH - rect.bottom - 12;
        const maxH = Math.max(120, Math.min(320, Math.floor(availableBelow)));
        menu.style.maxHeight = `${maxH}px`;

        const menuWidth = Math.min(Math.max(rect.width, minWidth), window.innerWidth - 16);
        if (isSticky) {
            const clampedLeft = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
            menu.style.position = "fixed";
            menu.style.top = `${rect.bottom + 6}px`;
            menu.style.left = `${clampedLeft}px`;
        } else {
            menu.style.position = "absolute";
            menu.style.top = `${rect.bottom + window.scrollY + 4}px`;
            menu.style.left = `${rect.left + window.scrollX}px`;
        }
        menu.style.width = `${menuWidth}px`;
    }

    function hideMenu() {
        menu.classList.remove("show");
        menu.innerHTML = "";
        activeIndex = -1;
        inputEl.setAttribute("aria-expanded", "false");
        inputEl.removeAttribute("aria-activedescendant");
    }

    function submitSelectedTitle(selectedTitle) {
        inputEl.value = selectedTitle;
        hideMenu();
        const form = inputEl.closest("form");
        if (form) {
            if (typeof form.requestSubmit === "function") {
                form.requestSubmit();
            } else {
                $(form).trigger("submit");
                form.submit();
            }
        }
    }

    function renderSuggestions(items) {
        menu.innerHTML = "";
        activeIndex = -1;
        inputEl.removeAttribute("aria-activedescendant");

        if (!items || !Array.isArray(items) || items.length === 0) {
            hideMenu();
            return;
        }
        closeAllCustomSelects();

        items.forEach((item, idx) => {
            const li = document.createElement("li");
            li.id = `${menuId}-option-${idx}`;
            li.className = "custom-autocomplete-item";
            li.setAttribute("role", "option");
            li.setAttribute("aria-selected", "false");
            const labelText = (item !== null && typeof item === 'object')
                ? String(item.label || item.value || '')
                : String(item ?? '');
            if (!labelText.trim()) return;
            li.textContent = labelText;
            li.addEventListener("click", () => {
                submitSelectedTitle(li.textContent.trim());
            });
            menu.appendChild(li);
        });

        positionMenu();
        menu.classList.add("show");
        inputEl.setAttribute("aria-expanded", "true");
    }

    function highlightItem(index) {
        const children = menu.querySelectorAll(".custom-autocomplete-item");
        let activeOptionId = "";
        children.forEach((child, i) => {
            if (i === index) {
                child.classList.add("active");
                child.setAttribute("aria-selected", "true");
                activeOptionId = child.id;
                child.scrollIntoView({ block: "nearest" });
            } else {
                child.classList.remove("active");
                child.setAttribute("aria-selected", "false");
            }
        });
        if (activeOptionId) {
            inputEl.setAttribute("aria-activedescendant", activeOptionId);
        } else {
            inputEl.removeAttribute("aria-activedescendant");
        }
    }

    function fetchSuggestions(term) {
        const reqId = ++latestRequestId;
        if (activeAbortController) {
            activeAbortController.abort();
        }
        activeAbortController = typeof AbortController !== "undefined" ? new AbortController() : null;
        const fetchOpts = activeAbortController ? { signal: activeAbortController.signal } : {};

        fetch(`/api/search-suggestions?term=${encodeURIComponent(term)}`, fetchOpts)
            .then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then(data => {
                if (reqId !== latestRequestId) return;
                if (inputEl.value.trim().length < 2) {
                    hideMenu();
                    return;
                }
                renderSuggestions(data);
            })
            .catch(err => {
                if (err && err.name === "AbortError") return;
                console.error("Autocomplete fetch error:", err);
                if (reqId !== latestRequestId) return;
                hideMenu();
            });
    }

    // Input Event listener dengan DEBOUNCE (280ms)
    inputEl.addEventListener("input", function() {
        clearTimeout(debounceTimer);
        const val = this.value.trim();

        if (val.length < 2) {
            latestRequestId++;
            if (activeAbortController) {
                activeAbortController.abort();
                activeAbortController = null;
            }
            hideMenu();
            return;
        }

        debounceTimer = setTimeout(() => {
            fetchSuggestions(val);
        }, 280);
    });

    // Keyboard Navigation (Panah Atas/Bawah, Enter, Escape)
    inputEl.addEventListener("keydown", function(e) {
        const items = menu.querySelectorAll(".custom-autocomplete-item");
        if (!menu.classList.contains("show") || items.length === 0) return;

        if (e.key === "ArrowDown") {
            e.preventDefault();
            activeIndex = (activeIndex + 1) % items.length;
            highlightItem(activeIndex);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            activeIndex = (activeIndex - 1 + items.length) % items.length;
            highlightItem(activeIndex);
        } else if (e.key === "Enter") {
            if (activeIndex >= 0 && activeIndex < items.length) {
                e.preventDefault();
                submitSelectedTitle(items[activeIndex].textContent.trim());
            }
        } else if (e.key === "Escape") {
            hideMenu();
        }
    });

    // Tutup autocomplete saat klik di luar area search input atau menu
    document.addEventListener("click", function(e) {
        if (!wrapEl.contains(e.target) && !menu.contains(e.target)) {
            hideMenu();
        }
    });

    // Reposisi saat resize window & atur perilaku scroll
    window.addEventListener("resize", function() {
        if (menu.classList.contains("show")) {
            positionMenu();
        }
    });

    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", function() {
            if (menu.classList.contains("show")) {
                positionMenu();
            }
        });
    }

    window.addEventListener("scroll", function() {
        if (!menu.classList.contains("show")) return;
        if (isSticky) {
            const navbar = wrapEl.closest(".navbar");
            if (navbar && !navbar.classList.contains("scrolled")) {
                hideMenu();
            } else {
                positionMenu();
            }
        } else {
            hideMenu();
        }
    }, { passive: true });
}

function initNativeAutocomplete() {
    const gameInput = document.getElementById("game_input");
    if (gameInput) {
        const heroWrap = gameInput.closest(".search-wrap");
        if (heroWrap) {
            attachAutocomplete(gameInput, heroWrap, { isSticky: false, menuId: "game-input-listbox" });
        }
    }

    const miniInput = document.querySelector("#mini-search input[name='q']");
    if (miniInput) {
        const miniWrap = miniInput.closest(".mini-search-wrap");
        if (miniWrap) {
            attachAutocomplete(miniInput, miniWrap, { isSticky: true, minWidth: 240, menuId: "mini-search-listbox" });
        }
    }
}

// 2.5 CUSTOM ACCESSIBLE SELECT DROPDOWNS (AVOIDS OVERSIZED MOBILE OS SELECT POPUPS)
const customSelectControllers = [];

function closeAllCustomSelects(exceptMenu = null) {
    customSelectControllers.forEach(ctrl => {
        if (ctrl.menu !== exceptMenu && ctrl.isOpen()) {
            ctrl.close(false);
        }
    });
}

function syncAllCustomSelects() {
    customSelectControllers.forEach(ctrl => ctrl.sync());
}

function attachCustomSelect(selectEl, options = {}) {
    if (!selectEl || selectEl.dataset.customSelectAttached === 'true') return;
    selectEl.dataset.customSelectAttached = 'true';

    const menuId = `${selectEl.id || 'select'}-listbox`;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = `custom-select-trigger ${options.triggerClass || ''}`.trim();
    trigger.setAttribute('data-for', selectEl.id || '');
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', menuId);

    const labelSpan = document.createElement('span');
    labelSpan.className = 'custom-select-trigger-label';
    const chevron = document.createElement('i');
    chevron.className = 'fas fa-chevron-down custom-select-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    trigger.appendChild(labelSpan);
    trigger.appendChild(chevron);

    selectEl.classList.add('native-select-hidden');
    selectEl.setAttribute('tabindex', '-1');
    selectEl.setAttribute('aria-hidden', 'true');
    selectEl.parentNode.insertBefore(trigger, selectEl.nextSibling);

    const menu = document.createElement('ul');
    menu.id = menuId;
    menu.className = 'custom-select-menu';
    menu.setAttribute('role', 'listbox');
    document.body.appendChild(menu);

    let activeIdx = -1;

    function rebuildOptions() {
        menu.textContent = '';
        const selectedVal = selectEl.value;
        Array.from(selectEl.options).forEach((opt, idx) => {
            const li = document.createElement('li');
            li.id = `${menuId}-opt-${idx}`;
            li.className = 'custom-select-option';
            li.setAttribute('role', 'option');
            li.setAttribute('data-value', opt.value);

            const isSel = opt.value === selectedVal;
            li.setAttribute('aria-selected', isSel ? 'true' : 'false');
            if (isSel) {
                li.classList.add('is-selected');
            }

            const textSpan = document.createElement('span');
            textSpan.textContent = opt.textContent;
            const checkIcon = document.createElement('i');
            checkIcon.className = 'fas fa-check custom-select-check';
            checkIcon.setAttribute('aria-hidden', 'true');

            li.appendChild(textSpan);
            li.appendChild(checkIcon);
            li.addEventListener('click', (e) => {
                e.stopPropagation();
                chooseOption(idx);
            });
            menu.appendChild(li);
        });
    }

    function sync() {
        const opts = Array.from(selectEl.options);
        const selIdx = Math.max(0, selectEl.selectedIndex);
        const selOpt = opts[selIdx];
        labelSpan.textContent = selOpt ? selOpt.textContent : '';

        const accessibleLabel = selectEl.getAttribute('aria-label') || selectEl.getAttribute('title') || '';
        if (accessibleLabel) {
            trigger.setAttribute('aria-label', accessibleLabel);
        }
        rebuildOptions();
    }

    function positionMenu() {
        const rect = trigger.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
            close(false);
            return;
        }
        const viewportH = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 600;
        const viewportW = window.innerWidth || 375;

        const spaceBelow = viewportH - rect.bottom - 10;
        const spaceAbove = rect.top - 10;
        const openUpward = spaceBelow < 160 && spaceAbove > spaceBelow;
        const availSpace = openUpward ? spaceAbove : spaceBelow;
        const maxH = Math.max(120, Math.min(280, Math.floor(availSpace)));

        menu.style.maxHeight = `${maxH}px`;
        menu.style.minWidth = `${rect.width}px`;
        menu.style.width = '';
        menu.style.maxWidth = '';

        menu.style.visibility = 'hidden';
        menu.classList.add('show');
        const actualW = menu.offsetWidth || rect.width;
        let targetLeft = rect.left;
        if (selectEl.id === 'sort-grid' || targetLeft + actualW > viewportW - 16) {
            targetLeft = Math.max(16, rect.right - actualW);
        }
        targetLeft = Math.max(16, Math.min(targetLeft, viewportW - actualW - 16));
        menu.style.left = `${targetLeft + window.scrollX}px`;

        if (openUpward) {
            const renderedH = Math.min(menu.scrollHeight, maxH);
            menu.style.top = `${Math.max(8, rect.top + window.scrollY - renderedH - 4)}px`;
        } else {
            menu.style.top = `${rect.bottom + window.scrollY + 4}px`;
        }
        menu.style.visibility = '';
    }

    function highlightOption(idx) {
        const items = menu.querySelectorAll('.custom-select-option');
        if (!items.length) return;
        activeIdx = Math.max(0, Math.min(idx, items.length - 1));
        items.forEach((item, i) => {
            if (i === activeIdx) {
                item.classList.add('is-active');
                trigger.setAttribute('aria-activedescendant', item.id);
                item.scrollIntoView({ block: 'nearest' });
            } else {
                item.classList.remove('is-active');
            }
        });
    }

    function isOpen() {
        return menu.classList.contains('show');
    }

    function open() {
        closeAllCustomSelects(menu);
        $('.custom-autocomplete-menu').removeClass('show');
        rebuildOptions();
        positionMenu();
        menu.classList.add('show');
        trigger.setAttribute('aria-expanded', 'true');
        const selIdx = Math.max(0, selectEl.selectedIndex);
        highlightOption(selIdx);
    }

    function close(restoreFocus = false) {
        if (!isOpen()) return;
        menu.classList.remove('show');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.removeAttribute('aria-activedescendant');
        activeIdx = -1;
        if (restoreFocus) {
            trigger.focus({ preventScroll: true });
        }
    }

    function chooseOption(idx) {
        const opts = Array.from(selectEl.options);
        const picked = opts[idx];
        if (!picked) return;
        const changed = selectEl.value !== picked.value;
        selectEl.value = picked.value;
        sync();
        close(true);
        if (changed) {
            $(selectEl).trigger('change');
        }
    }

    trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isOpen()) {
            close(false);
        } else {
            open();
        }
    });

    trigger.addEventListener('keydown', (e) => {
        const itemCount = selectEl.options.length;
        if (!itemCount) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!isOpen()) {
                open();
            } else {
                highlightOption((activeIdx + 1) % itemCount);
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (!isOpen()) {
                open();
            } else {
                highlightOption((activeIdx - 1 + itemCount) % itemCount);
            }
        } else if (e.key === 'Home' && isOpen()) {
            e.preventDefault();
            highlightOption(0);
        } else if (e.key === 'End' && isOpen()) {
            e.preventDefault();
            highlightOption(itemCount - 1);
        } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!isOpen()) {
                open();
            } else if (activeIdx >= 0) {
                chooseOption(activeIdx);
            } else {
                close(false);
            }
        } else if (e.key === 'Escape' && isOpen()) {
            e.preventDefault();
            e.stopPropagation();
            close(true);
        } else if (e.key === 'Tab' && isOpen()) {
            close(false);
        }
    });

    selectEl.addEventListener('change', sync);

    window.addEventListener('resize', () => {
        if (isOpen()) positionMenu();
    });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => {
            if (isOpen()) positionMenu();
        });
    }
    window.addEventListener('scroll', () => {
        if (isOpen()) close(false);
    }, { passive: true });

    sync();
    customSelectControllers.push({ menu, isOpen, close, sync });
}

function initCustomSelects() {
    attachCustomSelect(document.getElementById('top_n_select'), {
        triggerClass: 'custom-select-trigger--topn'
    });
    attachCustomSelect(document.getElementById('filter-genre'), {
        triggerClass: 'custom-select-trigger--filter'
    });
    attachCustomSelect(document.getElementById('filter-price'), {
        triggerClass: 'custom-select-trigger--filter'
    });
    attachCustomSelect(document.getElementById('sort-grid'), {
        triggerClass: 'custom-select-trigger--filter custom-select-trigger--full'
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.custom-select-menu') && !e.target.closest('.custom-select-trigger')) {
            closeAllCustomSelects();
        }
    });
}

// MAIN DOM READY INITIALIZATION
$(document).ready(function() {
    const html = document.documentElement;

    // Set initial language from central state (skip hero innerHTML rewrite when default 'id')
    setLang(currentLang, false, true);

    // Inisialisasi Native Autocomplete & Custom Select Dropdowns
    initNativeAutocomplete();
    initCustomSelects();

    // 1. THEME TOGGLE (DARK / LIGHT MODE WITH MORPH ANIMATION & LOCALSTORAGE)
    document.getElementById("theme-btn").addEventListener("click", function() {
        const btn = this;
        btn.classList.add("morphing");

        var isLight = html.getAttribute("data-theme") === "light";
        if (isLight) {
            html.removeAttribute("data-theme");
            safeStorageSet("lf-theme", "dark");
        } else {
            html.setAttribute("data-theme", "light");
            safeStorageSet("lf-theme", "light");
        }

        setTimeout(() => {
            btn.classList.remove("morphing");
        }, 300);
    });

    // 2. STAGGERED FADE-IN ANIMATION FOR RECOMMENDATION CARDS
    let staggerTimers = [];

    function isReducedMotionPreferred() {
        return Boolean(
            window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
    }

    function clearStaggerTimers() {
        staggerTimers.forEach(id => clearTimeout(id));
        staggerTimers = [];
    }

    function triggerStaggeredFadeIn() {
        clearStaggerTimers();
        const $cards = $(".rec-grid .rec-card:visible");
        if (isReducedMotionPreferred()) {
            $cards.addClass("is-visible show").removeClass("stagger-anim");
            return;
        }
        $cards.addClass("is-visible").removeClass("show").addClass("stagger-anim");
        $cards.each(function(index) {
            const $card = $(this);
            const timerId = setTimeout(function() {
                $card.addClass("show");
            }, Math.min(index, 8) * 35);
            staggerTimers.push(timerId);
        });
    }
    triggerStaggeredFadeIn();

    // 3. SEARCH HISTORY (LocalStorage - HELPER TERPUSAT & MAX 4 CHIPS)
    function readSearchHistory() {
        const raw = safeStorageGet('lf-history');
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            const seen = new Set();
            const cleaned = [];
            for (const entry of parsed) {
                if (typeof entry !== 'string') continue;
                const trimmed = entry.trim().slice(0, 100);
                if (!trimmed) continue;
                const lowerKey = trimmed.toLowerCase();
                if (!seen.has(lowerKey)) {
                    seen.add(lowerKey);
                    cleaned.push(trimmed);
                    if (cleaned.length >= 5) break;
                }
            }
            return cleaned;
        } catch (e) {
            return [];
        }
    }

    function saveSearchHistory(query) {
        if (!query || typeof query !== "string") return;
        query = query.trim().slice(0, 100);
        if (query === "") return;
        let history = readSearchHistory();
        history = history.filter(item => item.toLowerCase() !== query.toLowerCase());
        history.unshift(query);
        if (history.length > 5) history.pop();
        safeStorageSet('lf-history', JSON.stringify(history));
    }
    window.saveSearchHistory = saveSearchHistory;

    function renderHistory() {
        const history = readSearchHistory();
        const historyContainer = $("#search-history");
        const containerEl = historyContainer[0];
        if (!containerEl) return;

        historyContainer.find('.hist-chip-group, .hist-clear-all').remove();

        if (history.length === 0) {
            historyContainer.addClass("is-empty").hide();
            return;
        }
        historyContainer.removeClass("is-empty").css("display", "flex");

        const activeLang = normalizeLang(safeStorageGet('lf-lang') || currentLang);
        const delTitle = getI18nValue(activeLang, 'hist-delete-title') || (activeLang === 'en' ? 'Remove from history' : 'Hapus dari riwayat');
        const delAriaTpl = getI18nValue(activeLang, 'hist-delete-aria') || (activeLang === 'en' ? 'Remove {query}' : 'Hapus {query}');
        const clearTitle = getI18nValue(activeLang, 'hist-clear-title') || (activeLang === 'en' ? 'Clear all search history' : 'Bersihkan semua riwayat pencarian');
        const clearAria = getI18nValue(activeLang, 'hist-clear-aria') || (activeLang === 'en' ? 'Clear all history' : 'Bersihkan semua riwayat');

        const visibleHistory = history.slice(0, 4);
        visibleHistory.forEach(item => {
            const group = document.createElement('div');
            group.className = 'hist-chip-group';

            const link = document.createElement('a');
            link.href = `/?q=${encodeURIComponent(item)}`;
            link.className = 'hist-chip-link';
            link.title = item;
            link.textContent = item;

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'hist-chip-del';
            delBtn.setAttribute('data-query', item);
            delBtn.title = delTitle;
            delBtn.setAttribute('aria-label', delAriaTpl.replace('{query}', item));
            delBtn.textContent = '\u00d7';

            group.appendChild(link);
            group.appendChild(delBtn);
            containerEl.appendChild(group);
        });

        // Tombol bersihkan semua riwayat
        const clearText = activeLang === 'en' ? 'Clear' : 'Hapus';

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'hist-clear-all';
        clearBtn.title = clearTitle;
        clearBtn.setAttribute('aria-label', clearAria);

        const trashIcon = document.createElement('i');
        trashIcon.className = 'fas fa-trash-alt hist-clear-icon';
        trashIcon.setAttribute('aria-hidden', 'true');

        const clearSpan = document.createElement('span');
        clearSpan.className = 'hist-clear-text';
        clearSpan.textContent = clearText;

        clearBtn.appendChild(trashIcon);
        clearBtn.appendChild(clearSpan);
        containerEl.appendChild(clearBtn);
    }
    function recordValidatedSearchHistory() {
        if ($('.error-empty-state, .error-msg').length > 0) return;
        const validatedTitle = ($('#share-btn').attr('data-share-title') || '').trim();
        if (validatedTitle) {
            saveSearchHistory(validatedTitle);
        }
    }
    recordValidatedSearchHistory();
    renderHistory();

    // Hapus single history item
    $(document).on('click', '.hist-chip-del', function(e) {
        e.preventDefault();
        e.stopPropagation();
        const targetQuery = $(this).attr('data-query') || '';
        const history = readSearchHistory().filter(item => item.toLowerCase() !== targetQuery.toLowerCase());
        safeStorageSet('lf-history', JSON.stringify(history));
        function recordValidatedSearchHistory() {
        if ($('.error-empty-state, .error-msg').length > 0) return;
        const validatedTitle = ($('#share-btn').attr('data-share-title') || '').trim();
        if (validatedTitle) {
            saveSearchHistory(validatedTitle);
        }
    }
    recordValidatedSearchHistory();
    renderHistory();
    });

    // Hapus seluruh history
    $(document).on('click', '.hist-clear-all', function(e) {
        e.preventDefault();
        e.stopPropagation();
        safeStorageRemove('lf-history');
        function recordValidatedSearchHistory() {
        if ($('.error-empty-state, .error-msg').length > 0) return;
        const validatedTitle = ($('#share-btn').attr('data-share-title') || '').trim();
        if (validatedTitle) {
            saveSearchHistory(validatedTitle);
        }
    }
    recordValidatedSearchHistory();
    renderHistory();
    });

    // =========================================================================
    // 3.5 DYNAMIC HERO SPOTLIGHT ROTATION (ON REFRESH)
    // =========================================================================
    const SPOTLIGHT_POOL = [
        { appid: 1086940, title: "Baldur's Gate 3", tag: "Party-Based RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1086940/48a2fcbda8565bb45025e98fd8ebde8a7203f6a0/header.jpg?t=1777363040" },
        { appid: 292030, title: "The Witcher 3: Wild Hunt", tag: "Story-Rich RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/292030/ad9240e088f953a84aee814034c50a6a92bf4516/header.jpg?t=1768303991" },
        { appid: 1145360, title: "Hades", tag: "Roguelike Action", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg?t=1758127023" },
        { appid: 367520, title: "Hollow Knight", tag: "Metroidvania", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/367520/3c3489495136b26b34f8a9543c7f5645b99d388c/header.jpg?t=1776125684" },
        { appid: 413150, title: "Stardew Valley", tag: "Farming Simulation", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/413150/header.jpg?t=1786554168" },
        { appid: 105600, title: "Terraria", tag: "2D Sandbox Survival", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/105600/header.jpg?t=1769844435" },
        { appid: 1174180, title: "Red Dead Redemption 2", tag: "Open World Adventure", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/header.jpg?t=1759502961" },
        { appid: 1623730, title: "Palworld", tag: "Creature Survival", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1623730/058bd87dc17a7179e07c446aa64d0574ca43ab9d/header.jpg?t=1773936597" },
        { appid: 582010, title: "Monster Hunter: World", tag: "Co-Op Action RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/582010/header.jpg?t=1773328926" },
        { appid: 1172470, title: "Apex Legends™", tag: "Hero Shooter", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1172470/6cf04767652d703b6050da84b82cfb1194258d7d/header.jpg?t=1786031871" },
        { appid: 730, title: "Counter-Strike 2", tag: "Tactical FPS", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/header.jpg?t=1749053861" },
        { appid: 553850, title: "HELLDIVERS™ 2", tag: "Co-Op Shooter", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/553850/850e2f9e5bb15c5706bb9a1edc832f4f782e8be5/header.jpg?t=1786525389" },
        { appid: 359550, title: "Tom Clancy's Rainbow Six Siege", tag: "Tactical FPS", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/359550/cd31c5a197317624687ad580af592e6404d13581/header.jpg?t=1786117431" },
        { appid: 440, title: "Team Fortress 2", tag: "Class-Based FPS", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/440/header.jpg?t=1757348372" },
        { appid: 252490, title: "Rust", tag: "Multiplayer Survival", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/252490/header.jpg?t=1776257232" },
        { appid: 4000, title: "Garry's Mod", tag: "Physics Sandbox", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/4000/header.jpg?t=1776868682" },
        { appid: 578080, title: "PUBG: BATTLEGROUNDS", tag: "Battle Royale", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/578080/841ea38bc58cabb70aef65365cf50bc2d79329d9/header.jpg?t=1775635041" },
        { appid: 739630, title: "Phasmophobia", tag: "Co-Op Ghost Horror", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/739630/c227a2855aba60f3657bc0c3a46515b8c41fb2b6/header.jpg?t=1776847215" },
        { appid: 945360, title: "Among Us", tag: "Social Deduction", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/945360/header.jpg?t=1787088490" },
        { appid: 1085660, title: "Destiny 2", tag: "Looter Shooter", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1085660/header.jpg?t=1765904462" },
        { appid: 381210, title: "Dead by Daylight", tag: "Asymmetrical Horror", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/381210/0d639f88506b8a695c40898ec22dadaaa6698d3e/header_alt_assets_5.jpg?t=1777584780" },
        { appid: 1966720, title: "Lethal Company", tag: "Co-Op Horror", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1966720/header.jpg?t=1775380053" },
        { appid: 346110, title: "ARK: Survival Evolved", tag: "Dinosaur Survival", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/346110/header.jpg?t=1765677889" },
        { appid: 550, title: "Left 4 Dead 2", tag: "Co-Op Zombie FPS", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/550/header.jpg?t=1772742214" },
        { appid: 892970, title: "Valheim", tag: "Viking Survival", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/892970/de0bdcf6c008c508a79d8e75eb91fc67f4bebd5d/header.jpg?t=1765967243" },
        { appid: 230410, title: "Warframe", tag: "Sci-Fi Action RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/230410/a000b4bf98dde5d51cd44206f1ac21d04841017e/header.jpg?t=1786540562" },
        { appid: 2767030, title: "Marvel Rivals", tag: "Team Hero Shooter", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2767030/44ca658ecf9b75216cb652f709ced7ccde96d915/header.jpg?t=1786093208" },
        { appid: 377160, title: "Fallout 4", tag: "Open World RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/377160/header.jpg?t=1764687456" },
        { appid: 960090, title: "Bloons TD 6", tag: "Tower Defense", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/960090/header.jpg?t=1769161752" },
        { appid: 632360, title: "Risk of Rain 2", tag: "Roguelike Shooter", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/632360/header.jpg?t=1775753930" },
        { appid: 275850, title: "No Man's Sky", tag: "Space Exploration", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/275850/84d0df065c36eb8ded7bdf0d8fccd19d43b6c005/header.jpg?t=1787045299" },
        { appid: 489830, title: "The Elder Scrolls V: Skyrim Special Edition", tag: "Fantasy RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/489830/header.jpg?t=1786648247" },
        { appid: 548430, title: "Deep Rock Galactic", tag: "Co-Op Sci-Fi FPS", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/548430/37b58a6c4816ee60b0ca97cb6724d6e904c58c41/header.jpg?t=1786014445" },
        { appid: 620, title: "Portal 2", tag: "Co-Op Puzzle", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/header.jpg?t=1745363004" },
        { appid: 264710, title: "Subnautica", tag: "Ocean Survival", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/264710/header.jpg?t=1777456112" },
        { appid: 108600, title: "Project Zomboid", tag: "Zombie Survival Sim", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/108600/header.jpg?t=1787740093" },
        { appid: 227300, title: "Euro Truck Simulator 2", tag: "Driving Simulation", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/227300/9a81dc3126c56637297b654f9dcac057cfd79b77/header.jpg?t=1785394779" },
        { appid: 990080, title: "Hogwarts Legacy", tag: "Action RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/990080/a3cdc6f40d97df8ac993679c2dd1edeb5222421e/header.jpg?t=1773932856" },
        { appid: 250900, title: "The Binding of Isaac: Rebirth", tag: "Roguelike Dungeon", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/250900/header.jpg?t=1731977365" },
        { appid: 374320, title: "DARK SOULS™ III", tag: "Souls-like Action RPG", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/374320/header.jpg?t=1748630784" },
        { appid: 526870, title: "Satisfactory", tag: "Factory Building Sim", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/526870/header.jpg?t=1749717464" },
        { appid: 1593500, title: "God of War", tag: "Action Adventure", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1593500/header.jpg?t=1763059412" },
        { appid: 289070, title: "Sid Meier’s Civilization® VI", tag: "4X Strategy", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/289070/header.jpg?t=1740607040" },
        { appid: 294100, title: "RimWorld", tag: "Colony Simulation", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/294100/76e0613b8197327299d5dbabb0a7fd7828a689a2/header.jpg?t=1782756789" },
        { appid: 1794680, title: "Vampire Survivors", tag: "Roguelike Survival", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1794680/2ca07b690dde645771125ed9d9206c4c5fde4dd4/header.jpg?t=1781096909" },
        { appid: 782330, title: "DOOM Eternal", tag: "Arena FPS", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/782330/feaf8293bcd2d078422faa547bc0d707c08f606e/header.jpg?t=1783432602" },
        { appid: 255710, title: "Cities: Skylines", tag: "City Builder", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/255710/header.jpg?t=1787052832" },
        { appid: 2379780, title: "Balatro", tag: "Poker Roguelike", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2379780/7a85430784e4d613cdb0547414d8cf16ffa45747/header.jpg?t=1774958057" },
        { appid: 814380, title: "Sekiro™: Shadows Die Twice - GOTY Edition", tag: "Action Adventure", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/814380/header.jpg?t=1762888662" },
        { appid: 1551360, title: "Forza Horizon 5", tag: "Open World Racing", img: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1551360/header.jpg?t=1787677939" }
    ];

    function getRandomSpotlightGames(count = 3) {
        let pool = [...SPOTLIGHT_POOL];
        // Fisher-Yates shuffle
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        return pool.slice(0, count);
    }

    function renderSpotlightCards() {
        const $stack = $("#hero-preview-stack");
        if ($stack.length === 0) return;

        const activeLang = normalizeLang(safeStorageGet('lf-lang') || currentLang);
        const tipTpl = getI18nValue(activeLang, 'spotlight-card-title')
            || (activeLang === 'en' ? 'Find recommendations for {title}' : 'Cari rekomendasi {title}');
        const selectedGames = getRandomSpotlightGames(3);
        const cardHtmls = selectedGames.map((g, idx) => {
            const safeTitle = escapeHtml(g.title);
            const safeTag = escapeHtml(g.tag);
            const safeImg = escapeHtml(g.img);
            const safeFallbackImg = escapeHtml(`https://cdn.akamai.steamstatic.com/steam/apps/${g.appid}/capsule_231x87.jpg`);
            const safeCardTitle = escapeHtml(tipTpl.replace('{title}', g.title));
            const queryParam = encodeURIComponent(g.title);
            return `
                <a href="/?q=${queryParam}" class="preview-mini-card p-card-${idx + 1}" title="${safeCardTitle}" data-spotlight-game="${safeTitle}">
                    <div class="p-card-thumb">
                        <img src="${safeImg}" alt="${safeTitle}" loading="lazy" width="90" height="34" data-fallback-src="${safeFallbackImg}" data-fallback-class="img-error">
                    </div>
                    <div class="p-card-details">
                        <span class="p-card-title">${safeTitle}</span>
                        <div class="p-card-meta">
                            <span class="p-card-tag">${safeTag}</span>
                            <span class="p-card-arrow"><i class="fas fa-arrow-right" aria-hidden="true"></i></span>
                        </div>
                    </div>
                </a>
            `;
        }).join('');

        $stack.html(cardHtmls);
    }

    // Rotasi otomatis setiap kali halaman di-refresh
    renderSpotlightCards();

    // =========================================================================
    // 3.6 INDEPENDENT QUICK-PICK SUGGESTIONS (EMPTY STATE ROTATION)
    // =========================================================================
    const QUICK_PICK_STORAGE_KEY = 'lf-last-quick-picks';

    // Exact catalog titles across genres, independent from SPOTLIGHT_POOL
    const QUICK_PICK_TITLES = [
        "Hades",
        "Stardew Valley",
        "Hollow Knight",
        "The Witcher 3: Wild Hunt",
        "Terraria",
        "Portal 2",
        "Subnautica",
        "Celeste",
        "Slay the Spire",
        "Dead Cells",
        "Factorio",
        "RimWorld",
        "Cities: Skylines",
        "Cuphead",
        "Left 4 Dead 2",
        "Cyberpunk 2077",
        "ELDEN RING",
        "Baldur's Gate 3",
        "Sekiro™: Shadows Die Twice - GOTY Edition",
        "Outer Wilds",
        "Red Dead Redemption 2",
        "Disco Elysium - The Final Cut",
        "Valheim",
        "Deep Rock Galactic",
        "Balatro",
        "Frostpunk",
        "Monster Hunter: World",
        "Persona 5 Royal",
        "DOOM Eternal",
        "It Takes Two"
    ];

    function safeSessionGet(key) {
        try {
            return window.sessionStorage.getItem(key);
        } catch (err) {
            return null;
        }
    }

    function safeSessionSet(key, value) {
        try {
            window.sessionStorage.setItem(key, value);
        } catch (err) {
            // Private browsing or blocked storage: ignore silently
        }
    }

    function shuffleTitles(list) {
        const arr = list.slice();
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    function readLastQuickPicks() {
        const raw = safeSessionGet(QUICK_PICK_STORAGE_KEY);
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter(item => typeof item === 'string' && item.trim() !== '');
        } catch (err) {
            return [];
        }
    }

    function selectQuickPickTitles(count) {
        const lastShownSet = new Set(readLastQuickPicks());
        let candidates = QUICK_PICK_TITLES.filter(title => !lastShownSet.has(title));

        if (candidates.length < count) {
            // Keep unseen titles first if pool ever shrinks below 2 * count
            const seenRemainder = shuffleTitles(
                QUICK_PICK_TITLES.filter(title => lastShownSet.has(title))
            );
            candidates = shuffleTitles(candidates).concat(seenRemainder);
            return candidates.slice(0, count);
        }

        return shuffleTitles(candidates).slice(0, count);
    }

    function renderEmptySuggestionChips() {
        const chipEls = document.querySelectorAll('.empty-suggestions-wrap .suggestion-chip[data-suggestion-game]');
        if (!chipEls.length) return;

        const selected = selectQuickPickTitles(chipEls.length);
        safeSessionSet(QUICK_PICK_STORAGE_KEY, JSON.stringify(selected));

        const activeLang = normalizeLang(safeStorageGet('lf-lang') || currentLang);
        const tipTpl = getI18nValue(activeLang, 'spotlight-card-title')
            || (activeLang === 'en' ? 'Find recommendations for {title}' : 'Cari rekomendasi {title}');

        chipEls.forEach(function(chipEl, idx) {
            const title = selected[idx];
            if (!title) return;
            chipEl.textContent = title;
            chipEl.setAttribute('href', `/?q=${encodeURIComponent(title)}`);
            chipEl.dataset.suggestionGame = title;
            chipEl.setAttribute('title', tipTpl.replace('{title}', title));
        });
    }

    renderEmptySuggestionChips();

    // 4. NON-BLOCKING SKELETON TRANSITION
    window.addEventListener('pageshow', function(e) {
        if (e.persisted && $(".skeleton-card-wrapper").length > 0) {
            window.location.reload();
        }
    });

    const $heroValidationHint = $("#search-validation-hint");
    $("#game_input, #mini-search-input").on("input", function() {
        if ($(this).val().trim() !== "") {
            $(this).removeAttr("aria-invalid");
            if (this.id === "game_input") {
                $heroValidationHint.prop("hidden", true);
                $(this).closest(".search-wrap").removeClass("has-validation-error");
            }
        }
    });

    function showSearchSkeleton(topNVal) {
        const safeCount = Math.min(Math.max(parseInt(topNVal, 10) || 12, 1), 24);
        const fadeMs = isReducedMotionPreferred() ? 0 : 180;
        const loadingLabel = getI18nValue(currentLang, 'loading-status-text')
            || (currentLang === 'en' ? 'Finding similar game recommendations...' : 'Mencari rekomendasi game serupa...');

        $(".container").stop(true, true).fadeOut(fadeMs, function() {
            const skeletonCardHtml = `
                <div class="skeleton-card-wrapper">
                    <div class="skeleton skeleton-card-img"></div>
                    <div class="skeleton-card-row">
                        <div class="skeleton skeleton-line-lg"></div>
                        <div class="skeleton skeleton-line-sm"></div>
                    </div>
                    <div class="skeleton skeleton-line-md"></div>
                    <div class="skeleton skeleton-line-desc"></div>
                    <div class="skeleton skeleton-card-btn"></div>
                </div>
            `;
            const skeletonHtml = `
                <div class="loading-status-banner" role="status" aria-live="polite">
                    <i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i>
                    <span>${escapeHtml(loadingLabel)}</span>
                </div>
                <div class="skeleton skeleton-spotlight"></div>
                <div class="section-header skeleton-section-header"><span class="skeleton skeleton-section-title"></span></div>
                <div class="rec-grid">
                    ${Array(safeCount).fill(skeletonCardHtml).join('')}
                </div>
            `;
            $(this).html(skeletonHtml).fadeIn(isReducedMotionPreferred() ? 0 : 250);
        });
    }

    $('form').on('submit', function(e) {
        let $form = $(this);
        let $queryInput = $form.find('input[name="game_title"], input[name="q"]').first();
        let query = ($queryInput.val() || "").trim();
        if (query === "") {
            e.preventDefault();
            $queryInput.attr("aria-invalid", "true");
            if ($form.attr("id") === "hero-search-form") {
                const errText = getI18nValue(currentLang, 'search-empty-error')
                    || 'Ketik judul game terlebih dahulu sebelum mencari.';
                $heroValidationHint.text(errText).prop("hidden", false);
                const $wrap = $form.find(".search-wrap");
                if (!isReducedMotionPreferred() && $wrap.length) {
                    $wrap.removeClass("has-validation-error");
                    void $wrap[0].offsetWidth;
                }
                $wrap.addClass("has-validation-error");
            }
            $queryInput.trigger("focus");
            return;
        }
        $queryInput.removeAttr("aria-invalid");
        $heroValidationHint.prop("hidden", true);
        $form.find(".search-wrap").removeClass("has-validation-error");

        let $topNInput = $form.find('select[name="top_n"], input[name="top_n"]').first();
        let rawTopN = parseInt($topNInput.val(), 10) || parseInt($("#top_n_select").val(), 10) || 12;
        showSearchSkeleton(rawTopN);
    });

    // Show accessible loading skeleton on quick-pick, spotlight, history, or error suggestion link click
    $(document).on('click', 'a.suggestion-chip, a.preview-mini-card, a.hist-chip-link', function(e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
            return;
        }
        if (this.target && this.target !== '_self') return;
        const selectedTopN = parseInt($("#top_n_select").val(), 10) || 12;
        showSearchSkeleton(selectedTopN);
    });

    // 5. CLIENT-SIDE SORTING, FILTERING & LOAD MORE SYNCHRONIZATION
    const INITIAL_VISIBLE_LIMIT = 8;
    let isExpandedAll = ($('.rec-grid .extra-card').length === 0);

    function matchesCardFilters($card, genreVal, priceVal) {
        const cardGenres = ($card.attr("data-genres") || "").toLowerCase();
        const cardPrice = parseFloat($card.attr("data-price")) || 0;
        const matchGenre = (genreVal === "all") || cardGenres.includes(genreVal);
        if (!matchGenre) return false;

        if (priceVal === "all") return true;
        if (priceVal === "free") return cardPrice === 0;
        if (priceVal === "under10") return cardPrice > 0 && cardPrice <= 10;
        if (priceVal === "under30") return cardPrice > 0 && cardPrice <= 30;
        if (priceVal === "above30") return cardPrice > 30;
        return false;
    }

    function assignCardViewTransitionNames($cards) {
        $cards.each(function(idx) {
            if (!this.dataset.vtId) {
                this.dataset.vtId = `rec-card-${idx}`;
            }
            this.style.viewTransitionName = this.dataset.vtId;
        });
    }

    function clearCardViewTransitionNames($cards) {
        $cards.each(function() {
            this.style.viewTransitionName = '';
        });
    }

    function applyGridChange(updateFn) {
        const $cards = $(".rec-grid .rec-card");
        if (
            typeof document.startViewTransition !== "function" ||
            isReducedMotionPreferred() ||
            $cards.length === 0
        ) {
            updateFn(true);
            return;
        }

        assignCardViewTransitionNames($cards);
        let transition = null;
        try {
            transition = document.startViewTransition(() => {
                updateFn(false);
            });
        } catch (err) {
            clearCardViewTransitionNames($cards);
            updateFn(true);
            return;
        }

        if (transition && transition.finished && typeof transition.finished.finally === "function") {
            transition.finished.finally(() => {
                clearCardViewTransitionNames($cards);
            });
        } else {
            clearCardViewTransitionNames($cards);
        }
    }

    function syncCardsVisibility(animate = true) {
        clearStaggerTimers();
        let genreVal = $("#filter-genre").val() ? $("#filter-genre").val().toLowerCase() : "all";
        let priceVal = $("#filter-price").val() || "all";
        let isFilterActive = (genreVal !== "all" || priceVal !== "all");
        let matchedIndex = 0;
        let hiddenExtraCount = 0;

        $(".rec-grid .rec-card").each(function() {
            let $card = $(this);
            if (matchesCardFilters($card, genreVal, priceVal)) {
                if (isFilterActive || isExpandedAll || matchedIndex < INITIAL_VISIBLE_LIMIT) {
                    $card.removeClass("extra-card").addClass("is-visible").stop(true, true).css("display", "");
                    if (!animate) {
                        $card.removeClass("stagger-anim").addClass("show");
                    }
                } else {
                    $card.addClass("extra-card").stop(true, true).css("display", "none");
                    hiddenExtraCount++;
                }
                matchedIndex++;
            } else {
                $card.stop(true, true).css("display", "none");
            }
        });

        if (isFilterActive || isExpandedAll || hiddenExtraCount === 0) {
            $("#load-more-container").hide();
        } else {
            let btnText = (currentLang === 'en')
                ? `Load More (${hiddenExtraCount} Games)`
                : `Tampilkan Lebih Banyak (${hiddenExtraCount} Game)`;
            $('[data-i18n="load-more-btn"]').text(btnText);
            $("#load-more-container").show();
        }

        if (animate) {
            triggerStaggeredFadeIn();
        }

        if (matchedIndex === 0) {
            const emptyText = getI18nValue(currentLang, 'empty-filter-msg')
                || 'Tidak ada game rekomendasi yang cocok dengan kombinasi filter ini.';
            const resetLabel = getI18nValue(currentLang, 'reset-filter-btn')
                || (currentLang === 'en' ? 'Reset Filters' : 'Atur Ulang Filter');
            if ($("#empty-filter-msg").length === 0) {
                $(".rec-grid").after(
                    `<div id="empty-filter-msg" class="empty-filter-box" role="status">` +
                    `<i class="fas fa-filter empty-filter-icon" aria-hidden="true"></i>` +
                    `<p class="empty-filter-text" data-i18n="empty-filter-msg">${escapeHtml(emptyText)}</p>` +
                    `<button type="button" id="reset-filters-btn" class="empty-filter-reset-btn" data-i18n="reset-filter-btn">${escapeHtml(resetLabel)}</button>` +
                    `</div>`
                );
            } else {
                $("#empty-filter-msg").find('[data-i18n="empty-filter-msg"]').text(emptyText);
                $("#empty-filter-msg").find('[data-i18n="reset-filter-btn"]').text(resetLabel);
                $("#empty-filter-msg").show();
            }
        } else {
            $("#empty-filter-msg").hide();
        }
    }

    $(document).on("click", "#reset-filters-btn", function() {
        applyGridChange((shouldAnimate) => {
            $("#filter-genre").val("all");
            $("#filter-price").val("all");
            syncAllCustomSelects();
            syncCardsVisibility(shouldAnimate);
        });
        const $genreTrigger = $('.custom-select-trigger[data-for="filter-genre"]');
        if ($genreTrigger.length) {
            $genreTrigger.trigger("focus");
        } else {
            $("#filter-genre").trigger("focus");
        }
    });

    $("#sort-grid").on("change", function() {
        let sortBy = $(this).val();
        let grid = $(".rec-grid");
        let cards = grid.children(".rec-card").get();

        cards.sort(function(a, b) {
            let valA, valB;
            if (sortBy === "price_asc") {
                valA = parseFloat($(a).attr("data-price")) || 0;
                valB = parseFloat($(b).attr("data-price")) || 0;
                return valA - valB;
            } else if (sortBy === "rating_desc") {
                valA = parseFloat($(a).attr("data-rating")) || 0;
                valB = parseFloat($(b).attr("data-rating")) || 0;
                return valB - valA;
            } else {
                valA = parseFloat($(a).attr("data-similarity-pct")) || parseFloat($(a).attr("data-match-val")) || parseFloat($(a).attr("data-match")) || 0;
                valB = parseFloat($(b).attr("data-similarity-pct")) || parseFloat($(b).attr("data-match-val")) || parseFloat($(b).attr("data-match")) || 0;
                return valB - valA;
            }
        });
        applyGridChange((shouldAnimate) => {
            $.each(cards, function(index, card) { grid.append(card); });
            syncCardsVisibility(shouldAnimate);
        });
    });

    function applyFilters() {
        applyGridChange((shouldAnimate) => {
            syncCardsVisibility(shouldAnimate);
        });
    }

    $("#filter-genre, #filter-price").on("change", applyFilters);

    // 6. SHARE LINK (COPY CLIPBOARD WITH FALLBACK)
    function fallbackCopyToClipboard(text) {
        return new Promise((resolve, reject) => {
            try {
                const textarea = document.createElement('textarea');
                textarea.value = text;
                textarea.setAttribute('readonly', '');
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                document.body.appendChild(textarea);
                textarea.focus();
                textarea.select();
                const copied = document.execCommand('copy');
                document.body.removeChild(textarea);
                if (copied) {
                    resolve();
                } else {
                    reject(new Error('Clipboard copy command failed'));
                }
            } catch (err) {
                reject(err);
            }
        });
    }

    function copyTextToClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text).catch(() => fallbackCopyToClipboard(text));
        }
        return fallbackCopyToClipboard(text);
    }

    let shareBtnTimer = null;

    $("#share-btn").on("click", function() {
        let actualTitleAttr = ($(this).attr("data-share-title") || $("#game_input").val() || "").trim();
        let currentUrl = actualTitleAttr
            ? window.location.origin + "/?q=" + encodeURIComponent(actualTitleAttr)
            : window.location.href;
        let btn = $(this);
        let copiedText = getI18nValue(currentLang, 'copied-text') || 'Tersalin!';

        copyTextToClipboard(currentUrl).then(() => {
            clearTimeout(shareBtnTimer);
            btn.addClass("is-copied");
            btn.html(`<i class="fas fa-check" aria-hidden="true"></i> <span>${escapeHtml(copiedText)}</span>`);
            shareBtnTimer = setTimeout(() => {
                const shareLabel = getI18nValue(currentLang, 'share-btn') || 'Share';
                btn.removeClass("is-copied");
                btn.html(`<i class="fas fa-link" aria-hidden="true"></i> <span data-i18n="share-btn">${escapeHtml(shareLabel)}</span>`);
            }, 1500);
        }).catch(() => {
            let promptMsg = (currentLang === 'en') ? 'Copy this link:' : 'Salin link berikut:';
            window.prompt(promptMsg, currentUrl);
        });
    });

    // 7. MODAL XAI LOGIC & ACCESSIBILITY FOCUS TRAP
    const modal = document.getElementById('ai-modal');
    const infoBtn = document.getElementById('info-btn');
    const closeBtn = document.getElementById('close-modal');
    let savedScrollY = 0;
    let isBodyScrollLocked = false;
    let lastGameModalTrigger = null;

    function lockBodyScroll() {
        if (isBodyScrollLocked) return;
        savedScrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
        document.documentElement.classList.add('modal-open');
        document.body.classList.add('modal-open');
        document.body.style.position = 'fixed';
        document.body.style.top = `-${savedScrollY}px`;
        document.body.style.left = '0';
        document.body.style.right = '0';
        document.body.style.width = '100%';
        isBodyScrollLocked = true;
    }

    function unlockBodyScroll() {
        if (!isBodyScrollLocked) return;
        const restoreY = savedScrollY;
        document.documentElement.classList.remove('modal-open');
        document.body.classList.remove('modal-open');
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.width = '';
        isBodyScrollLocked = false;
        window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' });
    }

    function blockBackdropTouchMove(overlayEl) {
        if (!overlayEl) return;
        overlayEl.addEventListener('touchmove', function(e) {
            if (!e.target.closest('.modal-content')) {
                e.preventDefault();
            }
        }, { passive: false });
    }

    function openOverlayElement(overlayEl) {
        if (!overlayEl) return;
        if (overlayEl._closeTimer) {
            clearTimeout(overlayEl._closeTimer);
            overlayEl._closeTimer = null;
        }
        overlayEl.classList.remove('closing');
        overlayEl.classList.add('show');
        overlayEl.setAttribute('aria-hidden', 'false');
    }

    function closeOverlayWithAnimation(overlayEl) {
        if (!overlayEl || !overlayEl.classList.contains('show')) return;
        if (overlayEl._closeTimer) {
            clearTimeout(overlayEl._closeTimer);
            overlayEl._closeTimer = null;
        }
        overlayEl.classList.remove('show');
        overlayEl.setAttribute('aria-hidden', 'true');
        if (isReducedMotionPreferred()) {
            overlayEl.classList.remove('closing');
            return;
        }
        overlayEl.classList.add('closing');
        overlayEl._closeTimer = setTimeout(() => {
            overlayEl.classList.remove('closing');
            overlayEl._closeTimer = null;
        }, 170);
    }

    function openAiModal() {
        if (!modal) return;
        lockBodyScroll();
        openOverlayElement(modal);
        if (closeBtn) closeBtn.focus({ preventScroll: true });
    }

    function closeAiModal() {
        if (!modal || !modal.classList.contains('show')) return;
        closeOverlayWithAnimation(modal);
        unlockBodyScroll();
        if (infoBtn) infoBtn.focus({ preventScroll: true });
    }

    blockBackdropTouchMove(modal);

    if (infoBtn) {
        infoBtn.addEventListener('click', openAiModal);
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', closeAiModal);
    }

    window.addEventListener('click', function(e) {
        if (e.target === modal) {
            closeAiModal();
        }
    });

    // Universal focus trap helper for modals (WCAG AA & Keyboard navigation)
    function setupModalFocusTrap(modalEl, closeFunction) {
        if (!modalEl) return;
        modalEl.addEventListener('keydown', function(e) {
            if (e.key === 'Tab') {
                const focusable = Array.from(
                    modalEl.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
                ).filter(el => el.offsetParent !== null);
                if (!focusable.length) return;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];

                if (!modalEl.contains(document.activeElement)) {
                    first.focus();
                    e.preventDefault();
                    return;
                }

                if (e.shiftKey) {
                    if (document.activeElement === first) {
                        last.focus();
                        e.preventDefault();
                    }
                } else {
                    if (document.activeElement === last) {
                        first.focus();
                        e.preventDefault();
                    }
                }
            }
        });
    }

    setupModalFocusTrap(modal, closeAiModal);
    setupModalFocusTrap(document.getElementById('game-detail-modal'), closeGameModal);

    // 8. TOGGLE ACCORDION BOBOT AI
    $(document).off("click", "#toggle-bobot").on("click", "#toggle-bobot", function() {
        const $btn = $(this);
        const $panel = $("#content-bobot");
        const willExpand = $btn.attr("aria-expanded") !== "true";
        $btn.attr("aria-expanded", String(willExpand));
        $panel.toggleClass("is-opening", willExpand && !isReducedMotionPreferred());
        $panel.stop(true, true).slideToggle(isReducedMotionPreferred() ? 0 : 280, function() {
            $panel.removeClass("is-opening");
            $btn.attr("aria-expanded", String($panel.is(":visible")));
        });
        $btn.find(".toggle-icon").toggleClass("rotate", willExpand);
    });

    // LANGUAGE TOGGLE EVENT
    $('#lang-btn').on('click', function() {
        let nextLang = (currentLang === 'id') ? 'en' : 'id';
        setLang(nextLang, true);
    });

    // 10. GAME DETAIL MODAL
    const gmodal = document.getElementById('game-detail-modal');
    const closeGModal = document.getElementById('close-gmodal');
    blockBackdropTouchMove(gmodal);

    let startY = 0, currentY = 0;
    const $modalContent = $('#game-detail-modal .modal-content');
    $modalContent.on('touchstart', function(e) {
        const scrollEl = document.getElementById('gmodal-scroll-container');
        const inScrollArea = $(e.target).closest('#gmodal-scroll-container, #gmodal-desc').length > 0;
        if (!inScrollArea || !scrollEl || scrollEl.scrollTop <= 0) {
            startY = e.originalEvent.touches[0].clientY;
            currentY = startY;
        } else {
            startY = 0;
            currentY = 0;
        }
    });
    $modalContent.on('touchmove', function(e) {
        if (startY === 0) return;
        currentY = e.originalEvent.touches[0].clientY;
        let diff = currentY - startY;
        if (diff > 0) {
            const scrollEl = document.getElementById('gmodal-scroll-container');
            const descEl = document.getElementById('gmodal-desc');
            const atDescTop = !$(e.target).closest('#gmodal-desc').length || !descEl || descEl.scrollTop <= 0;
            const atContainerTop = !scrollEl || scrollEl.scrollTop <= 0;
            if (atDescTop && atContainerTop) {
                e.preventDefault();
                $modalContent.css('transform', `translateY(${diff}px) scale(0.98)`);
            }
        }
    });
    $modalContent.on('touchend', function() {
        if (startY === 0) return;
        let diff = currentY - startY;
        if (diff > 120) { closeGameModal(); }
        $modalContent.css('transform', '');
        startY = 0;
        currentY = 0;
    });

    function renderFeatureList(featuresObj, isTop = true) {
        let emptyMsgKey = 'no-other-matches';
        let emptyMsg = (i18nDict[currentLang] && i18nDict[currentLang][emptyMsgKey]) ? i18nDict[currentLang][emptyMsgKey] : 'Tidak ada kecocokan tambahan';
        let emptyHtml = `<div class="xai-empty-msg" data-i18n="${emptyMsgKey}">${escapeHtml(emptyMsg)}</div>`;

        if (!featuresObj) return emptyHtml;
        let items = [];

        if (featuresObj.genres && Array.isArray(featuresObj.genres)) {
            featuresObj.genres.forEach(g => {
                let name = (typeof g === 'object' && g !== null) ? g.name : g;
                let pct = (typeof g === 'object' && g !== null && g.pct !== undefined) ? g.pct : null;
                let score = (typeof g === 'object' && g !== null && g.score !== undefined) ? g.score : 0;
                items.push({ type: 'Genre', name: name, pct: pct, score: score });
            });
        }
        if (featuresObj.tags && Array.isArray(featuresObj.tags)) {
            featuresObj.tags.forEach(t => {
                let name = (typeof t === 'object' && t !== null) ? t.name : t;
                let pct = (typeof t === 'object' && t !== null && t.pct !== undefined) ? t.pct : null;
                let score = (typeof t === 'object' && t !== null && t.score !== undefined) ? t.score : 0;
                items.push({ type: 'Tag', name: name, pct: pct, score: score });
            });
        }

        if (items.length === 0) return emptyHtml;

        items.sort((a, b) => (b.pct || b.score || 0) - (a.pct || a.score || 0));

        function buildBadgeHtml(item) {
            let label = item.type === 'Genre' ? `Genre: ${escapeHtml(item.name)}` : escapeHtml(item.name);
            let parsedPct = Number(item.pct);
            let hasPct = (item.pct !== null && item.pct !== undefined && Number.isFinite(parsedPct) && parsedPct > 0);
            let badgeClass = hasPct ? 'xai-badge-with-score' : 'xai-badge-no-score';
            let pctText = hasPct
                ? ` <span class="badge-pct">&middot; ${Math.round(parsedPct)}%</span>`
                : '';
            return `<span class="${badgeClass}">${label}${pctText}</span>`;
        }

        if (isTop || items.length <= 4) {
            let html = '<div class="xai-badge-group">';
            items.forEach(item => {
                html += buildBadgeHtml(item);
            });
            html += '</div>';
            return html;
        } else {
            let initialItems = items.slice(0, 4);
            let hiddenItems = items.slice(4);
            let hiddenCount = hiddenItems.length;

            let html = '<div class="xai-badge-group">';
            initialItems.forEach(item => {
                html += buildBadgeHtml(item);
            });
            html += '</div>';

            html += `<div class="xai-badge-group-extra" style="display: none;" data-hidden-count="${hiddenCount}">`;
            html += '<div class="xai-badge-group">';
            hiddenItems.forEach(item => {
                html += buildBadgeHtml(item);
            });
            html += '</div>';
            html += '</div>';

            let btnText = (currentLang === 'en') ? `Show All (${hiddenCount} more)` : `Tampilkan Semua (${hiddenCount} lainnya)`;
            html += `<button type="button" class="btn-toggle-other-features">
                <span class="toggle-text">${btnText}</span>
                <i class="fas fa-chevron-down toggle-chevron" aria-hidden="true"></i>
            </button>`;

            return html;
        }
    }

    $(document).on('click', '.btn-toggle-other-features', function(e) {
        e.preventDefault();
        let btn = $(this);
        let extraContainer = btn.siblings('.xai-badge-group-extra');
        let chevron = btn.find('i');
        let textSpan = btn.find('.toggle-text');
        let hiddenCount = extraContainer.attr('data-hidden-count');
        const slideMs = isReducedMotionPreferred() ? 0 : 220;

        if (extraContainer.is(':visible')) {
            extraContainer.slideUp(slideMs);
            chevron.removeClass('is-expanded');
            let showText = (currentLang === 'en') ? `Show All (${hiddenCount} more)` : `Tampilkan Semua (${hiddenCount} lainnya)`;
            textSpan.text(showText);
        } else {
            extraContainer.slideDown(slideMs);
            chevron.addClass('is-expanded');
            let hideText = (currentLang === 'en') ? `Show Less` : `Sembunyikan`;
            textSpan.text(hideText);
        }
    });

    function extractCardModalData(card) {
        let topFeatures = {};
        let otherFeatures = {};
        try {
            topFeatures = JSON.parse(card.attr('data-top-features') || '{}');
        } catch(err) { topFeatures = {}; }
        try {
            otherFeatures = JSON.parse(card.attr('data-other-features') || '{}');
        } catch(err) { otherFeatures = {}; }

        return {
            name: card.attr('data-name') || '',
            appid: card.attr('data-appid') || '',
            image: card.attr('data-image') || '',
            simPct: card.attr('data-similarity-pct') || card.attr('data-match-val') || '90',
            cosineScore: card.attr('data-cosine-score') || card.attr('data-score') || '0.90',
            xaiId: card.attr('data-xai-id') || card.attr('data-exp-id') || '',
            xaiEn: card.attr('data-xai-en') || card.attr('data-exp-en') || '',
            isSparse: card.attr('data-is-sparse') === 'true',
            isSparseMatch: (card.attr('data-is-sparse-match') === 'true') || (card.attr('data-is-sparse') === 'true'),
            isTightCluster: card.attr('data-is-tight-cluster') === 'true',
            ratingScore: card.attr('data-rating') || '0',
            ratingTotal: card.attr('data-rating-total') || '0',
            ratingPositive: card.attr('data-rating-positive') || '0',
            price: card.attr('data-price') || '0',
            desc: card.attr('data-desc') || '',
            topFeatures: topFeatures,
            otherFeatures: otherFeatures
        };
    }

    function buildHighlightedDescription(desc, topFeatures) {
        let highlightedDesc = escapeHtml(desc);
        if (!topFeatures || (!Array.isArray(topFeatures.genres) && !Array.isArray(topFeatures.tags))) {
            return highlightedDesc;
        }
        const keywords = [];
        const collectKeywords = (list) => {
            if (!Array.isArray(list)) return;
            list.forEach(item => {
                const rawName = (typeof item === 'object' && item !== null) ? (item.name || '') : String(item || '');
                if (rawName.trim()) {
                    keywords.push(escapeHtml(rawName.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                }
            });
        };
        collectKeywords(topFeatures.genres);
        collectKeywords(topFeatures.tags);
        if (keywords.length === 0) return highlightedDesc;

        const regex = new RegExp(`\\b(${keywords.join('|')})\\b`, 'gi');
        return highlightedDesc.replace(regex, function(match, p1, offset, fullStr) {
            const after = fullStr[offset + match.length] || '';
            if (after === ';') {
                const prefix = fullStr.slice(Math.max(0, offset - 3), offset);
                if (prefix.endsWith('&') || prefix.endsWith('&#') || /&#x$/i.test(prefix)) {
                    return match;
                }
            }
            return `<span class="xai-highlight">${match}</span>`;
        });
    }

    function openGameModal(targetSimPct, triggerEl) {
        if (!gmodal) return;
        closeAllTooltips();
        lastGameModalTrigger = triggerEl || document.activeElement;
        lockBodyScroll();
        openOverlayElement(gmodal);

        const scrollContainer = document.getElementById('gmodal-scroll-container');
        if (scrollContainer) {
            scrollContainer.scrollTop = 0;
            checkGmodalScrollPosition(scrollContainer);
        }

        if (closeGModal) {
            closeGModal.focus({ preventScroll: true });
        }

        animateSimilarityScore(targetSimPct);
        staggerFeatureBadges();
    }

    $(document).on('click', '.btn-open-game-modal', function(e) {
        e.preventDefault();
        $('.rec-card').removeClass('active-modal-card');
        const card = $(this).closest('.rec-card');
        card.addClass('active-modal-card');

        const data = extractCardModalData(card);
        const matchInfo = getMatchTier(data.simPct, data.isSparseMatch);

        const gmodalImg = document.getElementById('gmodal-img');
        const safeAppId = isPositiveIntId(data.appid) ? data.appid.trim() : '';
        const safeFallbackUrl = safeAppId
            ? `https://cdn.akamai.steamstatic.com/steam/apps/${safeAppId}/capsule_616x353.jpg`
            : '';
        const safePrimaryUrl = isSafeSteamImageUrl(data.image)
            ? data.image.trim()
            : safeFallbackUrl;

        if (gmodalImg) {
            delete gmodalImg.dataset.fallbackApplied;
            delete gmodalImg.dataset.fallbackTerminated;
            gmodalImg.classList.remove('img-error');
            if (gmodalImg.parentElement) {
                gmodalImg.parentElement.classList.remove('has-img-error');
            }
            gmodalImg.setAttribute('alt', data.name || '');

            if (safeFallbackUrl) {
                gmodalImg.setAttribute('data-fallback-src', safeFallbackUrl);
            } else {
                gmodalImg.removeAttribute('data-fallback-src');
            }
            if (safePrimaryUrl) {
                gmodalImg.setAttribute('src', safePrimaryUrl);
            } else {
                gmodalImg.removeAttribute('src');
                gmodalImg.dataset.fallbackTerminated = 'true';
                gmodalImg.classList.add('img-error');
                if (gmodalImg.parentElement) {
                    gmodalImg.parentElement.classList.add('has-img-error');
                }
            }
        }
        $('#gmodal-title').text(data.name);
        const modalPriceNum = parseFloat(data.price);
        $('#gmodal-price').text(
            (!isNaN(modalPriceNum) && modalPriceNum === 0)
                ? (getI18nValue(currentLang, 'spotlight-price-free') || (currentLang === 'en' ? 'Free to Play' : 'Gratis (Free to Play)'))
                : (Number.isFinite(modalPriceNum) ? `$${modalPriceNum.toFixed(2)}` : '')
        );
        const modalRatingInfo = getSteamRatingInfo(
            data.ratingScore,
            data.ratingTotal,
            data.ratingPositive,
            currentLang
        );
        $('#gmodal-rating').html(
            `<i class="${modalRatingInfo.iconClass}" aria-hidden="true"></i> <span>${escapeHtml(modalRatingInfo.fullLabel)}</span>`
        );
        $('#gmodal-match').text(formatMatchScoreText(data.simPct, currentLang, data.isSparseMatch)).attr('class', 'match-badge gmodal-match-badge ' + matchInfo.badgeClass);
        $('#gmodal-similarity-box').toggleClass('is-sparse-match', Boolean(data.isSparseMatch));

        $('#gmodal-match-pct').text(data.simPct + '%');
        $('#gmodal-cosine-score').text(`(Cosine: ${data.cosineScore})`);

        const activeXaiText = (currentLang === 'en') ? (data.xaiEn || data.xaiId) : (data.xaiId || data.xaiEn);
        $('#gmodal-xai').text(activeXaiText);

        if (data.isSparseMatch) {
            const sparseMsg = getI18nValue(currentLang, 'sparse-notice') || '';
            $('#gmodal-sparse-notice-text').text(sparseMsg);
            $('#gmodal-sparse-notice').show();
        } else {
            $('#gmodal-sparse-notice').hide();
        }

        if (data.isTightCluster) {
            const tightMsg = getI18nValue(currentLang, 'tight-cluster-notice') || '';
            $('#gmodal-tight-notice-text').text(tightMsg);
            $('#gmodal-tight-notice').show();
        } else {
            $('#gmodal-tight-notice').hide();
        }

        $('#gmodal-top-features').html(renderFeatureList(data.topFeatures, true));
        $('#gmodal-other-features').html(renderFeatureList(data.otherFeatures, false));

        const fallbackText = getI18nValue(currentLang, 'fallback_desc') || 'Informasi detail untuk game ini belum tersedia di sistem kami.';
        if (!data.desc || data.desc.trim() === '' || data.desc === 'nan') {
            $('#gmodal-desc').html(`<span data-i18n="fallback_desc">${escapeHtml(fallbackText)}</span>`);
            $('.gmodal-synopsis-notice').hide();
        } else {
            $('#gmodal-desc').html(buildHighlightedDescription(data.desc, data.topFeatures));
            if (currentLang === 'id') {
                $('.gmodal-synopsis-notice').show();
            } else {
                $('.gmodal-synopsis-notice').hide();
            }
        }
        $('#gmodal-steam').attr(
            'href',
            safeAppId ? `https://store.steampowered.com/app/${safeAppId}` : 'https://store.steampowered.com/'
        );

        $('#gmodal-copy-link').attr('data-game-title', data.name);
        openGameModal(data.simPct, this);
    });

    let similarityRafId = null;

    function animateSimilarityScore(targetPctStr) {
        if (similarityRafId !== null) {
            cancelAnimationFrame(similarityRafId);
            similarityRafId = null;
        }
        let targetVal = parseFloat(targetPctStr) || 0;
        let isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let $pctEl = $('#gmodal-match-pct');
        let $barEl = $('#gmodal-progress-bar');

        if (isReducedMotion) {
            $pctEl.text(targetVal.toFixed(1) + '%');
            $barEl.css('transform', `scaleX(${Math.max(0, Math.min(targetVal, 100)) / 100})`);
            return;
        }

        let startVal = 0;
        let duration = 600;
        let startTime = null;

        $pctEl.text('0.0%');
        $barEl.css('transform', 'scaleX(0)');

        function step(timestamp) {
            if (!startTime) startTime = timestamp;
            let progress = Math.min((timestamp - startTime) / duration, 1);
            let currentVal = startVal + progress * (targetVal - startVal);

            $pctEl.text(currentVal.toFixed(1) + '%');
            $barEl.css('transform', `scaleX(${Math.max(0, Math.min(currentVal, 100)) / 100})`);

            if (progress < 1) {
                similarityRafId = requestAnimationFrame(step);
            } else {
                similarityRafId = null;
                $pctEl.text(targetVal.toFixed(1) + '%');
                $barEl.css('transform', `scaleX(${Math.max(0, Math.min(targetVal, 100)) / 100})`);
            }
        }

        similarityRafId = requestAnimationFrame(step);
    }

    function staggerFeatureBadges() {
        let isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (isReducedMotion) return;

        $('#gmodal-top-features .xai-badge-with-score, #gmodal-top-features .xai-badge-no-score').each(function(idx) {
            $(this).css('animation-delay', (idx * 85) + 'ms');
        });
        $('#gmodal-other-features .xai-badge-with-score, #gmodal-other-features .xai-badge-no-score').each(function(idx) {
            $(this).css('animation-delay', ((idx + 2) * 85) + 'ms');
        });
    }

    function checkGmodalScrollPosition(el) {
        if (!el) return;
        const isScrollable = el.scrollHeight > el.clientHeight + 5;
        const isAtBottom = (el.scrollTop + el.clientHeight) >= (el.scrollHeight - 10);

        if (!isScrollable) {
            $(el).addClass('no-scroll').removeClass('at-bottom');
        } else if (isAtBottom) {
            $(el).addClass('at-bottom').removeClass('no-scroll');
        } else {
            $(el).removeClass('at-bottom no-scroll');
        }
    }

    $('#gmodal-scroll-container').on('scroll', function() {
        checkGmodalScrollPosition(this);
    });

    let gmodalCopyTimer = null;

    $(document).on('click', '#gmodal-copy-link', function(e) {
        e.preventDefault();
        let gameTitle = $(this).attr('data-game-title') || $('#gmodal-title').text().trim();
        let currentUrl = window.location.origin + "/?q=" + encodeURIComponent(gameTitle);

        let btn = $(this);
        let copiedText = getI18nValue(currentLang, 'copied-text') || 'Tersalin!';

        copyTextToClipboard(currentUrl).then(() => {
            clearTimeout(gmodalCopyTimer);
            btn.addClass("is-copied");
            btn.html(`<i class="fas fa-check" aria-hidden="true"></i> <span>${escapeHtml(copiedText)}</span>`);
            gmodalCopyTimer = setTimeout(() => {
                const originalBtnText = getI18nValue(currentLang, 'gmodal-copy-btn') || 'Salin Link Game';
                btn.removeClass("is-copied");
                btn.html(`<i class="fas fa-link" aria-hidden="true"></i> <span data-i18n="gmodal-copy-btn">${escapeHtml(originalBtnText)}</span>`);
            }, 1500);
        }).catch(() => {
            let promptMsg = (currentLang === 'en') ? 'Copy this game link:' : 'Salin link game berikut:';
            window.prompt(promptMsg, currentUrl);
        });
    });

    function initScrollReveal() {
        const elements = document.querySelectorAll('.spotlight, .section-header');
        elements.forEach(el => el.classList.add('reveal-on-scroll'));

        if ('IntersectionObserver' in window) {
            const observer = new IntersectionObserver((entries, obs) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('is-visible');
                        obs.unobserve(entry.target);
                    }
                });
            }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });

            elements.forEach(el => observer.observe(el));
        } else {
            elements.forEach(el => el.classList.add('is-visible'));
        }
    }

    initScrollReveal();

    function closeAllTooltips() {
        $('.custom-tooltip-wrapper').removeClass('tooltip-active');
        $('.custom-tooltip-wrapper .tooltip-trigger').attr('aria-expanded', 'false');
    }

    $(document).on('click', '.custom-tooltip-wrapper .tooltip-trigger', function(e) {
        e.stopPropagation();
        const $wrapper = $(this).closest('.custom-tooltip-wrapper');
        const willOpen = !$wrapper.hasClass('tooltip-active');
        closeAllTooltips();
        if (willOpen) {
            $wrapper.addClass('tooltip-active');
            $(this).attr('aria-expanded', 'true');
        }
    });

    $(document).on('click', '.custom-tooltip-wrapper', function(e) {
        e.stopPropagation();
    });

    $(document).on('click', function() {
        closeAllTooltips();
    });

    function closeGameModal() {
        if (similarityRafId !== null) {
            cancelAnimationFrame(similarityRafId);
            similarityRafId = null;
        }
        closeAllTooltips();
        if (gmodal && gmodal.classList.contains('show')) {
            closeOverlayWithAnimation(gmodal);
            unlockBodyScroll();
            if (lastGameModalTrigger && typeof lastGameModalTrigger.focus === 'function') {
                lastGameModalTrigger.focus({ preventScroll: true });
            }
            lastGameModalTrigger = null;
        }
        $('.rec-card').removeClass('active-modal-card');
    }

    if (closeGModal) {
        closeGModal.addEventListener('click', closeGameModal);
    }

    window.addEventListener('click', function(e) {
        if (e.target === gmodal) {
            closeGameModal();
        }
    });

    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            if ($('.custom-tooltip-wrapper.tooltip-active').length > 0) {
                e.preventDefault();
                closeAllTooltips();
                return;
            }
            if (gmodal && gmodal.classList.contains('show')) {
                closeGameModal();
            } else if (modal && modal.classList.contains('show')) {
                closeAiModal();
            }
        }
    });

    $(document).on('click', '#load-more-btn', function() {
        clearStaggerTimers();
        isExpandedAll = true;
        const $newlyRevealed = $('.rec-grid .extra-card');
        if (isReducedMotionPreferred()) {
            $newlyRevealed
                .removeClass('extra-card stagger-anim')
                .addClass('is-visible show')
                .stop(true, true)
                .css('display', '');
            $('#load-more-container').hide();
            return;
        }
        $newlyRevealed
            .removeClass('extra-card show')
            .addClass('is-visible stagger-anim')
            .stop(true, true)
            .css('display', '');
        $newlyRevealed.each(function(index) {
            const $card = $(this);
            const timerId = setTimeout(function() {
                $card.addClass('show');
            }, 20 + Math.min(index, 8) * 35);
            staggerTimers.push(timerId);
        });
        $('#load-more-container').fadeOut(300);
    });

    $(window).on('scroll', function() {
        if (isBodyScrollLocked) return;
        if ($(this).scrollTop() > 300) { $('.navbar').addClass('scrolled'); } 
        else { $('.navbar').removeClass('scrolled'); }
        if ($(this).scrollTop() > 250) {
            $('#scroll-top-btn').addClass('show');
        } else {
            $('#scroll-top-btn').removeClass('show');
        }
    });

    $('#scroll-top-btn').on('click', function() {
        if (isReducedMotionPreferred()) {
            window.scrollTo({ top: 0, behavior: 'auto' });
            return;
        }
        $('html, body').animate({ scrollTop: 0 }, 400);
    });

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('.rec-card .match-badge').each(function() {
        let $this = $(this);
        let $card = $this.closest('.rec-card');
        let isSparse = ($card.attr('data-is-sparse-match') === 'true') || ($card.attr('data-is-sparse') === 'true');
        let attrVal = $card.attr('data-similarity-pct') || $card.attr('data-match-val');
        let text = $this.text().trim();
        let match = text.match(/(\d+(?:\.\d+)?)/);
        let targetVal = parseFloat(attrVal || (match ? match[1] : ''));
        if (Number.isFinite(targetVal)) {
            if (prefersReducedMotion) {
                $this.html(formatMatchScoreHtml(targetVal.toFixed(1), currentLang, isSparse));
                return;
            }
            $({ countNum: 0 }).animate({ countNum: targetVal }, {
                duration: 800,
                easing: 'swing',
                step: function() {
                    $this.html(formatMatchScoreHtml(this.countNum.toFixed(1), currentLang, isSparse));
                },
                complete: function() {
                    $this.html(formatMatchScoreHtml(targetVal.toFixed(1), currentLang, isSparse));
                }
            });
        }
    });

    function checkSpotlightTruncation() {
        const $desc = $('#spotlight-desc-text');
        const $btn = $('#btn-toggle-spotlight-desc');
        if ($desc.length === 0) return;

        let el = $desc[0];
        if ($desc.hasClass('expanded')) return;

        if (el.scrollHeight > el.clientHeight + 4) {
            $btn.css('display', 'inline-flex');
        } else {
            $btn.hide();
        }
    }

    checkSpotlightTruncation();
    $(window).on('load resize', checkSpotlightTruncation);
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(checkSpotlightTruncation);
    }

    let descExpandTimer = null;
    $('#btn-toggle-spotlight-desc').on('click', function() {
        const $desc = $('#spotlight-desc-text');
        const $btn = $(this);

        $desc.toggleClass('expanded');
        const isExpanded = $desc.hasClass('expanded');
        $btn.attr('aria-expanded', String(isExpanded));

        clearTimeout(descExpandTimer);
        if (isExpanded && !isReducedMotionPreferred()) {
            $desc.removeClass('is-expanding');
            void $desc[0].offsetWidth;
            $desc.addClass('is-expanding');
            descExpandTimer = setTimeout(() => {
                $desc.removeClass('is-expanding');
            }, 260);
        } else {
            $desc.removeClass('is-expanding');
        }

        let readMoreText = (i18nDict[currentLang] && i18nDict[currentLang]['read-more']) ? i18nDict[currentLang]['read-more'] : 'Baca selengkapnya';
        let showLessText = (i18nDict[currentLang] && i18nDict[currentLang]['show-less']) ? i18nDict[currentLang]['show-less'] : 'Sembunyikan';

        if (isExpanded) {
            $btn.html(`<span data-i18n="show-less">${showLessText}</span> <i class="fas fa-chevron-up btn-read-more-icon" aria-hidden="true"></i>`);
        } else {
            $btn.html(`<span data-i18n="read-more">${readMoreText}</span> <i class="fas fa-chevron-down btn-read-more-icon" aria-hidden="true"></i>`);
        }
    });
});
