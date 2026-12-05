/**
 * LevelFind — Synchronous Theme/Language Bootstrap & Capture-Phase Image Fallback
 * Loaded in <head> to prevent theme FOUC and handle image errors without inline JS.
 */
(function () {
    "use strict";

    var storedTheme = null;
    var storedLang = null;
    try {
        storedTheme = localStorage.getItem("lf-theme");
        storedLang = localStorage.getItem("lf-lang");
    } catch (e) {
        // Ignore storage errors in restricted browser modes
    }

    var prefersLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    if (storedTheme === "light" || (!storedTheme && prefersLight)) {
        document.documentElement.setAttribute("data-theme", "light");
    }

    if (storedLang === "en" || storedLang === "id") {
        document.documentElement.setAttribute("lang", storedLang);
    }

    var TRUSTED_STEAM_IMAGE_HOSTS = {
        "cdn.akamai.steamstatic.com": true,
        "shared.akamai.steamstatic.com": true,
        "shared.cloudflare.steamstatic.com": true,
        "shared.fastly.steamstatic.com": true,
        "avatars.steamstatic.com": true
    };
    var SAFE_IMAGE_URL_RE = /^[A-Za-z0-9._~:/?#[\]@!$&*+,=%-]+$/;
    var SAFE_CLASS_RE = /^[A-Za-z0-9_-]+$/;

    function isSafeSteamImageUrl(rawUrl) {
        if (typeof rawUrl !== "string") return false;
        var trimmed = rawUrl.trim();
        if (!trimmed || !SAFE_IMAGE_URL_RE.test(trimmed)) return false;
        try {
            var parsed = new URL(trimmed);
            return (
                parsed.protocol === "https:" &&
                parsed.port === "" &&
                parsed.username === "" &&
                parsed.password === "" &&
                parsed.pathname.indexOf("/") === 0 &&
                Object.prototype.hasOwnProperty.call(
                    TRUSTED_STEAM_IMAGE_HOSTS,
                    parsed.hostname.toLowerCase()
                )
            );
        } catch (e) {
            return false;
        }
    }

    function markImageBroken(img, fallbackClass, updateBg) {
        if (img.dataset.fallbackTerminated === "true") return;
        img.dataset.fallbackTerminated = "true";

        var errorClass = (fallbackClass && SAFE_CLASS_RE.test(fallbackClass)) ? fallbackClass : "img-error";
        img.classList.add(errorClass);
        if (img.parentElement) {
            img.parentElement.classList.add("has-img-error");
            if (updateBg) {
                img.parentElement.style.removeProperty("--bg-img");
            }
        }
    }

    function applyImageFallback(img) {
        if (!img || img.tagName !== "IMG") return;

        var fallbackSrc = img.getAttribute("data-fallback-src");
        var fallbackClass = img.getAttribute("data-fallback-class");
        var updateBg = img.getAttribute("data-update-bg") === "true";

        if (!fallbackSrc && !fallbackClass) return;

        if (img.dataset.fallbackApplied === "true") {
            markImageBroken(img, fallbackClass, updateBg);
            return;
        }

        img.dataset.fallbackApplied = "true";

        if (fallbackSrc && isSafeSteamImageUrl(fallbackSrc)) {
            var safeUrl = fallbackSrc.trim();
            if (img.getAttribute("src") === safeUrl) {
                markImageBroken(img, fallbackClass, updateBg);
                return;
            }
            img.src = safeUrl;
            if (updateBg && img.parentElement) {
                img.parentElement.style.setProperty("--bg-img", 'url("' + safeUrl + '")');
            }
        } else {
            markImageBroken(img, fallbackClass, updateBg);
        }
    }

    // Global capture-phase listener so broken images are handled before app.js loads
    document.addEventListener(
        "error",
        function (event) {
            var target = event && event.target;
            if (target && target.tagName === "IMG") {
                applyImageFallback(target);
            }
        },
        true
    );

    document.addEventListener("DOMContentLoaded", function () {
        if (storedLang === "en") {
            var miniInput = document.querySelector("#mini-search input");
            if (miniInput) {
                miniInput.placeholder = "Search game...";
                miniInput.setAttribute("placeholder", "Search game...");
            }
            var gameInput = document.getElementById("game_input");
            if (gameInput) {
                gameInput.placeholder = "e.g., Elden Ring, Palworld...";
                gameInput.setAttribute("placeholder", "e.g., Elden Ring, Palworld...");
            }
        }

        // Sweep any images that already finished failing before listener/DOMContentLoaded
        var imgs = document.querySelectorAll("img[data-fallback-src], img[data-fallback-class]");
        for (var i = 0; i < imgs.length; i++) {
            var img = imgs[i];
            if (img.getAttribute("src") && img.complete && img.naturalWidth === 0) {
                applyImageFallback(img);
            }
        }
    });
})();
