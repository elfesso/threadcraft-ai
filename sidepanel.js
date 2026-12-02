const state = {
  currentTab: "telegram_post",
  extractedArticle: null,
  sessionApiKey: "",
  outputLang: "ru",
  generatedPosts: {
    telegram_post: "",
    whatsapp_post: "",
    x_thread: "",
    threads_post: "",
    linkedin_post: ""
  }
};

const LANG_NAMES = {
  ru: "русском",
  en: "English",
  es: "español",
  pt: "português",
  de: "Deutsch",
  fr: "français",
  it: "italiano",
  tr: "Türkçe",
  pl: "polski",
  uk: "українською",
  ja: "日本語",
  ko: "한국어",
  zh: "中文",
  ar: "العربية",
  hi: "हिन्दी",
  id: "Bahasa Indonesia",
  vi: "Tiếng Việt",
  nl: "Nederlands"
};

const formatNames = {
  telegram_post: "Telegram Дайджест",
  whatsapp_post: "WhatsApp Сообщение",
  x_thread: "𝕏 Тред (Twitter)",
  threads_post: "Threads Ветка",
  linkedin_post: "LinkedIn / FB Пост"
};

document.addEventListener("DOMContentLoaded", async () => {
  await initSettings();
  bindEvents();
  await extractCurrentPage();
});

async function initSettings() {
  const cfg = window.THREADCRAFT_CONFIG || {};
  let stored = {};
  try {
    stored = await chrome.storage.local.get(["geminiApiKey", "rememberApiKey", "outputLang"]);
  } catch (_) {}

  const apiKeyInput = document.getElementById("apiKeyInput");
  const rememberCheckbox = document.getElementById("rememberKeyCheckbox");
  const keyDot = document.getElementById("keyIndicator");
  const langSelect = document.getElementById("outputLangSelect");

  const shouldRemember = stored.rememberApiKey !== false;
  rememberCheckbox.checked = shouldRemember;

  const savedLang = stored.outputLang || cfg.DEFAULT_LANGUAGE || "ru";
  state.outputLang = savedLang;
  if (langSelect) langSelect.value = savedLang;

  let activeKey = "";
  if (shouldRemember && stored.geminiApiKey) {
    activeKey = stored.geminiApiKey;
  } else if (cfg.DEFAULT_GEMINI_API_KEY) {
    activeKey = cfg.DEFAULT_GEMINI_API_KEY;
  }

  if (activeKey) {
    state.sessionApiKey = activeKey;
    apiKeyInput.value = activeKey;
    keyDot.classList.add("active");
  } else {
    keyDot.classList.remove("active");
    document.getElementById("settingsPanel").classList.remove("hidden");
  }
}

