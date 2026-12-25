// sidepanel/01-env.js — Environment (prod/fallback/dev URLs), shared helpers, boot screen + host failover.

const PROD_URL = "https://booru-prompt-gallery.vercel.app/extension";
// Secondary host, kept deployed on purpose as a quota failover for Vercel.
const FALLBACK_PROD_URL = "https://booru-prompt-gallery.netlify.app/extension";
const DEV_URL = "http://localhost:3000/extension";

const btnLocal = document.getElementById("btn-local");
const btnProd = document.getElementById("btn-prod");
const appFrame = document.getElementById("app-frame");
const configBar = document.getElementById("config-bar");

const LOCAL_STORAGE_KEY = "booru_sidebar_env";
const HOST_LOCALE_KEY = "booru_sidebar_locale";
const HOST_COPY = {
  en: {
    loading: "Loading Booru Prompt Gallery…",
    switching: "Switching to the backup server…",
    errorTitle: "Couldn't reach Booru Prompt Gallery",
    errorBody: "Check your connection. The app may also be temporarily down.",
    retry: "Retry",
  },
  es: {
    loading: "Cargando Booru Prompt Gallery…",
    switching: "Cambiando al servidor de respaldo…",
    errorTitle: "No se pudo conectar con Booru Prompt Gallery",
    errorBody: "Revisa tu conexión. También puede que la aplicación no esté disponible en este momento.",
    retry: "Reintentar",
  },
  "zh-CN": {
    loading: "正在加载 Booru Prompt Gallery…",
    switching: "正在切换到备用服务器…",
    errorTitle: "无法连接 Booru Prompt Gallery",
    errorBody: "请检查网络连接，应用也可能暂时不可用。",
    retry: "重试",
  },
  ja: {
    loading: "Booru Prompt Galleryを読み込み中…",
    switching: "予備サーバーに切り替え中…",
    errorTitle: "Booru Prompt Galleryに接続できません",
    errorBody: "接続を確認してください。アプリが一時的に停止している可能性もあります。",
    retry: "再試行",
  },
  ru: {
    loading: "Загрузка Booru Prompt Gallery…",
    switching: "Переключение на резервный сервер…",
    errorTitle: "Не удалось подключиться к Booru Prompt Gallery",
    errorBody: "Проверьте подключение. Возможно, приложение временно недоступно.",
    retry: "Повторить",
  },
};
let hostLocale = (() => {
  try {
    const saved = localStorage.getItem(HOST_LOCALE_KEY);
    if (Object.hasOwn(HOST_COPY, saved)) return saved;
  } catch (_) {}
  const language = String(navigator.language || "").toLowerCase().split("-")[0];
  if (language === "zh") return "zh-CN";
  return Object.hasOwn(HOST_COPY, language) ? language : "en";
})();
function hostCopy(key) {
  return (HOST_COPY[hostLocale] || HOST_COPY.en)[key] || HOST_COPY.en[key];
}

/**
 * True when the URL's host equals `host` or is a subdomain of it. A substring
 * test would also match `https://evil.com/?x=example.com` or
 * `https://example.com.evil.com`. Relative/unparseable URLs return false.
 */
function urlHasHost(url, host) {
  try {
    const h = new URL(url, "http://relative.invalid").hostname.toLowerCase();
    const target = host.toLowerCase();
    return h === target || h.endsWith("." + target);
  } catch (_) {
    return false;
  }
}

function urlHasAnyHost(url, hosts) {
  return hosts.some((h) => urlHasHost(url, h));
}

// Apply the last theme the app reported before the iframe loads, so the wrapper
// doesn't flash the OS theme when the user picked another one in the app.
try {
  const savedTheme = localStorage.getItem("booru_sidebar_theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    document.documentElement.setAttribute("data-theme", savedTheme);
  }
} catch (_) {}

// Dev mode is opt-in via this localStorage flag only. `update_url` can't be
// used to detect unpacked installs: no Firefox extension ever has it.
const DEV_MODE = localStorage.getItem("booru_sidebar_devmode") === "1";

// Verbose logging is dev-only; warnings and errors use console directly.
function dlog(...args) {
  if (DEV_MODE) console.log(...args);
}

// The env value can come from localStorage, so anything else falls back to prod.
const KNOWN_ENV_URLS = [PROD_URL, FALLBACK_PROD_URL, DEV_URL];

