/**
 * LevelFind — PC Game Recommendation System JS Application Code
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

function setLang(lang, animate = false, isInitialLoad = false) {
    const safeLang = normalizeLang(lang);
    currentLang = safeLang;
    safeStorageSet('lf-lang', safeLang);
    document.documentElement.setAttribute('lang', safeLang);

    const $langBtn = $('#lang-btn');
    const $langLabel = $('#lang-label');

    if (animate) {
        $langBtn.addClass('rotating');
        $langLabel.addClass('flip');
        setTimeout(() => {
            $langLabel.text(safeLang.toUpperCase());
            $langLabel.removeClass('flip');
            $langBtn.removeClass('rotating');
        }, 200);
    } else {
        $langLabel.text(safeLang.toUpperCase());
    }

    const $i18nElements = $('[data-i18n]');
    const $placeholders = $('[data-i18n-placeholder]');
    const $xaiCards = $('.rec-card');

    if (animate) {
        $i18nElements.addClass('i18n-transition i18n-fade-out');
        $placeholders.addClass('placeholder-transition placeholder-fade');
        $xaiCards.find('.xai-text').addClass('i18n-transition i18n-fade-out');

        setTimeout(() => {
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

// MATCH THRESHOLDS & HELPER
const MATCH_THRESHOLDS = { HIGH: 80, MEDIUM: 60 };

function getMatchTier(simPct) {
    let score = parseFloat(simPct) || 0;
    if (score >= MATCH_THRESHOLDS.HIGH) {
        return { tier: 'high', color: 'var(--gold-bright)', badgeClass: 'badge-match-high' };
    } else if (score >= MATCH_THRESHOLDS.MEDIUM) {
        return { tier: 'med', color: 'var(--gold)', badgeClass: 'badge-match-med' };
    } else {
        return { tier: 'low', color: 'var(--text-3)', badgeClass: 'badge-match-low' };
    }
}

// BILINGUAL DICTIONARY
const i18nDict = {
    id: {
        "hero-title": "Temukan game dengan<br>mekanik &amp; narasi <em>serupa</em>",
        "hero-sub": "Mesin pencocokan berbasis TF-IDF &amp; Cosine Similarity dari metadata 26.000+ katalog Steam.",
        "search-placeholder": "Contoh: Elden Ring, Palworld...",
        "mini-search-placeholder": "Cari game...",
        "search-btn": "Temukan",
        "history-label": "Terakhir Dicari:",
        "suggestion-title": "Coba salah satu game populer berikut:",
        "stat-games": "Game",
        "stat-algo": "Algoritma",
        "stat-sim": "Similarity",
        "analysis-result": "Hasil Analisis",
        "main-game": "Main Game",
        "game-profile": "Profil & Karakteristik Game",
        "profile-sub": "Sistem mempelajari dan mencocokkan game ini dengan game lain berdasarkan informasi berikut:",
        "synopsis-label": "Sinopsis / Deskripsi Game",
        "fallback_desc": "Informasi detail untuk game ini belum tersedia di sistem kami.",
        "synopsis-fallback": "Sinopsis lengkap untuk game ini belum tersedia di sistem kami. Game ini dikategorikan berdasarkan fitur &amp; genre:",
        "desc-fallback": "Informasi detail untuk game ini belum tersedia di sistem kami.",
        "categories-label": "Kategori & Fitur (Tags & Genres)",
        "open-steam": "Buka di Steam",
        "similar-rec": "Rekomendasi Serupa",
        "share-btn": "Share",
        "genre-all": "Semua Genre",
        "price-all": "Semua Harga",
        "price-free": "Gratis (Free to Play)",
        "price-under10": "Di bawah $10",
        "price-under30": "Di bawah $30",
        "price-above30": "Di atas $30",
        "sort-match": "Highest Match",
        "sort-rating": "Best Rating",
        "sort-price": "Lowest Price",
        "no-search-title": "Belum ada pencarian",
        "no-search-sub": "Ketik nama game favoritmu di atas untuk menghitung kecocokan mekanik, tag, dan sinopsis dari katalog Steam.",
        "not-found-title": "Game Tidak Ditemukan",
        "not-found-sub": "Coba periksa kembali ejaan Anda atau masukkan judul game populer lain.",
        "rank-1": "Game Referensi Anda",
        "read-more": "Baca selengkapnya",
        "show-less": "Sembunyikan",
        "indexed": "Indexed",
        "detail-btn": "Lihat Detail &#8594;",
        "loading-text": "Mencari game yang cocok...",
        "modal-title": "Cara Kerja Sistem LevelFind",
        "modal-intro": "Sistem ini merekomendasikan game berdasarkan kemiripan konten melalui 3 langkah sederhana:",
        "modal-step1": "<strong>Pembersihan Data:</strong> Sistem merapikan teks deskripsi, tag, dan genre game agar mudah dibaca oleh mesin.",
        "modal-step2": "<strong>Pemberian Nilai Kata:</strong> Sistem mencari kata kunci unik dari sebuah game yang paling membedakannya dari game lain.",
        "modal-step3": "<strong>Pencocokan Kemiripan:</strong> Sistem menghitung seberapa mirip kata kunci game target dengan ribuan game lain di sistem kami untuk menemukan kecocokan terbaik.",
        "modal-note": "*Persentase Kecocokan menunjukkan seberapa identik elemen cerita, mekanik, dan atmosfer game dibandingkan dengan judul pencarian Anda.",
        "rating-na": "<i class=\"fas fa-minus-circle\" style=\"color: var(--text-3);\"></i> N/A (Belum ada ulasan yang cukup)",
        "xai-title": "Penjelasan Rekomendasi (XAI)",
        "xai_title": "Penjelasan Rekomendasi (XAI)",
        "gmodal-features": "Kategori & Fitur Irisan:",
        "modal-desc-fallback": "Informasi detail untuk game ini belum tersedia di sistem kami.",
        "load-more-btn": "Tampilkan Lebih Banyak",
        "similarity_label": "Tingkat Kemiripan",
        "similarity_level": "Tingkat Kemiripan",
        "top_contrib_title": "Kecocokan Utama",
        "other_shared_title": "Kesamaan Lainnya",
        "calc_method_title": "Sistem Cerdas",
        "calc_method_desc": "TF-IDF + Cosine Similarity",
        "view_xai_btn": "Lihat Penjelasan XAI",
        "tight_cluster_badge": "Skor Serupa",
        "synopsis-lang-notice-text": "Sinopsis ini ditampilkan dalam Bahasa Inggris karena developer game belum menyediakan terjemahan resmi Bahasa Indonesia di Steam.",
        "similarity-tooltip": "Skor ini dihitung menggunakan Cosine Similarity dari fitur game (genre, tag, deskripsi). Semakin tinggi persentasenya, semakin mirip dengan game referensimu.",
        "no-other-matches": "Tidak ada kecocokan tambahan",
        "gmodal-copy-btn": "Salin Link Game",
        "copied-text": "Tersalin!",
        "autocorrect-notice": "Hasil untuk '{actual}' (dikoreksi dari '{query}')",
        "error-not-found": "Game '{game_name}' tidak ditemukan dalam sistem kami.",
        "empty-filter-msg": "Tidak ada game rekomendasi yang cocok dengan kombinasi filter ini.",
        "modal-close-label": "Tutup",
        "hero-showcase-badge": "Katalog Pilihan Steam",
        "hero-showcase-hint": "Klik kartu untuk analisis rekomendasi instan",
        "footer-text": "LevelFind &copy; 2026 &mdash; Sistem Rekomendasi Game PC"
    },
    en: {
        "hero-title": "Discover games with<br>similar mechanics &amp; <em>lore</em>",
        "hero-sub": "Matching engine powered by TF-IDF &amp; Cosine Similarity across 26,000+ Steam catalog titles.",
        "hero-showcase-badge": "Live Catalog Spotlight",
        "hero-showcase-hint": "Click card to explore instant recommendations",
        "search-placeholder": "e.g., Elden Ring, Palworld...",
        "mini-search-placeholder": "Search game...",
        "search-btn": "Discover",
        "history-label": "Recently Searched:",
        "suggestion-title": "Try one of these popular games instead:",
        "stat-games": "Games",
        "stat-algo": "Algorithm",
        "stat-sim": "Similarity",
        "analysis-result": "Analysis Results",
        "main-game": "Main Game",
        "game-profile": "Game Profile & Characteristics",
        "profile-sub": "The system analyzes and matches this game with others based on the following information:",
        "synopsis-label": "Synopsis / Game Description",
        "fallback_desc": "Detailed information for this game is not yet available in our system.",
        "synopsis-fallback": "A detailed synopsis for this game is not yet available in our system. The game is categorized by its features &amp; genres:",
        "desc-fallback": "Detailed information for this game is not yet available in our system.",
        "categories-label": "Category & Features (Tags & Genres)",
        "open-steam": "Open on Steam",
        "similar-rec": "Similar Recommendations",
        "share-btn": "Share",
        "genre-all": "All Genres",
        "price-all": "All Prices",
        "price-free": "Free to Play",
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
        "detail-btn": "View Details &#8594;",
        "loading-text": "Finding matches...",
        "modal-title": "How LevelFind Works",
        "modal-intro": "This system recommends games based on content similarity through 3 simple steps:",
        "modal-step1": "<strong>Data Cleaning:</strong> Cleans and organizes game descriptions, tags, and genres to make them machine-readable.",
        "modal-step2": "<strong>Keyword Weighting:</strong> Identifies unique keywords of a game that distinguish it most from other games.",
        "modal-step3": "<strong>Similarity Matching:</strong> Calculates how similar the target game keywords are to thousands of other games in our system to find the best match.",
        "modal-note": "*Match Percentage reflects how identical the story elements, mechanics, and atmosphere are compared to your search title.",
        "rating-na": "<i class=\"fas fa-minus-circle\" style=\"color: var(--text-3);\"></i> N/A (Not enough reviews yet)",
        "xai-title": "Recommendation Explanation (XAI)",
        "xai_title": "Recommendation Explanation (XAI)",
        "gmodal-features": "Matching Categories & Features:",
        "modal-desc-fallback": "Detailed information for this game is not yet available in our system.",
        "load-more-btn": "Load More",
        "similarity_label": "Similarity Level",
        "similarity_level": "Similarity Level",
        "top_contrib_title": "Top Matches",
        "other_shared_title": "Other Similarities",
        "calc_method_title": "Smart System",
        "calc_method_desc": "TF-IDF + Cosine Similarity",
        "view_xai_btn": "View XAI Explanation",
        "tight_cluster_badge": "Similar Scores",
        "synopsis-lang-notice-text": "This synopsis is displayed in English because the game developer has not provided an official Indonesian translation on Steam.",
        "similarity-tooltip": "This score is calculated using Cosine Similarity across game features (genre, tags, description). Higher percentage means more similar to your reference game.",
        "no-other-matches": "No additional matches found",
        "gmodal-copy-btn": "Copy Game Link",
        "copied-text": "Copied!",
        "autocorrect-notice": "Showing results for '{actual}' (corrected from '{query}')",
        "error-not-found": "Game '{game_name}' was not found in our system.",
        "empty-filter-msg": "No recommended games match this filter combination.",
        "modal-close-label": "Close",
        "footer-text": "LevelFind &copy; 2026 &mdash; PC Game Recommendation System"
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

function updateDOMText(lang, isInitialLoad = false) {
    const safeLang = normalizeLang(lang);

    $('[data-num]').each(function() {
        let rawNum = $(this).attr('data-num');
        if (rawNum) {
            let formatted = formatNumber(rawNum, safeLang);
            if ($(this).hasClass('review-count-span')) {
                $(this).text(`(${formatted} reviews)`);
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

    // Update history clear button text if exists
    let clearText = safeLang === 'en' ? 'Clear' : 'Hapus';
    $('.hist-clear-text').text(clearText);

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
    if ($errorMsg.length > 0 && $errorMsg.attr('data-error-type') !== 'model_unavailable') {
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
        let card = $(this);
        let parsedFeatures = null;
        try {
            parsedFeatures = JSON.parse(card.attr('data-top-features') || '{}');
        } catch(err) {
            parsedFeatures = null;
        }

        let normalizedFeatures = normalizeTopFeaturesList(parsedFeatures);
        if (normalizedFeatures.length > 0) {
            let xaiText = generateXaiText(normalizedFeatures, safeLang);
            card.find('.xai-text').text(xaiText);
            card.attr('data-dynamic-text', xaiText);
        } else {
            let expId = card.attr('data-exp-id');
            let expEn = card.attr('data-exp-en');
            if (safeLang === 'en' && expEn) {
                card.find('.xai-text').text(expEn);
            } else if (safeLang === 'id' && expId) {
                card.find('.xai-text').text(expId);
            }
        }
    });

    let remainingCards = $('.extra-card:hidden').length;
    if (remainingCards > 0) {
        let btnText = (safeLang === 'en') ? `Load More (${remainingCards} Games)` : `Tampilkan Lebih Banyak (${remainingCards} Game)`;
        $('[data-i18n="load-more-btn"]').text(btnText);
    }

    $('.badge-tight-cluster').each(function() {
        let titleText = (safeLang === 'en') ? $(this).data('title-en') : $(this).data('title-id');
        $(this).attr('title', titleText);
    });

    if (safeLang === 'id') {
        $('.spotlight-synopsis-notice, .spotlight-main-synopsis-notice').show();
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

    function positionMenu() {
        const rect = wrapEl.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
            hideMenu();
            return;
        }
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
        if (typeof window.saveSearchHistory === "function") {
            window.saveSearchHistory(selectedTitle);
        }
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
        fetch(`/api/search-suggestions?term=${encodeURIComponent(term)}`)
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

// MAIN DOM READY INITIALIZATION
$(document).ready(function() {
    const html = document.documentElement;

    // Set initial language from central state (skip hero innerHTML rewrite when default 'id')
    setLang(currentLang, false, true);

    // Inisialisasi Native Autocomplete Vanilla JS
    initNativeAutocomplete();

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
    function triggerStaggeredFadeIn() {
        const $cards = $(".rec-grid .rec-card:visible");
        $cards.addClass("is-visible").removeClass("show").addClass("stagger-anim");
        $cards.each(function(index) {
            const $card = $(this);
            setTimeout(function() {
                $card.addClass("show");
            }, index * 75);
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
            delBtn.title = 'Hapus dari riwayat';
            delBtn.setAttribute('aria-label', `Hapus ${item}`);
            delBtn.textContent = '\u00d7';

            group.appendChild(link);
            group.appendChild(delBtn);
            containerEl.appendChild(group);
        });

        // Tombol bersihkan semua riwayat
        const activeLang = normalizeLang(safeStorageGet('lf-lang') || currentLang);
        const clearText = activeLang === 'en' ? 'Clear' : 'Hapus';

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'hist-clear-all';
        clearBtn.title = 'Bersihkan semua riwayat pencarian';
        clearBtn.setAttribute('aria-label', 'Bersihkan semua riwayat');

        const trashIcon = document.createElement('i');
        trashIcon.className = 'fas fa-trash-alt';
        trashIcon.style.fontSize = '0.65rem';
        trashIcon.setAttribute('aria-hidden', 'true');

        const clearSpan = document.createElement('span');
        clearSpan.className = 'hist-clear-text';
        clearSpan.textContent = clearText;

        clearBtn.appendChild(trashIcon);
        clearBtn.appendChild(clearSpan);
        containerEl.appendChild(clearBtn);
    }
    renderHistory();

    // Hapus single history item
    $(document).on('click', '.hist-chip-del', function(e) {
        e.preventDefault();
        e.stopPropagation();
        const targetQuery = $(this).attr('data-query') || '';
        const history = readSearchHistory().filter(item => item.toLowerCase() !== targetQuery.toLowerCase());
        safeStorageSet('lf-history', JSON.stringify(history));
        renderHistory();
    });

    // Hapus seluruh history
    $(document).on('click', '.hist-clear-all', function(e) {
        e.preventDefault();
        e.stopPropagation();
        safeStorageRemove('lf-history');
        renderHistory();
    });

    // =========================================================================
    // 3.5 DYNAMIC HERO SPOTLIGHT ROTATION (REFRESH & SHUFFLE)
    // =========================================================================
    const SPOTLIGHT_POOL = [
        {
            appid: 1245620,
            title: "Elden Ring",
            tag: "Action RPG",
            score: "92%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/1245620/capsule_231x87.jpg"
        },
        {
            appid: 1091500,
            title: "Cyberpunk 2077",
            tag: "Cyberpunk Open World",
            score: "85%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/1091500/capsule_231x87.jpg"
        },
        {
            appid: 1145360,
            title: "Hades",
            tag: "Roguelike Action",
            score: "98%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/1145360/capsule_231x87.jpg"
        },
        {
            appid: 292030,
            title: "The Witcher 3: Wild Hunt",
            tag: "Story-Rich RPG",
            score: "97%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/292030/capsule_231x87.jpg"
        },
        {
            appid: 1086940,
            title: "Baldur's Gate 3",
            tag: "Party-Based RPG",
            score: "96%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/1086940/capsule_231x87.jpg"
        },
        {
            appid: 1172470,
            title: "Apex Legends",
            tag: "Hero Shooter",
            score: "80%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/1172470/capsule_231x87.jpg"
        },
        {
            appid: 367520,
            title: "Hollow Knight",
            tag: "Metroidvania",
            score: "97%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/367520/capsule_231x87.jpg"
        },
        {
            appid: 413150,
            title: "Stardew Valley",
            tag: "Farming Simulation",
            score: "98%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/413150/capsule_231x87.jpg"
        },
        {
            appid: 105600,
            title: "Terraria",
            tag: "2D Sandbox Survival",
            score: "97%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/105600/capsule_231x87.jpg"
        },
        {
            appid: 1623730,
            title: "Palworld",
            tag: "Creature Collector",
            score: "93%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/1623730/capsule_231x87.jpg"
        },
        {
            appid: 582010,
            title: "Monster Hunter: World",
            tag: "Co-Op Action RPG",
            score: "88%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/582010/capsule_231x87.jpg"
        },
        {
            appid: 1174180,
            title: "Red Dead Redemption 2",
            tag: "Cinematic Open World",
            score: "91%",
            img: "https://cdn.akamai.steamstatic.com/steam/apps/1174180/capsule_231x87.jpg"
        }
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

    function renderSpotlightCards(animate = false) {
        const $stack = $("#hero-preview-stack");
        if ($stack.length === 0) return;

        const selectedGames = getRandomSpotlightGames(3);
        const cardHtmls = selectedGames.map((g, idx) => {
            let safeTitle = escapeHtml(g.title);
            let safeTag = escapeHtml(g.tag);
            let queryParam = encodeURIComponent(g.title);
            return `
                <a href="/?q=${queryParam}" class="preview-mini-card p-card-${idx + 1}" title="Cari rekomendasi ${safeTitle}">
                    <div class="p-card-thumb">
                        <img src="${g.img}" alt="${safeTitle}" loading="lazy" width="90" height="34" data-fallback-class="img-error">
                    </div>
                    <div class="p-card-details">
                        <span class="p-card-title">${safeTitle}</span>
                        <div class="p-card-meta">
                            <span class="p-card-tag">${safeTag}</span>
                            <span class="p-card-arrow"><i class="fas fa-arrow-right"></i></span>
                        </div>
                    </div>
                </a>
            `;
        }).join('');

        if (animate) {
            $stack.addClass('is-shuffling');
            setTimeout(() => {
                $stack.html(cardHtmls);
                $stack.removeClass('is-shuffling');
            }, 180);
        } else {
            $stack.html(cardHtmls);
        }
    }

    // Rotasi otomatis setiap kali halaman di-refresh
    renderSpotlightCards(false);

    // 4. SMOOTH LOADING STATE & SKELETON TRANSITION
    window.addEventListener('pageshow', function(e) {
        const $overlay = $("#loading-overlay");
        if ($overlay.length) {
            $overlay.stop(true, true).hide();
        }
        if (e.persisted && $(".skeleton-card-wrapper").length > 0) {
            window.location.reload();
        }
    });

    $('form').on('submit', function() {
        let $form = $(this);
        let $queryInput = $form.find('input[name="game_title"], input[name="q"]').first();
        let query = ($queryInput.val() || "").trim();
        if (query !== "") {
            saveSearchHistory(query);

            let $topNInput = $form.find('select[name="top_n"], input[name="top_n"]').first();
            let rawTopN = parseInt($topNInput.val(), 10) || parseInt($("#top_n_select").val(), 10) || 12;
            let topNVal = Math.min(Math.max(Number.isFinite(rawTopN) ? rawTopN : 12, 1), 24);

            $(".container").fadeOut(180, function() {
                let skeletonCardHtml = `
                    <div class="skeleton-card-wrapper" style="background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--r-md); overflow: hidden; padding: 0.9rem; display: flex; flex-direction: column; gap: 10px; height: 320px;">
                        <div class="skeleton" style="width: 100%; height: 120px; border-radius: var(--r-sm);"></div>
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <div class="skeleton" style="width: 60%; height: 16px;"></div>
                            <div class="skeleton" style="width: 25%; height: 16px;"></div>
                        </div>
                        <div class="skeleton" style="width: 85%; height: 14px;"></div>
                        <div class="skeleton" style="width: 100%; height: 40px; margin-top: 6px;"></div>
                        <div class="skeleton" style="width: 100%; height: 32px; margin-top: auto; border-radius: var(--r-sm);"></div>
                    </div>
                `;
                let skeletonHtml = `
                    <div class="skeleton skeleton-spotlight" style="height: 200px; margin-bottom: 2rem; border-radius: var(--r-lg);"></div>
                    <div class="section-header" style="margin-bottom: 1.5rem;"><span class="skeleton" style="width: 180px; height: 24px;"></span></div>
                    <div class="rec-grid">
                        ${Array(topNVal).fill(skeletonCardHtml).join('')}
                    </div>
                `;
                $(this).html(skeletonHtml).fadeIn(250);
            });

            $("#loading-overlay").css("display", "flex").hide().fadeIn(250);
        }
    });

    // 5. CLIENT-SIDE SORTING, FILTERING & LOAD MORE SYNCHRONIZATION
    const INITIAL_VISIBLE_LIMIT = 8;
    let isExpandedAll = ($('.rec-grid .extra-card').length === 0);

    function syncCardsVisibility(animate = true) {
        let genreVal = $("#filter-genre").val() ? $("#filter-genre").val().toLowerCase() : "all";
        let priceVal = $("#filter-price").val() || "all";
        let isFilterActive = (genreVal !== "all" || priceVal !== "all");
        let matchedIndex = 0;
        let hiddenExtraCount = 0;

        $(".rec-grid .rec-card").each(function() {
            let $card = $(this);
            let cardGenres = ($card.attr("data-genres") || "").toLowerCase();
            let cardPrice = parseFloat($card.attr("data-price")) || 0;

            let matchGenre = (genreVal === "all") || cardGenres.includes(genreVal);
            let matchPrice = false;

            if (priceVal === "all") {
                matchPrice = true;
            } else if (priceVal === "free") {
                matchPrice = (cardPrice === 0);
            } else if (priceVal === "under10") {
                matchPrice = (cardPrice > 0 && cardPrice <= 10);
            } else if (priceVal === "under30") {
                matchPrice = (cardPrice > 0 && cardPrice <= 30);
            } else if (priceVal === "above30") {
                matchPrice = (cardPrice > 30);
            }

            if (matchGenre && matchPrice) {
                if (isFilterActive || isExpandedAll || matchedIndex < INITIAL_VISIBLE_LIMIT) {
                    $card.removeClass("extra-card").addClass("is-visible").stop(true, true).css("display", "");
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
            const emptyText = (i18nDict[currentLang] && i18nDict[currentLang]['empty-filter-msg'])
                ? i18nDict[currentLang]['empty-filter-msg']
                : 'Tidak ada game rekomendasi yang cocok dengan kombinasi filter ini.';
            if ($("#empty-filter-msg").length === 0) {
                $(".rec-grid").after(
                    `<div id="empty-filter-msg" style="text-align: center; padding: 2rem; color: var(--text-2); background: var(--bg-elevated); border-radius: var(--r-md); border: 1px dashed var(--border-md); margin-top: 1rem;">` +
                    `<i class="fas fa-filter" aria-hidden="true" style="font-size: 2rem; color: var(--text-3); margin-bottom: 0.5rem; display: block;"></i> ` +
                    `<span data-i18n="empty-filter-msg">${escapeHtml(emptyText)}</span>` +
                    `</div>`
                );
            } else {
                $("#empty-filter-msg").find('[data-i18n="empty-filter-msg"]').text(emptyText);
                $("#empty-filter-msg").show();
            }
        } else {
            $("#empty-filter-msg").hide();
        }
    }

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
        $.each(cards, function(index, card) { grid.append(card); });
        syncCardsVisibility(true);
    });

    function applyFilters() {
        syncCardsVisibility(true);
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

    $("#share-btn").on("click", function() {
        let actualTitleAttr = ($(this).attr("data-share-title") || $("#game_input").val() || "").trim();
        let currentUrl = actualTitleAttr
            ? window.location.origin + "/?q=" + encodeURIComponent(actualTitleAttr)
            : window.location.href;
        let btn = $(this);
        let copiedText = (i18nDict[currentLang] && i18nDict[currentLang]['copied-text']) ? i18nDict[currentLang]['copied-text'] : 'Tersalin!';
        let originalHtml = btn.html();

        copyTextToClipboard(currentUrl).then(() => {
            btn.html(`<i class="fas fa-check"></i> <span>${escapeHtml(copiedText)}</span>`);
            btn.css({"background": "var(--gold)", "color": "#000"});
            setTimeout(() => { 
                btn.html(originalHtml); 
                btn.css({"background": "transparent", "color": "var(--gold)"});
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

    function openAiModal() {
        if (!modal) return;
        lockBodyScroll();
        modal.classList.add('show');
        modal.setAttribute('aria-hidden', 'false');
        if (closeBtn) closeBtn.focus({ preventScroll: true });
    }

    function closeAiModal() {
        if (!modal || !modal.classList.contains('show')) return;
        modal.classList.remove('show');
        modal.setAttribute('aria-hidden', 'true');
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
        $panel.stop(true, true).slideToggle(300, function() {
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
        let emptyHtml = `<div style="color: var(--text-3); font-style: italic; font-size: 0.78rem;" data-i18n="${emptyMsgKey}">${emptyMsg}</div>`;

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
                ? ` <span class="badge-pct" style="opacity: 0.9; font-size: 0.85em; font-weight: 600; margin-left: 4px;">· ${Math.round(parsedPct)}%</span>` 
                : '';
            return `<span class="${badgeClass}">${label}${pctText}</span>`;
        }

        if (isTop || items.length <= 4) {
            let html = '<div class="xai-badge-group" style="display: flex; flex-wrap: wrap; gap: 6px;">';
            items.forEach(item => {
                html += buildBadgeHtml(item);
            });
            html += '</div>';
            return html;
        } else {
            let initialItems = items.slice(0, 4);
            let hiddenItems = items.slice(4);
            let hiddenCount = hiddenItems.length;

            let html = '<div class="xai-badge-group" style="display: flex; flex-wrap: wrap; gap: 6px;">';
            initialItems.forEach(item => {
                html += buildBadgeHtml(item);
            });
            html += '</div>';

            html += `<div class="xai-badge-group-extra" style="display: none; margin-top: 6px;" data-hidden-count="${hiddenCount}">`;
            html += '<div class="xai-badge-group" style="display: flex; flex-wrap: wrap; gap: 6px;">';
            hiddenItems.forEach(item => {
                html += buildBadgeHtml(item);
            });
            html += '</div>';
            html += '</div>';

            let btnText = (currentLang === 'en') ? `Show All (${hiddenCount} more)` : `Tampilkan Semua (${hiddenCount} lainnya)`;
            html += `<button type="button" class="btn-toggle-other-features" style="background: none; border: none; color: var(--gold); font-size: 0.75rem; padding: 4px 0 0 0; margin-top: 4px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; font-weight: 500; transition: color 0.2s ease;">
                <span class="toggle-text">${btnText}</span>
                <i class="fas fa-chevron-down" style="font-size: 0.65rem; transition: transform 0.25s ease-out;"></i>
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

        if (extraContainer.is(':visible')) {
            extraContainer.slideUp(220);
            chevron.css('transform', 'rotate(0deg)');
            let showText = (currentLang === 'en') ? `Show All (${hiddenCount} more)` : `Tampilkan Semua (${hiddenCount} lainnya)`;
            textSpan.text(showText);
        } else {
            extraContainer.slideDown(220);
            chevron.css('transform', 'rotate(180deg)');
            let hideText = (currentLang === 'en') ? `Show Less` : `Sembunyikan`;
            textSpan.text(hideText);
        }
    });

    $(document).on('click', '.btn-open-game-modal', function(e) {
        e.preventDefault();
        $('.rec-card').removeClass('active-modal-card');
        let card = $(this).closest('.rec-card');
        card.addClass('active-modal-card');

        let name = card.attr('data-name');
        let appid = card.attr('data-appid');
        let image = card.attr('data-image');
        let simPct = card.attr('data-similarity-pct') || card.attr('data-match-val') || '90';
        let cosineScore = card.attr('data-cosine-score') || card.attr('data-score') || '0.90';

        let xaiId = card.attr('data-xai-id') || card.attr('data-exp-id') || '';
        let xaiEn = card.attr('data-xai-en') || card.attr('data-exp-en') || '';

        let topFeatures = {};
        let otherFeatures = {};
        try {
            topFeatures = JSON.parse(card.attr('data-top-features') || '{}');
        } catch(err) { topFeatures = {}; }
        try {
            otherFeatures = JSON.parse(card.attr('data-other-features') || '{}');
        } catch(err) { otherFeatures = {}; }

        let desc = card.attr('data-desc') || '';

        updateDOMText(currentLang);

        let matchInfo = getMatchTier(simPct);

        const gmodalImg = document.getElementById('gmodal-img');
        const safeAppId = isPositiveIntId(appid) ? appid.trim() : '';
        const safeFallbackUrl = safeAppId
            ? `https://cdn.akamai.steamstatic.com/steam/apps/${safeAppId}/capsule_616x353.jpg`
            : '';
        const safePrimaryUrl = isSafeSteamImageUrl(image)
            ? image.trim()
            : (safeAppId ? `https://cdn.akamai.steamstatic.com/steam/apps/${safeAppId}/header.jpg` : '');

        if (gmodalImg) {
            delete gmodalImg.dataset.fallbackApplied;
            if (safeFallbackUrl) {
                gmodalImg.setAttribute('data-fallback-src', safeFallbackUrl);
            } else {
                gmodalImg.removeAttribute('data-fallback-src');
            }
            if (safePrimaryUrl) {
                gmodalImg.setAttribute('src', safePrimaryUrl);
            } else {
                gmodalImg.removeAttribute('src');
            }
        }
        $('#gmodal-title').text(name);
        $('#gmodal-match').text(simPct + '%').attr('class', 'match-badge ' + matchInfo.badgeClass);

        $('#gmodal-match-pct').text(simPct + '%');
        $('#gmodal-cosine-score').text(`(Cosine: ${cosineScore})`);

        let activeXaiText = (currentLang === 'en') ? (xaiEn || xaiId) : (xaiId || xaiEn);
        $('#gmodal-xai').text(activeXaiText);

        let isSparse = card.attr('data-is-sparse') === 'true';
        if (isSparse) {
            let sparseMsg = (currentLang === 'en')
                ? 'This similarity score is based only on genre & tag data, as a full description for this game is not yet available in our database, so accuracy may be more limited compared to games with full descriptions.'
                : 'Skor kemiripan ini dihitung hanya dari genre & tag karena deskripsi lengkap game ini belum tersedia di database kami, sehingga tingkat akurasinya mungkin lebih terbatas dibanding game dengan deskripsi lengkap.';
            $('#gmodal-sparse-notice-text').text(sparseMsg);
            $('#gmodal-sparse-notice').show();
        } else {
            $('#gmodal-sparse-notice').hide();
        }

        $('#gmodal-top-features').html(renderFeatureList(topFeatures, true));
        $('#gmodal-other-features').html(renderFeatureList(otherFeatures, false));

        let fallbackText = (i18nDict[currentLang] && i18nDict[currentLang]['fallback_desc']) ? i18nDict[currentLang]['fallback_desc'] : 'Informasi detail untuk game ini belum tersedia di sistem kami.';
        if (!desc || desc.trim() === '' || desc === 'nan') {
            $('#gmodal-desc').html(`<span data-i18n="fallback_desc">${escapeHtml(fallbackText)}</span>`);
            $('.gmodal-synopsis-notice').hide();
        } else {
            let highlightedDesc = escapeHtml(desc);
            if (topFeatures && (Array.isArray(topFeatures.genres) || Array.isArray(topFeatures.tags))) {
                let keywords = [];
                if (Array.isArray(topFeatures.genres)) {
                    topFeatures.genres.forEach(g => {
                        let rawName = (typeof g === 'object' && g !== null) ? (g.name || '') : String(g || '');
                        if (rawName.trim()) {
                            keywords.push(escapeHtml(rawName.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                        }
                    });
                }
                if (Array.isArray(topFeatures.tags)) {
                    topFeatures.tags.forEach(t => {
                        let rawName = (typeof t === 'object' && t !== null) ? (t.name || '') : String(t || '');
                        if (rawName.trim()) {
                            keywords.push(escapeHtml(rawName.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                        }
                    });
                }
                if (keywords.length > 0) {
                    let regex = new RegExp(`\\b(${keywords.join('|')})\\b`, 'gi');
                    highlightedDesc = highlightedDesc.replace(regex, function(match, p1, offset, fullStr) {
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
            }
            $('#gmodal-desc').html(highlightedDesc);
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

        $('#gmodal-copy-link').attr('data-game-title', name);

        function openGameModal(targetSimPct, triggerEl) {
            if (!gmodal) return;
            lastGameModalTrigger = triggerEl || document.activeElement;
            lockBodyScroll();
            gmodal.classList.add('show');
            gmodal.setAttribute('aria-hidden', 'false');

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

        openGameModal(simPct, this);
    });

    function animateSimilarityScore(targetPctStr) {
        let targetVal = parseFloat(targetPctStr) || 0;
        let isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let $pctEl = $('#gmodal-match-pct');
        let $barEl = $('#gmodal-progress-bar');

        if (isReducedMotion) {
            $pctEl.text(targetVal.toFixed(1) + '%');
            $barEl.css('width', Math.min(targetVal, 100) + '%');
            return;
        }

        let startVal = 0;
        let duration = 600;
        let startTime = null;

        $pctEl.text('0.0%');
        $barEl.css('width', '0%');

        function step(timestamp) {
            if (!startTime) startTime = timestamp;
            let progress = Math.min((timestamp - startTime) / duration, 1);
            let currentVal = startVal + progress * (targetVal - startVal);

            $pctEl.text(currentVal.toFixed(1) + '%');
            $barEl.css('width', Math.min(currentVal, 100) + '%');

            if (progress < 1) {
                requestAnimationFrame(step);
            } else {
                $pctEl.text(targetVal.toFixed(1) + '%');
                $barEl.css('width', Math.min(targetVal, 100) + '%');
            }
        }

        requestAnimationFrame(step);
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

    $(document).on('click', '#gmodal-copy-link', function(e) {
        e.preventDefault();
        let gameTitle = $(this).attr('data-game-title') || $('#gmodal-title').text().trim();
        let currentUrl = window.location.origin + "/?q=" + encodeURIComponent(gameTitle);

        let btn = $(this);
        let copiedText = (i18nDict[currentLang] && i18nDict[currentLang]['copied-text']) ? i18nDict[currentLang]['copied-text'] : 'Tersalin!';
        let originalBtnText = (i18nDict[currentLang] && i18nDict[currentLang]['gmodal-copy-btn']) ? i18nDict[currentLang]['gmodal-copy-btn'] : 'Salin Link Game';

        copyTextToClipboard(currentUrl).then(() => {
            btn.html(`<i class="fas fa-check" style="transform: scale(1.1); transition: transform 0.2s ease;"></i> <span>${escapeHtml(copiedText)}</span>`);
            btn.css({"background": "var(--gold)", "color": "#000", "border-color": "var(--gold)"});
            setTimeout(() => { 
                btn.html(`<i class="fas fa-link"></i> <span data-i18n="gmodal-copy-btn">${escapeHtml(originalBtnText)}</span>`); 
                btn.css({"background": "transparent", "color": "var(--gold)", "border-color": "var(--gold)"});
            }, 1500);
        }).catch(() => {
            let promptMsg = (currentLang === 'en') ? 'Copy this game link:' : 'Salin link game berikut:';
            window.prompt(promptMsg, currentUrl);
        });
    });

    function initScrollReveal() {
        const elements = document.querySelectorAll('.spotlight, .rec-card, .section-header, .hero-deco');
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

    $(document).on('click', '.custom-tooltip-wrapper', function(e) {
        e.stopPropagation();
        $('.custom-tooltip-wrapper').not(this).removeClass('tooltip-active');
        $(this).toggleClass('tooltip-active');
    });

    $(document).on('click', function() {
        $('.custom-tooltip-wrapper').removeClass('tooltip-active');
    });

    function closeGameModal() {
        if (gmodal && gmodal.classList.contains('show')) {
            gmodal.classList.remove('show');
            gmodal.setAttribute('aria-hidden', 'true');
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
            if (gmodal && gmodal.classList.contains('show')) {
                closeGameModal();
            } else if (modal && modal.classList.contains('show')) {
                closeAiModal();
            }
        }
    });

    $(document).on('click', '#load-more-btn', function() {
        isExpandedAll = true;
        const $newlyRevealed = $('.rec-grid .extra-card');
        $newlyRevealed
            .removeClass('extra-card show')
            .addClass('is-visible stagger-anim')
            .stop(true, true)
            .css('display', '');
        $newlyRevealed.each(function(index) {
            const $card = $(this);
            setTimeout(function() {
                $card.addClass('show');
            }, 20 + index * 60);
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
        $('html, body').animate({ scrollTop: 0 }, 400);
    });

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('.rec-card .match-badge').each(function() {
        let $this = $(this);
        let text = $this.text().trim();
        let match = text.match(/(\d+(?:\.\d+)?)/);
        if (match) {
            let targetVal = parseFloat(match[1]);
            if (prefersReducedMotion) {
                $this.html(`<span class="match-val">${targetVal.toFixed(1)}</span>%`);
                return;
            }
            $({ countNum: 0 }).animate({ countNum: targetVal }, {
                duration: 800,
                easing: 'swing',
                step: function() {
                    $this.html(`<span class="match-val">${this.countNum.toFixed(1)}</span>%`);
                },
                complete: function() {
                    $this.html(`<span class="match-val">${targetVal.toFixed(1)}</span>%`);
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

    $('#btn-toggle-spotlight-desc').on('click', function() {
        const $desc = $('#spotlight-desc-text');
        const $btn = $(this);

        $desc.toggleClass('expanded');
        const isExpanded = $desc.hasClass('expanded');

        let readMoreText = (i18nDict[currentLang] && i18nDict[currentLang]['read-more']) ? i18nDict[currentLang]['read-more'] : 'Baca selengkapnya';
        let showLessText = (i18nDict[currentLang] && i18nDict[currentLang]['show-less']) ? i18nDict[currentLang]['show-less'] : 'Sembunyikan';

        if (isExpanded) {
            $btn.html(`<span data-i18n="show-less">${showLessText}</span> <i class="fas fa-chevron-up" style="font-size: 0.7em;"></i>`);
        } else {
            $btn.html(`<span data-i18n="read-more">${readMoreText}</span> <i class="fas fa-chevron-down" style="font-size: 0.7em;"></i>`);
        }
    });
});