function bindEvents() {
  document.getElementById("toggleSettingsBtn").addEventListener("click", () => {
    document.getElementById("settingsPanel").classList.toggle("hidden");
  });

  document.getElementById("toggleKeyVisBtn").addEventListener("click", () => {
    const input = document.getElementById("apiKeyInput");
    input.type = input.type === "password" ? "text" : "password";
  });

  document.getElementById("openAiStudioBtn").addEventListener("click", () => {
    chrome.tabs.create({ url: "https://aistudio.google.com/apikey" });
  });

  document.getElementById("saveKeyBtn").addEventListener("click", async () => {
    const key = document.getElementById("apiKeyInput").value.trim();
    const shouldRemember = document.getElementById("rememberKeyCheckbox").checked;
    const statusTip = document.getElementById("settingsStatus");
    const keyDot = document.getElementById("keyIndicator");

    state.sessionApiKey = key;

    if (shouldRemember) {
      await chrome.storage.local.set({ geminiApiKey: key, rememberApiKey: true });
      statusTip.textContent = key ? "✅ Ключ безопасно сохранен в браузере" : "Ключ очищен";
      statusTip.style.color = "#34d399";
    } else {
      await chrome.storage.local.remove("geminiApiKey");
      await chrome.storage.local.set({ rememberApiKey: false });
      statusTip.textContent = key ? "🔒 Ключ сохранен только на текущую сессию" : "Ключ очищен";
      statusTip.style.color = "#60a5fa";
    }

    if (key) {
      keyDot.classList.add("active");
      setTimeout(() => document.getElementById("settingsPanel").classList.add("hidden"), 1200);
    } else {
      keyDot.classList.remove("active");
    }
  });

  document.getElementById("refreshBtn").addEventListener("click", extractCurrentPage);
  document.getElementById("repurposeBtn").addEventListener("click", handleRepurpose);

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      btn.classList.add("active");
      state.currentTab = btn.dataset.tab;
      document.getElementById("activeFormatLabel").textContent = formatNames[state.currentTab];
      document.getElementById("outputEditor").value = state.generatedPosts[state.currentTab] || "";
    });
  });

  document.getElementById("outputEditor").addEventListener("input", (e) => {
    state.generatedPosts[state.currentTab] = e.target.value;
  });

  document.getElementById("copyBtn").addEventListener("click", async () => {
    const text = document.getElementById("outputEditor").value;
    if (!text) return;
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById("copyBtn");
    btn.textContent = "✅ Скопировано";
    setTimeout(() => (btn.textContent = "📋 Скопировать"), 1500);
  });

  document.querySelectorAll(".share-tag").forEach((btn) => {
    btn.addEventListener("click", () => shareToNetwork(btn.dataset.network));
  });

  const langSelect = document.getElementById("outputLangSelect");
  if (langSelect) {
    langSelect.addEventListener("change", async (e) => {
      state.outputLang = e.target.value;
      await chrome.storage.local.set({ outputLang: state.outputLang });
      const statusTip = document.getElementById("settingsStatus");
      if (statusTip) {
        statusTip.textContent = `🌐 Язык постов: ${LANG_NAMES[state.outputLang] || state.outputLang}`;
        statusTip.style.color = "#34d399";
      }
    });
  }
}

async function extractCurrentPage() {
  const titleEl = document.getElementById("pageTitle");
  titleEl.textContent = "Поиск активной статьи...";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url || tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-extension://") || tab.url.startsWith("edge://")) {
      titleEl.textContent = "Откройте страницу статьи для упаковки";
      return null;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        try {
          const clone = document.body.cloneNode(true);
          const junk = ["script", "style", "noscript", "iframe", "svg", "nav", "footer", "header", "aside", ".ads", ".advertisement", "[role='banner']", "[role='navigation']", ".sidebar", ".comments"];
          junk.forEach((sel) => clone.querySelectorAll(sel).forEach((el) => el.remove()));
          const article = clone.querySelector("article") || clone.querySelector("main") || clone.querySelector("[role='main']") || clone;
          const rawText = (article.innerText || clone.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
          return { title: document.title || "Статья", url: window.location.href, content: rawText.slice(0, 16000) };
        } catch (_) {
          return { title: document.title || "Статья", url: window.location.href, content: document.body.innerText.slice(0, 12000) };
        }
      }
    });

    if (results && results[0] && results[0].result) {
      state.extractedArticle = results[0].result;
      titleEl.textContent = state.extractedArticle.title;
      return state.extractedArticle;
    }
  } catch (err) {
    titleEl.textContent = "Откройте статью в браузере";
  }
  return null;
}