function setEnvironment(requestedUrl) {
  const url = KNOWN_ENV_URLS.includes(requestedUrl) ? requestedUrl : PROD_URL;
  bootWatch(url);
  appFrame.src = url;
  if (!btnLocal || !btnProd) return;
  if (url === DEV_URL) {
    btnLocal.classList.add("active");
    btnProd.classList.remove("active");
  } else {
    btnProd.classList.add("active");
    btnLocal.classList.remove("active");
  }
}

// ── Boot screen + host failover ──────────────────────────────────────────────
// The iframe's `load` also fires for error pages and the maintenance curtain,
// so readiness is the app's POCKET_READY (older deployments only post
// REQUEST_QUEUE_STATUS). If the primary host doesn't answer in time, switch to
// the fallback host and remember that for a while.
const bootEl = document.getElementById("boot");
const bootLabel = document.getElementById("boot-label");
const bootTitle = document.getElementById("boot-title");
const bootDetail = document.getElementById("boot-detail");
const bootRetry = document.getElementById("boot-retry");
const READY_AFTER_LOAD_MS = 8000;   // hydration budget once the document loaded
const READY_TOTAL_MS = 20000;       // hard ceiling (network never answers)
const FAILOVER_STORAGE_KEY = "booru_sidebar_failover_until";
const FAILOVER_STICKY_MS = 60 * 60 * 1000;
let bootTimer = null;
let bootReady = false;
let bootUrl = null;

function applyHostLocale(locale) {
  if (Object.hasOwn(HOST_COPY, locale)) {
    hostLocale = locale;
    try { localStorage.setItem(HOST_LOCALE_KEY, locale); } catch (_) {}
  }
  document.documentElement.lang = hostLocale;
  if (bootTitle) bootTitle.textContent = hostCopy("errorTitle");
  if (bootDetail) bootDetail.textContent = hostCopy("errorBody");
  if (bootRetry) bootRetry.textContent = hostCopy("retry");
  if (bootLabel && !bootReady) {
    bootLabel.textContent = bootUrl === FALLBACK_PROD_URL ? hostCopy("switching") : hostCopy("loading");
  }
}

function setBootState(state, label) {
  if (!bootEl) return;
  bootEl.dataset.state = state;
  if (label && bootLabel) bootLabel.textContent = label;
}

function bootWatch(url) {
  bootReady = false;
  bootUrl = url;
  setBootState("loading", hostCopy("loading"));
  clearTimeout(bootTimer);
  bootTimer = setTimeout(() => bootTimeout("total"), READY_TOTAL_MS);
}

function bootMarkReady() {
  if (bootReady) return;
  bootReady = true;
  clearTimeout(bootTimer);
  setBootState("hidden");
}

function bootTimeout(reason) {
  if (bootReady) return;
  clearTimeout(bootTimer);
  if (!DEV_MODE && bootUrl === PROD_URL) {
    console.warn(`[Boot] Primary host did not respond (${reason}); failing over.`);
    try { localStorage.setItem(FAILOVER_STORAGE_KEY, String(Date.now() + FAILOVER_STICKY_MS)); } catch (_) {}
    setEnvironment(FALLBACK_PROD_URL);
    setBootState("loading", hostCopy("switching"));
    return;
  }
  if (reason === "after-load") {
    // Something loaded (e.g. a maintenance page) — show it rather than an error.
    setBootState("hidden");
    return;
  }
  setBootState("error");
}

applyHostLocale(hostLocale);

appFrame.addEventListener("load", () => {
  if (bootReady) return;
  clearTimeout(bootTimer);
  bootTimer = setTimeout(() => bootTimeout("after-load"), READY_AFTER_LOAD_MS);
});

bootRetry?.addEventListener("click", () => {
  try { localStorage.removeItem(FAILOVER_STORAGE_KEY); } catch (_) {}
  setEnvironment(DEV_MODE ? (localStorage.getItem(LOCAL_STORAGE_KEY) || DEV_URL) : PROD_URL);
});

function pickProdUrl() {
  try {
    const until = Number(localStorage.getItem(FAILOVER_STORAGE_KEY) || 0);
    if (until > Date.now()) return FALLBACK_PROD_URL;
  } catch (_) {}
  return PROD_URL;
}

/**
 * Whether chrome.scripting can inject into this tab URL. Covers both Chrome's
 * special schemes and Firefox's (`about:`, `view-source:`, `moz-extension://`),
 * so e.g. about:newtab fails fast with "no tab" instead of a permission error.
 * Falsy `url` returns false.
 */
function isInjectableTabUrl(url) {
  if (!url) return false;
  return !(
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("devtools://") ||
    url.startsWith("about:") ||
    url.startsWith("view-source:") ||
    url.startsWith("moz-extension://") ||
    url.startsWith("resource://")
  );
}