async function handleRepurpose() {
  const statusEl = document.getElementById("statusIndicator");
  const btn = document.getElementById("repurposeBtn");

  const apiKey = (state.sessionApiKey || document.getElementById("apiKeyInput").value || "").trim();
  if (!apiKey) {
    document.getElementById("settingsPanel").classList.remove("hidden");
    statusEl.textContent = "⚠️ Сначала укажите Gemini API ключ";
    statusEl.style.color = "#f59e0b";
    return;
  }

  btn.disabled = true;
  btn.textContent = "⏳ ИИ генерирует посты...";
  statusEl.textContent = "Считывание текста...";
  statusEl.style.color = "var(--muted)";

  try {
    const article = (await extractCurrentPage()) || state.extractedArticle;
    if (!article || !article.content || article.content.length < 30) {
      throw new Error("Не удалось прочитать текст на этой вкладке. Откройте статью.");
    }

    statusEl.textContent = "Генерация через Gemini...";

    const langName = LANG_NAMES[state.outputLang] || state.outputLang;

    const prompt = `You are the best content marketer and social media writer for Telegram, WhatsApp, X (Twitter), Threads and LinkedIn.
Repackage the key insights of the following article into 5 ready-to-publish formats.
Write ALL content in ${langName} language.

TITLE: ${article.title}
URL: ${article.url || ""}
TEXT:
${article.content.slice(0, 14000)}

Return STRICTLY valid JSON (no markdown backticks) with these 5 keys:
{
  "telegram_post": "Digest-style post for Telegram with a bold catchy headline, 3-4 key points, main takeaway and the link at the end.",
  "whatsapp_post": "Message for WhatsApp (*bold headline*, short clear points with emojis, source link).",
  "x_thread": "Viral X/Twitter thread of 5 tweets separated by '\\n\\n---\\n\\n'. First tweet is a strong hook. Number them 1/, 2/...",
  "threads_post": "Conversational living post for Threads in 3 parts separated by '\\n\\n---\\n\\n' that invites comments.",
  "linkedin_post": "Expert structured post for LinkedIn/FB with personal opinion, analysis and a discussion question."
}`;

    const raw = await callGemini(apiKey, prompt);

    let parsed = null;
    try {
      const clean = raw.replace(/^```(json)?/i, "").replace(/```$/i, "").trim();
      parsed = JSON.parse(clean);
    } catch (_) {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
      else throw new Error("Не удалось распарсить ответ нейросети");
    }

    state.generatedPosts = {
      telegram_post: parsed.telegram_post || "",
      whatsapp_post: parsed.whatsapp_post || "",
      x_thread: parsed.x_thread || "",
      threads_post: parsed.threads_post || "",
      linkedin_post: parsed.linkedin_post || ""
    };

    document.getElementById("outputEditor").value = state.generatedPosts[state.currentTab] || "";
    statusEl.textContent = "✅ Все посты готовы!";
    statusEl.style.color = "#34d399";
  } catch (err) {
    statusEl.textContent = "❌ " + err.message;
    statusEl.style.color = "#ef4444";
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ Упаковать статью в посты";
  }
}

async function callGemini(apiKey, promptText) {
  const models = ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-1.5-flash"];
  let lastErr = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.7,
            responseMimeType: "application/json"
          }
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
      const txt = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!txt) throw new Error("Пустой ответ");
      return txt;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Ошибка связи с Gemini API");
}

async function shareToNetwork(net) {
  const text = (document.getElementById("outputEditor").value || "").trim();
  const pageUrl = state.extractedArticle?.url || "";
  const title = state.extractedArticle?.title || "Интересный материал";

  if (!text && !pageUrl) return;

  try {
    await navigator.clipboard.writeText(text);
  } catch (_) {}

  const firstPart = text.split("\n\n---\n\n")[0].slice(0, 480);
  const encText = encodeURIComponent(text);
  const encFirst = encodeURIComponent(firstPart);
  const encUrl = encodeURIComponent(pageUrl);
  const encTitle = encodeURIComponent(title);

  const urls = {
    telegram: `https://t.me/share/url?url=${encUrl}&text=${encText}`,
    whatsapp: `https://api.whatsapp.com/send?text=${encText}`,
    x: `https://twitter.com/intent/tweet?text=${encFirst}`,
    threads: `https://www.threads.net/intent/post?text=${encFirst}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encUrl}`,
    vk: `https://vk.com/share.php?url=${encUrl}&title=${encTitle}&comment=${encFirst}`
  };

  const statusEl = document.getElementById("statusIndicator");
  statusEl.textContent = `📋 Текст скопирован! Открываю ${net.toUpperCase()}...`;
  statusEl.style.color = "#34d399";

  if (urls[net]) {
    chrome.tabs.create({ url: urls[net] });
  }
}
