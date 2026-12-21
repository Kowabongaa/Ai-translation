// Gemini is called by the site's own server function (/api/translate), which
// holds the API key. Nothing secret lives in this file and visitors never
// enter a key.
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

// local: code for Chrome's on-device translator. script: writing system, used to
// tell two languages apart without asking Gemini.
const LANGUAGES = [
  { flag: "🇺🇸", name: "English", code: "en", speech: "en-US", local: "en", script: "latin" },
  { flag: "🇹🇼", name: "中文 (繁體)", code: "zh-TW", speech: "zh-TW", local: "zh-Hant", script: "han" },
  { flag: "🇨🇳", name: "中文 (简体)", code: "zh-CN", speech: "zh-CN", local: "zh", script: "han" },
  { flag: "🇯🇵", name: "日本語", code: "ja", speech: "ja-JP", local: "ja", script: "kana" },
  { flag: "🇰🇷", name: "한국어", code: "ko", speech: "ko-KR", local: "ko", script: "hangul" },
  { flag: "🇮🇩", name: "Bahasa Indonesia", code: "id", speech: "id-ID", local: "id", script: "latin" },
  { flag: "🇲🇾", name: "Bahasa Melayu", code: "ms", speech: "ms-MY", local: "ms", script: "latin" },
  { flag: "🇹🇭", name: "ไทย", code: "th", speech: "th-TH", local: "th", script: "thai" },
  { flag: "🇻🇳", name: "Tiếng Việt", code: "vi", speech: "vi-VN", local: "vi", script: "latin" },
  { flag: "🇵🇭", name: "Filipino", code: "fil", speech: "fil-PH", local: "tl", script: "latin" },
  { flag: "🇮🇳", name: "हिन्दी", code: "hi", speech: "hi-IN", local: "hi", script: "devanagari" },
  { flag: "🇸🇦", name: "العربية", code: "ar", speech: "ar-SA", local: "ar", script: "arabic" },
  { flag: "🇪🇸", name: "Español", code: "es", speech: "es-ES", local: "es", script: "latin" },
  { flag: "🇧🇷", name: "Português", code: "pt", speech: "pt-BR", local: "pt", script: "latin" },
  { flag: "🇫🇷", name: "Français", code: "fr", speech: "fr-FR", local: "fr", script: "latin" },
  { flag: "🇩🇪", name: "Deutsch", code: "de", speech: "de-DE", local: "de", script: "latin" },
  { flag: "🇮🇹", name: "Italiano", code: "it", speech: "it-IT", local: "it", script: "latin" },
  { flag: "🇳🇱", name: "Nederlands", code: "nl", speech: "nl-NL", local: "nl", script: "latin" },
  { flag: "🇷🇺", name: "Русский", code: "ru", speech: "ru-RU", local: "ru", script: "cyrillic" },
  { flag: "🇹🇷", name: "Türkçe", code: "tr", speech: "tr-TR", local: "tr", script: "latin" }
];

// "Detect language": only ever the left-hand (source) choice.
const AUTO = { flag: "🌐", name: "Detect language", code: "auto", speech: "", local: "", script: "", auto: true };
const byCode = (code) => LANGUAGES.find((l) => l.code === code) || null;

const $ = (id) => document.getElementById(id);

// Only used when the site owner has set a passcode on the server.
let passcode = "";
try {
  passcode = localStorage.getItem("tr_code") || "";
} catch {}

async function callTranslateApi(payload, retried) {
  if (geminiUse === "never" && payload.mode !== "hello") {
    // the one door every Gemini request goes through: "Never" means never
    const blocked = new Error("Gemini is switched off (Settings › Gemini use).");
    blocked.blocked = true;
    throw blocked;
  }
  let response;
  try {
    const headers = { "Content-Type": "application/json" };
    if (passcode) headers["x-app-code"] = encodeURIComponent(passcode);
    response = await fetch("/api/translate", {
      method: "POST",
      headers,
      body: JSON.stringify(glossary ? { ...payload, glossary } : payload)
    });
  } catch {
    throw new Error("Could not reach the translation server. Check your connection.");
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 401 && data && data.needCode && !retried) {
    await askPasscode(Boolean(passcode)); // rejects if the user cancels
    return callTranslateApi(payload, true);
  }

  if (!response.ok) {
    const error = new Error((data && data.error) || `Translation server error (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data || {};
}

// App State
let src = JSON.parse(localStorage.getItem("tr_src")) || LANGUAGES[0];
let dst = JSON.parse(localStorage.getItem("tr_dst")) || LANGUAGES[1];
// Saved choices keep only their language code: flags and names always come from the list above.
src = src && src.code === "auto" ? AUTO : byCode(src && src.code) || LANGUAGES[0];
dst = byCode(dst && dst.code) || LANGUAGES[1];
if (src.code === dst.code) dst = LANGUAGES.find((l) => l.code !== src.code);
// The last real source language: what "Detect language" falls back to.
let lastSrc = byCode(localStorage.getItem("tr_last_src")) || (src.auto ? LANGUAGES[0] : src);
let detectedLang = null; // what "Detect language" found in the latest text
// Terms that must always be translated a set way, one per line.
let glossary = (localStorage.getItem("tr_glossary") || "").slice(0, 1500);

function concreteSrc() {
  if (!src.auto) return src;
  if (lastSrc.code !== dst.code) return lastSrc;
  return LANGUAGES.find((l) => l.code !== dst.code);
}
let history = JSON.parse(localStorage.getItem("tr_history")) || [
  { s: "Hello, how are you?", d: "你好，你好嗎？", srcCode: "en", dstCode: "zh-TW", t: "10:20 AM" },
  { s: "Thank you for waiting while I finished my thought.", d: "謝謝你在我說完想法的過程中耐心等候。", srcCode: "en", dstCode: "zh-TW", t: "Yesterday" }
];
let favorites = JSON.parse(localStorage.getItem("tr_favorites")) || [];
let voiceMode = localStorage.getItem("tr_voice_mode") || "live"; // 'live' | 'gemini-audio'
let tone = localStorage.getItem("tr_tone") || "natural";
let autoTranslateVoice = localStorage.getItem("tr_auto_voice") !== "false";
let currentResult = null;
let pickingTarget = "src";
// How much Gemini is used.
//   "needed": translate on the device when it can; Gemini only for what the device cannot do
//   "polish": as above, and Gemini then improves each device translation
//   "never":  nothing is ever sent to Gemini
let geminiUse = localStorage.getItem("tr_gemini");
if (!["polish", "needed", "never"].includes(geminiUse)) geminiUse = "needed";
let forceGemini = false; // set by "Improve with Gemini" for one translation
const deviceTranslators = {};
const deviceMissing = {}; // pair -> when it was last found not ready

// ---- Translation cache: the same sentence is never sent to Gemini twice ----
const CACHE_MAX = 300;
let translationCache = new Map();
try {
  translationCache = new Map(JSON.parse(localStorage.getItem("tr_cache")) || []);
} catch {}
let cacheSaveTimer = null;

function shortHash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return String(h);
}

function cacheKey(kind, from, to, text, extra) {
  return [kind, from, to, tone, glossary ? shortHash(glossary) : "", extra || "", text].join("\u0001");
}

function cacheGet(key) {
  const hit = translationCache.get(key);
  if (hit === undefined) return null;
  translationCache.delete(key); // move to the fresh end
  translationCache.set(key, hit);
  return hit;
}

function cachePut(key, value) {
  if (key.length > 900) return;
  translationCache.delete(key);
  translationCache.set(key, value);
  while (translationCache.size > CACHE_MAX) translationCache.delete(translationCache.keys().next().value);
  clearTimeout(cacheSaveTimer);
  cacheSaveTimer = setTimeout(() => {
    try { localStorage.setItem("tr_cache", JSON.stringify([...translationCache])); } catch {}
  }, 800);
}

// ---- Glossary for on-device translation ----
// The device's translator knows nothing about the glossary, so its terms are
// swapped for codes it leaves alone, and swapped back afterwards.
function glossaryEntries() {
  return glossary
    .split("\n")
    .map((line) => {
      const at = line.indexOf("=");
      const term = (at < 0 ? line : line.slice(0, at)).trim();
      const meaning = at < 0 ? "" : line.slice(at + 1).trim();
      return { term, meaning };
    })
    .filter((entry) => entry.term);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function protectTerms(text) {
  const swaps = [];
  let out = text;
  const hide = (needle, put) => {
    if (!needle) return false;
    const latin = /^[\w\s.'&-]+$/.test(needle);
    const pattern = new RegExp(latin ? `(?<![A-Za-z0-9])${escapeRegExp(needle)}(?![A-Za-z0-9])` : escapeRegExp(needle), "gi");
    if (!pattern.test(out)) return false;
    const code = `GX${swaps.length}J7`;
    out = out.replace(pattern, ` ${code} `);
    swaps.push({ code, put });
    return true;
  };
  glossaryEntries().forEach(({ term, meaning }) => {
    // "term = translation" works in both directions; a bare name stays as it is
    if (!hide(term, meaning || term) && meaning) hide(meaning, term);
  });
  return {
    text: swaps.length ? out.replace(/\s{2,}/g, " ").trim() : text,
    restore(translated) {
      let back = String(translated);
      swaps.forEach(({ code, put }, n) => {
        back = back.replace(new RegExp(`\\s?G\\s?X\\s?${n}\\s?J\\s?7\\s?`, "gi"), (hit, offset, whole) => {
          const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
          const before = whole[offset - 1] || "";
          const after = whole[offset + hit.length] || "";
          const left = /^\s/.test(hit) && before && !cjk.test(before) && !cjk.test(put[0]) ? " " : "";
          const right = /\s$/.test(hit) && after && !cjk.test(after) && !/[.,!?;:，。！？]/.test(after) && !cjk.test(put[put.length - 1]) ? " " : "";
          return left + put + right;
        });
      });
      return back;
    }
  };
}

// Translates with a device translator, keeping the glossary's terms.
async function translateKeepingTerms(translator, text) {
  if (!glossary) return translator.translate(text);
  const guarded = protectTerms(text);
  return guarded.restore(await translator.translate(guarded.text));
}

// ---- Listening on the device (no cloud speech service) ----
// The languages whose speech pack is known to be installed (found out in
// Profile › Offline packs; asking the browser is left to that screen).
let localSpeech = {};
try {
  localSpeech = JSON.parse(localStorage.getItem("tr_speech_local")) || {};
} catch {}

function setLocalSpeech(code, ready) {
  if (ready) localSpeech[code] = "available";
  else delete localSpeech[code];
  try { localStorage.setItem("tr_speech_local", JSON.stringify(localSpeech)); } catch {}
}

// Call on a new recogniser: it listens on the device when that language's pack is installed.
function useLocalSpeech(rec, code) {
  if (localSpeech[code] !== "available" || !("processLocally" in rec)) return;
  rec.processLocally = true;
  rec.addEventListener("error", (e) => {
    if (e.error === "language-not-supported" || e.error === "service-not-allowed") setLocalSpeech(code, false);
  });
}

// Voice Recording State
let isRecording = false;
let isPaused = false;
let timerInterval = null;
let elapsedSeconds = 0;

// Web Speech API (Continuous Live Mic)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let committedTranscript = "";
let liveSessionActive = false;
let liveStartedAt = 0;
let liveQuickEnds = 0;
let finishingVoice = false;
let voiceBaseText = "";             // what was in the box before this recording
// Some browsers know a language under a second code. Tried when the first is refused.
const SPEECH_ALT = { "zh-TW": "cmn-Hant-TW", "zh-CN": "cmn-Hans-CN" };

// MediaRecorder (Gemini Multimodal Audio Recording)
let mediaRecorder = null;
let mediaStream = null;
let audioChunks = [];

function saveState() {
  if (!src.auto) lastSrc = src;
  localStorage.setItem("tr_last_src", lastSrc.code);
  localStorage.setItem("tr_src", JSON.stringify({ code: src.code }));
  localStorage.setItem("tr_dst", JSON.stringify({ code: dst.code }));
  localStorage.setItem("tr_history", JSON.stringify(history));
  localStorage.setItem("tr_favorites", JSON.stringify(favorites));
  localStorage.setItem("tr_voice_mode", voiceMode);
  localStorage.setItem("tr_tone", tone);
  localStorage.setItem("tr_gemini", geminiUse);
  localStorage.setItem("tr_auto_voice", String(autoTranslateVoice));
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._tid);
  t._tid = setTimeout(() => t.classList.remove("show"), 3200);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

// Gemini AI Text Translation (via the server function)
// fast: a quick draft from the lighter model (see translateWithDraft).
async function translateWithGemini(text, fromLang, toLang, fast) {
  const data = await callTranslateApi({
    mode: "text",
    text,
    from: fromLang.code,
    to: toLang.code,
    alt: fromLang.auto ? concreteSrc().code : undefined,
    tone,
    auto: true,
    fast: fast ? true : undefined
  });
  return {
    translation: data.translation || "",
    note: data.note || "",
    language: data.language || "",
    languageName: data.languageName || "",
    target: data.target || ""
  };
}

// Gemini Multimodal Audio Transcription + Translation (via the server function)
async function transcribeAndTranslateAudio(audioBlob, fromLang, toLang, live, auto) {
  if (whisperOn && (geminiUse === "never" || (live && livePlanKey === "off"))) {
    return transcribeClipOnDevice(audioBlob, fromLang, toLang, auto); // on this device, no Gemini
  }
  if (audioBlob.size > MAX_AUDIO_BYTES) {
    throw new Error("Recording is too long for AI Audio. Try a shorter clip, or use Live Mic.");
  }

  const base64Audio = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(audioBlob);
  });

  return callTranslateApi({
    mode: "audio",
    audio: base64Audio,
    mimeType: audioBlob.type || "audio/webm",
    from: fromLang.code,
    to: toLang.code,
    alt: fromLang.auto ? concreteSrc().code : undefined,
    tone,
    live: Boolean(live),
    auto: Boolean(auto)
  });
}

// Render UI
function render() {
  $("srcFlag").textContent = src.flag;
  $("srcName").textContent = src.name;
  $("dstFlag").textContent = dst.flag;
  $("dstName").textContent = dst.name;
  $("r1Flag").textContent = dst.flag;
  $("r1Name").textContent = dst.name;
  $("r2Flag").textContent = src.auto && detectedLang ? detectedLang.flag : src.flag;
  $("r2Name").textContent = src.auto && detectedLang ? `${detectedLang.name} · detected` : src.name;

  $("voiceModePill").textContent = voiceMode === "live" ? "Live Mic" : "AI Audio";
  $("profileVoiceMode").value = voiceMode;
  $("modalVoiceMode").value = voiceMode;
  $("toneSelect").value = tone;
  $("modalTone").value = tone;
  $("modalEngine").value = geminiUse;
  $("autoTranslateVoice").checked = autoTranslateVoice;

  updateClearButton();
  updateFavoriteStar();

  // Recent History Preview (top 3)
  $("historyPreview").innerHTML = history.slice(0, 3).map((h, i) => `
    <div class="hist-item" data-idx="${i}">
      <svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/></svg>
      <div class="t">
        <div class="src">${escapeHtml(h.s)}</div>
        <div class="dst">→ ${escapeHtml(h.d)}</div>
      </div>
      <span class="time">${escapeHtml(h.t)}</span>
    </div>
  `).join("") || `<div class="empty-state">No translations yet. Type or tap the mic to start.</div>`;

  document.querySelectorAll("#historyPreview .hist-item").forEach((el) => {
    el.onclick = () => loadHistoryItem(history[Number(el.dataset.idx)]);
  });

  // Full History List
  $("historyFullList").innerHTML = history.map((h, i) => `
    <div class="hist-item" data-idx="${i}">
      <svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/></svg>
      <div class="t">
        <div class="src">${escapeHtml(h.s)}</div>
        <div class="dst">→ ${escapeHtml(h.d)}</div>
      </div>
      <span class="time">${escapeHtml(h.t)}</span>
    </div>
  `).join("") || `<div class="empty-state">Your translation history is empty.</div>`;

  document.querySelectorAll("#historyFullList .hist-item").forEach((el) => {
    el.onclick = () => {
      switchTab("translate");
      loadHistoryItem(history[Number(el.dataset.idx)]);
    };
  });

  // Favorites List
  $("favCount").textContent = favorites.length;
  $("favoritesList").innerHTML = favorites.map((f, i) => `
    <div class="hist-item" data-idx="${i}">
      <svg viewBox="0 0 24 24" style="fill:#f5a623;stroke:#f5a623"><path d="m12 2 3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21l1.4-7L2 9.3l7-.8z"/></svg>
      <div class="t">
        <div class="src">${escapeHtml(f.s)}</div>
        <div class="dst">→ ${escapeHtml(f.d)}</div>
      </div>
      <span class="time">${escapeHtml(f.t)}</span>
    </div>
  `).join("") || `<div class="empty-state">Tap the star icon on any translation to save it here.</div>`;

  document.querySelectorAll("#favoritesList .hist-item").forEach((el) => {
    el.onclick = () => {
      switchTab("translate");
      loadHistoryItem(favorites[Number(el.dataset.idx)]);
    };
  });
}

function loadHistoryItem(item) {
  if (!item) return;
  $("input").value = item.s;
  $("r1Text").textContent = item.d;
  $("r1Text").classList.remove("placeholder");
  $("r2Text").textContent = item.s;
  $("r2Text").classList.remove("placeholder");
  $("r1Note").classList.add("hidden");
  currentResult = { s: item.s, d: item.d, srcCode: src.code, dstCode: dst.code, t: item.t };
  updateClearButton();
  updateFavoriteStar();
}

function updateClearButton() {
  $("clearInput").classList.toggle("hidden", !$("input").value.trim());
}

function updateFavoriteStar() {
  const isFav = currentResult && favorites.some((f) => f.s === currentResult.s && f.d === currentResult.d);
  $("favCurrent").classList.toggle("saved", Boolean(isFav));
}

function addHistory(s, d) {
  const timeStr = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  currentResult = { s, d, srcCode: src.code, dstCode: dst.code, t: timeStr };
  history = history.filter((item) => !(item.s === s && item.d === d));
  history.unshift(currentResult);
  history = history.slice(0, 30);
  saveState();
  render();
}

// The two chosen languages work in both directions: if what was typed or said
// turns out to be in the right-hand language, the pair is flipped.
function flipLanguagesIfNeeded(detectedCode) {
  if (detectedCode && detectedCode === dst.code && detectedCode !== src.code) {
    [src, dst] = [dst, src];
    saveState();
    render();
    return true;
  }
  return false;
}

// "Detect language" result: remember what was found, and if the text was in the
// right-hand language (so it was translated the other way), settle on that pair.
function applyDetected(res) {
  const found = byCode(res.language);
  if (res.target && res.target !== dst.code && byCode(res.target)) {
    src = dst;
    dst = byCode(res.target);
    detectedLang = null;
    saveState();
    render();
    return;
  }
  detectedLang = found || {
    flag: "🌐",
    name: res.languageName || "Another language",
    code: res.language || "",
    speech: res.language || ""
  };
  if (found && found.code !== dst.code) {
    lastSrc = found;
    localStorage.setItem("tr_last_src", lastSrc.code);
  }
  render();
}

const SCRIPT_RANGES = {
  kana: /[\u3040-\u30ff]/g,
  han: /[\u3400-\u9fff]/g,
  hangul: /[\uac00-\ud7af]/g,
  thai: /[\u0e00-\u0e7f]/g,
  cyrillic: /[\u0400-\u04ff]/g,
  arabic: /[\u0600-\u06ff]/g,
  devanagari: /[\u0900-\u097f]/g
};

// Which writing system a piece of text is mostly in.
function scriptOfText(text) {
  const letters = String(text).replace(/[\s\d\p{P}\p{S}]/gu, "");
  if (!letters) return "";
  const share = (name) => (letters.match(SCRIPT_RANGES[name]) || []).length / letters.length;
  if (share("kana") >= 0.08) return "kana"; // Japanese mixes kana with Chinese characters
  const best = Object.keys(SCRIPT_RANGES).map((name) => [name, share(name)]).sort((a, b) => b[1] - a[1])[0];
  return best[1] >= 0.3 ? best[0] : "latin";
}

// Without Gemini, tell the two chosen languages apart by their writing system
// (works whenever the two are written differently, such as English and Chinese).
function guessLanguageByScript(text) {
  if (src.auto || src.script === dst.script) return "";
  const script = scriptOfText(text);
  if (!script) return "";
  const match = [src, dst].find((l) => l.script === script) ||
    (script === "han" ? [src, dst].find((l) => l.script === "kana") : null);
  return match ? match.code : "";
}

// Without Gemini, work out the language of a text for "Detect language".
async function detectOnDevice(text) {
  try {
    if ("LanguageDetector" in self) {
      const detector = await self.LanguageDetector.create();
      const results = await detector.detect(text);
      const top = results && results[0] && results[0].detectedLanguage;
      if (top) {
        const found = LANGUAGES.find((l) => l.local === top || l.code === top) ||
          LANGUAGES.find((l) => l.code.split("-")[0] === top.split("-")[0]);
        if (found) return found;
      }
    }
  } catch {
    /* fall through to the writing-system guess */
  }
  const script = scriptOfText(text);
  const byScript = LANGUAGES.filter((l) => l.script === script);
  if (script === "han") return byScript.find((l) => l.code !== dst.code) || byScript[0];
  return byScript.length === 1 ? byScript[0] : null;
}

// Translate with the browser's own translator (Chrome on a computer). It runs on
// the device: no API key, no request limit. Returns null when it is not available.
// wait = false: only when the language pack is already installed (answers at once).
async function getDeviceTranslator(fromLang, toLang, wait) {
  if (!("Translator" in self) || !fromLang.local || !toLang.local) return null;
  const options = {
    sourceLanguage: LIVE_LOCAL_CODES[fromLang.code],
    targetLanguage: LIVE_LOCAL_CODES[toLang.code]
  };
  const key = `${options.sourceLanguage}>${options.targetLanguage}`;
  if (deviceTranslators[key]) return deviceTranslators[key];
  if (!wait && deviceMissing[key] && Date.now() - deviceMissing[key] < 60000) return null;
  try {
    const availability = await Promise.race([
      self.Translator.availability(options),
      new Promise((done) => setTimeout(() => done("slow"), wait ? 8000 : 700))
    ]);
    if (availability === "unavailable" || availability === "slow" || (!wait && availability !== "available")) {
      deviceMissing[key] = Date.now();
      return null;
    }
    if (availability !== "available") toast("Getting the on-device translator ready...");
    deviceTranslators[key] = await self.Translator.create(options);
    delete deviceMissing[key];
    return deviceTranslators[key];
  } catch {
    deviceMissing[key] = Date.now();
    return null;
  }
}

async function translateOnDevice(text, fromLang, toLang, wait = true) {
  const translator = await getDeviceTranslator(fromLang, toLang, wait);
  if (!translator) return null;
  try {
    const out = await translateKeepingTerms(translator, text);
    return out ? String(out) : null;
  } catch {
    return null;
  }
}

// The Translate button on the device. Returns null when the device cannot do it.
async function translateLocally(text, wait) {
  if (!("Translator" in self)) return null;
  const guess = guessLanguageByScript(text);
  let from = src;
  let to = dst;
  if (src.auto) {
    const found = await detectOnDevice(text);
    if (!found) return null;
    from = found;
    to = found.code === dst.code ? concreteSrc() : dst;
  } else if (guess && guess.code === dst.code && guess.code !== src.code) {
    from = dst; // typed in the right-hand language: translate the other way
    to = src;
  }
  const local = await translateOnDevice(text, from, to, wait);
  if (local === null) return null;
  if (src.auto) applyDetected({ language: from.code, target: to.code });
  else flipLanguagesIfNeeded(guess);
  return { translation: local, note: "", via: "device" };
}

// Where the translation on screen came from, and the way to a better one.
function showVia(via) {
  const label = { device: "On device", gemini: "Gemini", saved: "Saved", draft: "Draft…", checked: "Gemini · checked", corrected: "Gemini · corrected" }[via] || "";
  $("r1Via").textContent = label;
  $("r1Via").classList.toggle("hidden", !label);
  $("r1Improve").classList.toggle("hidden", via !== "device" || geminiUse === "never");
}

// The full answer comes from the main model, as always. When it has not arrived after
// DRAFT_AFTER_MS, the lighter model is asked for a quick draft, which onDraft() puts
// on screen until the full answer replaces it. If the full answer fails, a draft
// that did arrive is used instead.
const DRAFT_AFTER_MS = 1200;

function translateWithDraft(text, fromLang, toLang, onDraft) {
  let settled = false;
  let draft = null;
  let drafting = null;
  const timer = setTimeout(() => {
    if (settled) return;
    drafting = translateWithGemini(text, fromLang, toLang, true)
      .then((quick) => {
        if (!quick.translation) return;
        draft = quick;
        if (!settled) onDraft(quick);
      })
      .catch(() => {});
  }, DRAFT_AFTER_MS);
  return translateWithGemini(text, fromLang, toLang).then(
    (full) => {
      settled = true;
      clearTimeout(timer);
      return full;
    },
    async (error) => {
      clearTimeout(timer);
      // a draft that is still on its way gets a moment to arrive, not longer
      if (drafting && !draft) await Promise.race([drafting, new Promise((resolve) => setTimeout(resolve, 2500))]);
      settled = true;
      if (draft) return { ...draft, note: "", fromDraft: true };
      throw error;
    }
  );
}

// "Double-check translations": after a Gemini answer is shown, the main model compares
// it with the source, detail by detail, and corrects it if something was lost or
// changed. One more request for each translation. The screen is touched only while it
// still shows this answer.
let doubleCheck = false;
try {
  doubleCheck = localStorage.getItem("tr_check") === "1";
} catch {}

function checkDraft(text, draft, sourceCode, targetCode, key, language) {
  if (!doubleCheck || geminiUse === "never" || !draft || text.length > 2000 || !sourceCode || !targetCode || sourceCode === targetCode) return;
  callTranslateApi({ mode: "check", text, translation: draft, from: sourceCode, to: targetCode, tone })
    .then((verdict) => {
      const fixed = verdict && verdict.ok === false && verdict.translation ? String(verdict.translation) : "";
      const final = fixed || draft;
      const note = (verdict && verdict.note) || "";
      if (key) cachePut(key, { t: final, n: note, l: language || "", c: 1 });
      if (fixed) {
        history.forEach((item) => {
          if (item.s === text && item.d === draft) item.d = final;
        });
        saveState();
      }
      if ($("r2Text").textContent !== text || $("r1Text").textContent !== draft) {
        if (fixed) render();
        return;
      }
      if (fixed) {
        $("r1Text").textContent = final;
        render();
      }
      if (note) {
        $("r1Note").textContent = "💡 " + note;
        $("r1Note").classList.remove("hidden");
      }
      showVia(fixed ? "corrected" : "checked");
    })
    .catch(() => {}); // no answer: the draft stays as it is
}

// Execute Translation
async function runTranslation() {
  const text = $("input").value.trim();
  if (!text) {
    $("input").focus();
    return;
  }

  $("go").disabled = true;
  $("goLabel").textContent = "Translating...";
  $("r1Text").textContent = geminiUse === "never" ? "Translating on this device..." : "Translating...";
  const improve = forceGemini;
  forceGemini = false;
  clearTimeout(typeTimer); // the button takes over from translate-while-typing
  typeSeq += 1;
  $("r1Text").classList.add("placeholder");
  $("r1Note").classList.add("hidden");

  try {
    let res = null;
    const key = src.auto ? "" : cacheKey("text", src.code, dst.code, text);
    const saved = key && !improve ? cacheGet(key) : null;
    if (saved) {
      flipLanguagesIfNeeded(saved.l);
      res = { translation: saved.t, note: saved.n || "", via: "saved", unchecked: !saved.c, language: saved.l || "" };
    }
    // The device first: instant, free and private. Gemini when the device cannot.
    if (!res && !improve) res = await translateLocally(text, geminiUse === "never");
    if (!res && geminiUse === "never") {
      throw new Error("This language pair is not on this device yet. Download it in Profile › Offline packs, or allow Gemini in Settings.");
    }
    if (!res) {
      try {
        const wasAuto = src.auto;
        res = await translateWithDraft(text, src, dst, (quick) => {
          // shown while the full answer is still on its way
          $("r1Text").textContent = quick.translation;
          $("r1Text").classList.remove("placeholder");
          $("r2Text").textContent = text;
          $("r2Text").classList.remove("placeholder");
          showVia("draft");
        });
        if (wasAuto) res.targetCode = res.target || dst.code;
        if (src.auto) applyDetected(res);
        else flipLanguagesIfNeeded(res.language);
      } catch (geminiError) {
        // Gemini's allowance is used up, or it did not answer: translate on the device instead of failing.
        let fromLang = src;
        const geminiDown = Boolean(geminiError) && (geminiError.status === 429 || geminiError.status >= 500 || !geminiError.status);
        if (geminiDown) {
          flipLanguagesIfNeeded(guessLanguageByScript(text));
          fromLang = src;
          if (src.auto) {
            const found = await detectOnDevice(text);
            if (found) {
              applyDetected({ language: found.code, target: found.code === dst.code ? concreteSrc().code : dst.code });
              fromLang = src.auto ? found : src;
            }
          }
        }
        const local = geminiDown && !fromLang.auto ? await translateOnDevice(text, fromLang, dst) : null;
        if (local === null) throw geminiError;
        res = { translation: local, note: geminiError.status === 429 ? "Gemini's limit is reached, so this was translated on your device." : "Gemini did not answer, so this was translated on your device." };
      }
    }
    if (!res.via) {
      res.via = /translated on your device/.test(res.note) ? "device" : "gemini";
      if (res.via === "gemini" && key && res.translation) cachePut(key, { t: res.translation, n: res.note, l: res.language || "" });
    }
    showVia(res.via);
    $("r1Text").textContent = res.translation;
    $("r1Text").classList.remove("placeholder");
    $("r2Text").textContent = text;
    $("r2Text").classList.remove("placeholder");

    if (res.note) {
      $("r1Note").textContent = "💡 " + res.note;
      $("r1Note").classList.remove("hidden");
    }
    addHistory(text, res.translation);
    if (res.via === "gemini" || (res.via === "saved" && res.unchecked)) {
      const sourceCode = res.language || (src.auto ? "" : src.code);
      checkDraft(text, res.translation, sourceCode, res.targetCode || dst.code, key, res.language);
    }
    if (res.via === "device" && geminiUse === "polish") {
      // Gemini's version replaces the device's as soon as it arrives.
      translateWithGemini(text, src, dst)
        .then((better) => {
          if (!better.translation || $("input").value.trim() !== text) return;
          $("r1Text").textContent = better.translation;
          $("r1Note").textContent = better.note ? "💡 " + better.note : "";
          $("r1Note").classList.toggle("hidden", !better.note);
          showVia("gemini");
          if (key) cachePut(key, { t: better.translation, n: better.note, l: better.language || "", c: 1 });
        })
        .catch(() => {});
    }
  } catch (err) {
    showVia("");
    console.error(err);
    $("r1Text").textContent = err.message || "Translation error. Please try again.";
    toast(err.message || "Translation failed");
  } finally {
    $("go").disabled = false;
    $("goLabel").textContent = "Translate";
  }
}

// =========================================================================
// PATIENT VOICE RECORDING (Never cuts off mid-sentence during pauses)
// =========================================================================

function formatTimer(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function startTimer() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    if (!isPaused) {
      elapsedSeconds += 1;
      $("voiceTimer").textContent = formatTimer(elapsedSeconds);
    }
  }, 1000);
}

function showVoiceUI(active) {
  isRecording = active;
  $("inputCard").classList.toggle("recording", active);
  $("micBtn").classList.toggle("active", active);
  $("voicePanel").classList.toggle("hidden", !active);
  $("inputTools").classList.toggle("hidden", active);
}

async function startVoiceRecording() {
  if (isRecording) return;

  elapsedSeconds = 0;
  isPaused = false;
  $("voiceTimer").textContent = "00:00";
  $("voicePanel").classList.remove("paused");
  $("voicePauseBtn").textContent = "Pause";

  if (voiceMode === "live" && SpeechRecognition && !src.auto) {
    startContinuousSpeechRecognition();
  } else {
    if (voiceMode === "live" && src.auto) {
      toast("Detect language listens with AI Audio");
    } else if (voiceMode === "live" && !SpeechRecognition) {
      toast("Live Speech API unavailable — using AI Audio Recorder");
    }
    await startGeminiAudioRecorder();
  }
}

// Live speech recognition is a browser feature and is missing or blocked in some
// browsers. When it fails, record the audio instead and let Gemini transcribe it.
async function switchToAudioRecorder(message) {
  if (!liveSessionActive) return;
  liveSessionActive = false;
  const dead = recognition;
  recognition = null;
  if (dead) {
    dead.onend = null;
    dead.onerror = null;
    dead.onresult = null;
    try { dead.abort(); } catch {}
  }
  clearInterval(timerInterval);
  showVoiceUI(false);
  voiceMode = "gemini-audio";
  saveState();
  render();
  toast(message);
  elapsedSeconds = 0;
  $("voiceTimer").textContent = "00:00";
  await startGeminiAudioRecorder();
}

// Mode 1: Continuous Live SpeechRecognition with automatic silence recovery
function startContinuousSpeechRecognition() {
  const existing = $("input").value.trim();
  voiceBaseText = existing;
  committedTranscript = existing ? existing + " " : "";
  liveSessionActive = true;
  liveQuickEnds = 0;
  liveStartedAt = Date.now();

  recognition = new SpeechRecognition();
  recognition.lang = src.speech;
  useLocalSpeech(recognition, src.speech);
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    liveStartedAt = Date.now();
    showVoiceUI(true);
    $("voiceStatus").textContent = "Listening — pause anytime to think";
    $("voiceInterim").textContent = "Speak naturally. We won't stop until you tap Done Speaking.";
    startTimer();
  };

  recognition.onresult = (event) => {
    liveQuickEnds = 0;
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const chunk = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        committedTranscript += chunk.trim() + " ";
      } else {
        interim += chunk;
      }
    }
    $("input").value = (committedTranscript + interim).trim();
    $("voiceInterim").textContent = interim ? `Hearing: "${interim}"` : "Listening... take your time.";
    updateClearButton();
  };

  recognition.onerror = (event) => {
    const error = event.error;
    if (error === "no-speech" || error === "aborted") {
      // Expected during long pauses — let onend restart seamlessly
      return;
    }
    if (error === "not-allowed") {
      cleanupVoiceResources();
      toast("Microphone is blocked. Allow the mic for this site in your browser.");
      return;
    }
    if (error === "audio-capture") {
      cleanupVoiceResources();
      toast("No microphone was found.");
      return;
    }
    if (error === "language-not-supported" && SPEECH_ALT[recognition.lang]) {
      recognition.lang = SPEECH_ALT[recognition.lang]; // onend restarts with the other code
      return;
    }
    // network, service-not-allowed, language-not-supported and similar:
    // live recognition cannot run in this browser.
    switchToAudioRecorder("Live Mic isn't available in this browser. Switched to AI Audio.");
  };

  // Key fix: Browsers end SpeechRecognition after ~5s of silence.
  // Automatically restart while liveSessionActive is true and not paused!
  recognition.onend = () => {
    if (!liveSessionActive || isPaused) return;

    // A healthy session only ends after several seconds of silence. If it keeps
    // ending right after it starts, recognition is not working here.
    liveQuickEnds = Date.now() - liveStartedAt < 1500 ? liveQuickEnds + 1 : 0;
    if (liveQuickEnds >= 3) {
      switchToAudioRecorder("Live Mic isn't working in this browser. Switched to AI Audio.");
      return;
    }

    liveStartedAt = Date.now();
    try {
      recognition.start();
    } catch {
      setTimeout(() => {
        if (liveSessionActive && !isPaused && recognition) {
          try { recognition.start(); } catch {}
        }
      }, 180);
    }
  };

  try {
    recognition.start();
  } catch (err) {
    switchToAudioRecorder("Live Mic couldn't start here. Switched to AI Audio.");
  }
}

// Mode 2: Full MediaRecorder -> Gemini Audio Transcription & Translation
// Measures whether a voice was actually heard during an AI Audio recording.
// Given silence, the model can invent words, so silent recordings are not sent.
let micMeterCtx = null;
let micMeterTimer = null;
let micVoiceTicks = 0;  // tenths of a second with voice in this recording
let micMeterOk = false; // the meter really measured sound (its audio context was running)

function startVoiceMeter(stream) {
  stopVoiceMeter();
  micVoiceTicks = 0;
  micMeterOk = false;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    micMeterCtx = new AudioCtx();
    const analyser = micMeterCtx.createAnalyser();
    analyser.fftSize = 1024;
    micMeterCtx.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    try { micMeterCtx.resume(); } catch {}
    micMeterTimer = setInterval(() => {
      // A suspended audio context reads pure silence, which would look like "no speech".
      if (!micMeterCtx || micMeterCtx.state !== "running") return;
      micMeterOk = true;
      if (isPaused) return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      if (Math.sqrt(sum / samples.length) >= 0.012) micVoiceTicks += 1;
    }, 100);
  } catch {
    micMeterOk = false;
  }
}

function stopVoiceMeter() {
  clearInterval(micMeterTimer);
  if (micMeterCtx) {
    try { micMeterCtx.close(); } catch {}
    micMeterCtx = null;
  }
}

async function startGeminiAudioRecorder() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    startVoiceMeter(mediaStream);
    // Speech does not need music-quality audio: a low bitrate makes the upload
    // several times smaller, so AI Audio answers sooner.
    try {
      mediaRecorder = new MediaRecorder(mediaStream, { audioBitsPerSecond: 32000 });
    } catch {
      mediaRecorder = new MediaRecorder(mediaStream);
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.start(500);
    showVoiceUI(true);
    $("voiceStatus").textContent = "Recording full audio — pause as long as you need";
    $("voiceInterim").textContent = "AI will transcribe & translate everything once you tap Done Speaking.";
    startTimer();
  } catch (err) {
    console.error(err);
    toast("Microphone access denied or unavailable");
  }
}

function togglePauseVoice() {
  if (!isRecording) return;
  isPaused = !isPaused;
  $("voicePanel").classList.toggle("paused", isPaused);
  $("voicePauseBtn").textContent = isPaused ? "Resume" : "Pause";
  $("voiceStatus").textContent = isPaused
    ? "Paused — tap Resume whenever you're ready"
    : "Listening — pause anytime to think";

  if (liveSessionActive && recognition) {
    if (isPaused) {
      try { recognition.stop(); } catch {}
    } else {
      try { recognition.start(); } catch {}
    }
  } else if (mediaRecorder) {
    if (isPaused && mediaRecorder.state === "recording") {
      mediaRecorder.pause();
    } else if (!isPaused && mediaRecorder.state === "paused") {
      mediaRecorder.resume();
    }
  }
}

function cleanupVoiceResources() {
  liveSessionActive = false;
  clearInterval(timerInterval);
  if (recognition) {
    try { recognition.stop(); } catch {}
    recognition = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  stopVoiceMeter();
  showVoiceUI(false);
}

function cancelVoiceRecording() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    try { mediaRecorder.stop(); } catch {}
  }
  mediaRecorder = null;
  audioChunks = [];
  cleanupVoiceResources();
  toast("Voice recording canceled");
}

// Stop Live Mic and wait for the browser to hand over the last words. Reading
// the text straight after stop() can miss them, which looked like "no speech".
function stopLiveRecognitionAndWait() {
  return new Promise((resolve) => {
    const rec = recognition;
    liveSessionActive = false; // onend must not restart it
    if (!rec || isPaused) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    rec.onend = finish;
    try {
      rec.stop();
    } catch {
      finish();
    }
    setTimeout(finish, 2000);
  });
}

async function finishVoiceRecording() {
  if (finishingVoice) return;
  if (liveSessionActive) {
    finishingVoice = true;
    const before = voiceBaseText;
    $("voiceStatus").textContent = "Finishing...";
    try {
      await stopLiveRecognitionAndWait();
    } finally {
      finishingVoice = false;
    }
    cleanupVoiceResources();
    const finalText = $("input").value.trim();
    const heardSomething = finalText.length > before.length;
    if (!heardSomething) {
      // Live Mic returned nothing for this language: use Gemini's transcription next time.
      voiceMode = "gemini-audio";
      saveState();
      render();
      toast(`Nothing was recognised in ${src.name}. Switched to AI Audio: tap the mic and try again.`);
      return;
    }
    if (autoTranslateVoice) {
      await runTranslation();
    }
    return;
  }

  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    const recorderRef = mediaRecorder;
    const blobPromise = new Promise((resolve) => {
      recorderRef.onstop = () => {
        resolve(new Blob(audioChunks, { type: recorderRef.mimeType || "audio/webm" }));
      };
    });
    recorderRef.stop();
    cleanupVoiceResources();
    mediaRecorder = null;

    const audioBlob = await blobPromise;
    if (audioBlob.size < 400) {
      toast("Recording too short");
      return;
    }
    if (micMeterOk && micVoiceTicks < 2) {
      toast("No speech detected. Check the microphone and try again.");
      return;
    }

    $("go").disabled = true;
    $("goLabel").textContent = "Processing Audio...";
    $("r1Text").textContent = "Gemini AI is transcribing and translating your voice...";
    $("r1Text").classList.add("placeholder");

    try {
      const res = await transcribeAndTranslateAudio(audioBlob, src, dst, false, true);
      if (src.auto) applyDetected(res);
      else flipLanguagesIfNeeded(res.language);
      $("input").value = res.transcript || "";
      updateClearButton();
      $("r1Text").textContent = res.translation || "";
      $("r1Text").classList.remove("placeholder");
      $("r2Text").textContent = res.transcript || "";
      $("r2Text").classList.remove("placeholder");

      if (res.note) {
        $("r1Note").textContent = "💡 " + res.note;
        $("r1Note").classList.remove("hidden");
      }
      if (res.transcript && res.translation) {
        addHistory(res.transcript, res.translation);
      }
    } catch (err) {
      console.error(err);
      $("r1Text").textContent = err.message || "Audio translation failed.";
      toast(err.message || "Could not process audio");
    } finally {
      $("go").disabled = false;
      $("goLabel").textContent = "Translate";
    }
  }
}

// =========================================================================
// LANGUAGE PICKER & NAVIGATION
// =========================================================================

function openLanguageModal(target) {
  pickingTarget = target;
  $("langModalTitle").textContent = target === "src" ? "Translate From" : "Translate To";
  const current = target === "src" ? src : dst;

  const choices = target === "src" ? [AUTO, ...LANGUAGES] : LANGUAGES;
  $("langList").innerHTML = choices.map((l) => `
    <button class="lang-option ${l.code === current.code ? "selected" : ""}" data-code="${l.code}" type="button">
      <span style="font-size:22px">${l.flag}</span>
      <span>${escapeHtml(l.name)}</span>
    </button>
  `).join("");

  document.querySelectorAll(".lang-option").forEach((btn) => {
    btn.onclick = () => {
      const chosen = btn.dataset.code === "auto" ? AUTO : byCode(btn.dataset.code);
      if (chosen) {
        if (pickingTarget === "src") {
          if (chosen.code === dst.code) dst = concreteSrc();
          src = chosen;
        } else {
          if (chosen.code === src.code) src = dst;
          dst = chosen;
        }
        detectedLang = null;
        saveState();
        render();
      }
      $("langModal").classList.add("hidden");
    };
  });

  $("langModal").classList.remove("hidden");
}

function switchTab(tabName) {
  document.querySelectorAll("nav button").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.tab === tabName);
  });
  $("view-translate").classList.toggle("hidden", tabName !== "translate");
  $("view-favorites").classList.toggle("hidden", tabName !== "favorites");
  $("view-history").classList.toggle("hidden", tabName !== "history");
  $("view-profile").classList.toggle("hidden", tabName !== "profile");
}

// =========================================================================
// EVENT LISTENERS
// =========================================================================

$("go").onclick = runTranslation;

$("input").addEventListener("input", updateClearButton);
$("input").addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
    runTranslation();
  }
});

$("clearInput").onclick = () => {
  $("input").value = "";
  updateClearButton();
  $("input").focus();
};

$("focusKeyboard").onclick = () => $("input").focus();

$("swap").onclick = () => {
  // With "Detect language" on the left, swap with what was detected (or the last language used).
  const left = src.auto ? byCode(detectedLang && detectedLang.code) || concreteSrc() : src;
  [src, dst] = [dst, left.code === dst.code ? concreteSrc() : left];
  detectedLang = null;
  $("swap").classList.toggle("spin");
  const prevDstText = !$("r1Text").classList.contains("placeholder") ? $("r1Text").textContent : "";
  if (prevDstText) {
    $("input").value = prevDstText;
  }
  saveState();
  render();
};

$("pickSrc").onclick = () => openLanguageModal("src");
$("openLangHeader").onclick = () => openLanguageModal("src");
$("pickDst").onclick = () => openLanguageModal("dst");
$("closeLangModal").onclick = () => $("langModal").classList.add("hidden");

// Voice Controls
$("micBtn").onclick = startVoiceRecording;
$("voicePauseBtn").onclick = togglePauseVoice;
$("voiceCancelBtn").onclick = cancelVoiceRecording;
$("voiceDoneBtn").onclick = finishVoiceRecording;

$("voiceModePill").onclick = () => {
  voiceMode = voiceMode === "live" ? "gemini-audio" : "live";
  saveState();
  render();
  toast(voiceMode === "live" ? "Switched to Continuous Live Mic" : "Switched to Gemini AI Audio Recorder");
};

// Copy & Text-to-Speech
document.querySelectorAll(".copy").forEach((btn) => {
  btn.onclick = async () => {
    const el = $(btn.dataset.target);
    if (el.classList.contains("placeholder")) return;
    try {
      await navigator.clipboard.writeText(el.textContent);
      toast("Copied to clipboard");
    } catch {
      toast("Copy unavailable");
    }
  };
});

document.querySelectorAll(".speak").forEach((btn) => {
  btn.onclick = () => {
    if (!("speechSynthesis" in window)) {
      toast("Text-to-speech not supported");
      return;
    }
    const isDst = btn.dataset.target === "dst";
    const textEl = $(isDst ? "r1Text" : "r2Text");
    if (textEl.classList.contains("placeholder")) return;

    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(textEl.textContent);
    u.lang = (isDst ? dst : src.auto ? detectedLang || concreteSrc() : src).speech;
    speechSynthesis.speak(u);
  };
});

// Favorites & History Actions
$("favCurrent").onclick = () => {
  if (!currentResult) {
    toast("Translate something first");
    return;
  }
  const idx = favorites.findIndex((f) => f.s === currentResult.s && f.d === currentResult.d);
  if (idx >= 0) {
    favorites.splice(idx, 1);
    toast("Removed from favorites");
  } else {
    favorites.unshift(currentResult);
    toast("Saved to favorites");
  }
  saveState();
  render();
};

$("seeAllHist").onclick = () => switchTab("history");

$("clearHistoryBtn").onclick = () => {
  history = [];
  saveState();
  render();
  toast("History cleared");
};

// Settings & Profile
$("openSettings").onclick = () => {
  $("settingsModal").classList.remove("hidden");
};
$("closeSettingsModal").onclick = () => $("settingsModal").classList.add("hidden");

$("saveSettingsBtn").onclick = () => {
  voiceMode = $("modalVoiceMode").value;
  tone = $("modalTone").value;
  geminiUse = ["polish", "needed", "never"].includes($("modalEngine").value) ? $("modalEngine").value : "needed";
  saveState();
  render();
  $("settingsModal").classList.add("hidden");
  toast("Settings saved");
};

$("profileVoiceMode").onchange = (e) => {
  voiceMode = e.target.value;
  saveState();
  render();
};

$("toneSelect").onchange = (e) => {
  tone = e.target.value;
  saveState();
  render();
};

$("glossaryInput").value = glossary;
$("glossaryInput").addEventListener("input", () => {
  glossary = $("glossaryInput").value.slice(0, 1500);
  localStorage.setItem("tr_glossary", glossary);
  const lines = glossary.split("\n").filter((line) => line.trim()).length;
  $("glossaryCount").textContent = lines ? `${lines} ${lines === 1 ? "term" : "terms"} saved` : "";
});
$("glossaryInput").dispatchEvent(new Event("input"));

$("autoTranslateVoice").onchange = (e) => {
  autoTranslateVoice = e.target.checked;
  saveState();
};

// Bottom Nav Tabs
document.querySelectorAll("nav button").forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

// Close Modals on Backdrop Click
[$("langModal"), $("settingsModal")].forEach((modal) => {
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });
});

// =========================================================================
// LIVE MEETING MODE
// Keeps listening and translates phrase by phrase, so you can follow a
// conversation as it happens. No button to press between sentences.
// =========================================================================

const LIVE_BACKOFF_MS = 15000;      // wait after the translation limit is hit
const LIVE_CHUNK_MS = 6000;         // clip length when the browser has no live speech
const LIVE_SILENCE_LEVEL = 0.012;   // clips quieter than this are skipped
const LIVE_PROVISIONAL_MIN = 25;    // without on-device translation: translate a phrase early once it is this long
const LIVE_PROVISIONAL_GAP = 2000;
// Chrome's built-in translator runs on the device: instant, free and with no limit.
// It gives the immediate draft; Gemini then polishes each finished phrase.
const LIVE_LOCAL_CODES = Object.fromEntries(LANGUAGES.map((l) => [l.code, l.local]));

let liveOn = false;
let livePaused = false;
let liveEngine = null;              // "speech" (browser recognition) or "chunks" (short clips to Gemini)
let liveSpeechBroken = false;
let liveRec = null;
let liveRecStartedAt = 0;
let liveQuickStops = 0;
let liveSegments = [];
let liveSegId = 0;
let livePending = [];
let liveInFlight = 0;
let liveBackoffUntil = 0;
let liveBackoffTimer = null;
let liveInterim = "";
let liveProvSeq = 0;
let liveProvAt = 0;
let liveProvLen = 0;
let liveTimerId = null;
let liveSeconds = 0;
let liveWakeLock = null;
let liveLocal = null;               // on-device translator for the current language pair
let liveLocalKey = "";
let liveLocalGen = 0;
let liveLocalBusy = false;
let liveLocalNext = null;
let liveLocalState = "none";        // "none" | "loading" | "ready" | "unavailable"
// "Predict": while someone is mid-sentence, guess how the sentence will go on.
const LIVE_PREDICT_MIN = 12;        // characters heard before the first guess
const LIVE_PREDICT_GAP = 3000;      // at most one guess request per this many ms
let livePredictOn = false;          // off unless switched on: it is the hungriest feature
try { livePredictOn = localStorage.getItem("tr_live_predict") === "true"; } catch {}
let livePredictBusy = false;
let livePredictAt = 0;
let livePredictLen = 0;
let livePredictBackoffUntil = 0;
// "Replies": when the other person stops talking, suggest things you could say back.
const LIVE_REPLY_WAIT = 1200;       // quiet time after a phrase before asking for suggestions
let liveReplyTimer = null;
let liveReplyBusy = false;
let liveReplySeq = 0;
let liveReplyBackoffUntil = 0;
let liveSpeakingReply = false;
// Watchdog: notice when the microphone or the browser's speech recognition is not delivering.
const LIVE_DEAD_AFTER = 5000;       // recogniser never opened the mic: switch engines
const LIVE_HINT_AFTER = 9000;       // mic open but nothing recognised: offer help
let liveEngineStartedAt = 0;
let liveAudioStarted = false;
let liveResultCount = 0;
let liveLoudest = 0;
let liveMicPermission = "unknown";  // "granted" | "prompt" | "denied" | "unknown"

// ---- Gemini budget ----------------------------------------------------------
// Every Gemini request in Live mode passes through this limiter, so a meeting
// cannot burn through the key's per-minute allowance. Finished phrases are sent
// in batches (one request for several phrases) instead of one request each.
const LIVE_PLANS = {
  off: { label: "Off", perMinute: 0, batchEvery: Infinity }, // on-device translation only: no Gemini requests at all
  saver: { label: "Saver", perMinute: 6, batchEvery: 10000 },
  balanced: { label: "Balanced", perMinute: 12, batchEvery: 5000 },
  fast: { label: "Fast", perMinute: 60, batchEvery: 700 },
  // One open connection: Gemini hears the sound continuously and answers as people speak.
  stream: { label: "Stream", perMinute: 60, batchEvery: 700 }
};
let livePlanKey = "saver";
let livePlanChosen = false;         // the user picked a plan themselves
try {
  const savedPlan = localStorage.getItem("tr_live_plan");
  if (LIVE_PLANS[savedPlan]) {
    livePlanKey = savedPlan;
    livePlanChosen = true;
  }
} catch {}
let liveSpent = [];                 // times of the Gemini requests made in the last minute
// "Two-way": listen for either language and translate into the other, with no
// swapping. A browser's speech recognition handles one language at a time, so
// this mode sends each spoken phrase to Gemini as audio, and Gemini works out
// which of the two languages it was.
let liveTwoWay = true;
try { liveTwoWay = localStorage.getItem("tr_live_twoway") !== "false"; } catch {}
const LIVE_PAUSE_MS = 700;          // this much quiet ends a phrase
const LIVE_CLIP_MAX_MS = 15000;     // longest phrase sent in one piece
let liveLevelNow = 0;
let liveVadTimer = null;
let liveNoise = 0;                  // running estimate of the room's background level
let liveLevelsOk = false;           // loudness readings are live (the audio context is running)
const LIVE_MIN_VOICE_TICKS = 4;     // a clip needs about 0.4 s of voice before it is worth sending

// A sound counts as voice when it is clearly above the room's background noise.
// Where the sound comes from: the microphone, the audio of a call or a tab that
// the user shares, or both mixed together.
const CAN_SHARE_AUDIO = Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
let liveSource = "mic";             // "mic" | "call" | "both"
let liveCallStream = null;          // shared tab or system audio; kept while the engine restarts
let liveMicStream = null;
let liveTaps = [];                  // loudness readers, one per sound source
let liveLoudTap = null;             // the source that is loudest right now

// Speakers: voices are told apart by their pitch, which works when they differ clearly.
let liveSpeakers = [];
let liveSpeakerSeq = 0;

function liveVoiceLevel() {
  return Math.max(LIVE_SILENCE_LEVEL, liveNoise * 3);
}

function twoWayActive() {
  return liveTwoWay && (livePlanKey !== "off" || whisperOn);
}

// Clips are written down and translated on this device (Gemini off, speech model installed).
function localClips() {
  return whisperOn && livePlanKey === "off";
}
let liveLastBatchAt = 0;
let liveTopic = "";
try { liveTopic = (localStorage.getItem("tr_live_topic") || "").slice(0, 200); } catch {}

function livePlan() {
  return LIVE_PLANS[livePlanKey];
}

function liveSpentThisMinute() {
  const cutoff = Date.now() - 60000;
  liveSpent = liveSpent.filter((t) => t > cutoff);
  return liveSpent.length;
}

// share < 1 keeps part of the allowance free for finished phrases
function liveCanSpend(share) {
  return liveSpentThisMinute() < Math.floor(livePlan().perMinute * (share || 1));
}

function updateLiveMeter() {
  $("liveMeter").textContent =
    livePlanKey === "off"
      ? "Gemini off"
      : livePlanKey === "stream"
        ? "Gemini streaming"
        : `Gemini ${liveSpentThisMinute()}/${livePlan().perMinute} per min`;
}

// With Gemini off, everything depends on the browser's own translator.
function checkGeminiOff() {
  if (!liveOn || livePlanKey !== "off") return;
  if (liveLocal) {
    if (liveHintAction === "gemini-on") setLiveHint("");
    // Translate anything that was said while the translator was still loading.
    liveSegments.filter((seg) => !seg.dst && !seg.draft && !seg.mine).forEach((seg) => {
      const words = seg.src;
      translateKeepingTerms(liveLocal, words).then((out) => {
        if (!seg.dst && out && seg.src === words) {
          seg.draft = out;
          finishWithoutGemini(seg);
          scrollLiveFeed();
        }
      }).catch(() => {});
    });
    return;
  }
  setLiveHint(
    liveLocalState === "loading"
      ? "Gemini is off and the on-device translator is still getting ready (a one-time download). Translations start when it finishes. Tap here to use Gemini meanwhile."
      : "Gemini is off, and this browser has no on-device translator for these languages (it needs Chrome on a computer). Tap here to switch Gemini back on.",
    true,
    "gemini-on"
  );
}

function liveSpend() {
  liveSpent.push(Date.now());
  updateLiveMeter();
}

function updatePlanButton() {
  if (geminiUse === "never") livePlanKey = "off"; // Settings say no Gemini at all
  $("livePlanBtn").textContent = `Gemini: ${livePlan().label}`;
  updateLiveMeter();
}

// Which engine the current settings call for.
function wantedEngine() {
  if (livePlanKey === "stream") return "stream";
  return wantsClipEngine() ? "chunks" : "speech";
}

function wantsClipEngine() {
  // The browser's own recogniser only hears the microphone.
  return twoWayActive() || liveSource !== "mic" || !(SpeechRecognition && !liveSpeechBroken);
}

function updateSourceButton() {
  const btn = $("liveSourceBtn");
  btn.classList.toggle("hidden", !CAN_SHARE_AUDIO);
  btn.textContent =
    liveSource === "call" ? "Sound: Call audio" : liveSource === "both" ? "Sound: Mic + call" : "Sound: Mic";
}

function endCallShare() {
  if (!liveCallStream) return;
  liveCallStream.getTracks().forEach((t) => t.stop());
  liveCallStream = null;
}

// Mic -> Call audio -> Mic + call -> Mic
async function cycleSource() {
  const next = liveSource === "mic" ? "call" : liveSource === "call" ? "both" : "mic";
  if (next !== "mic" && livePlanKey === "off" && !whisperOn) {
    toast("Call audio needs Gemini, or the speech model from Profile › Offline packs.");
    return;
  }
  if (next !== "mic" && !liveCallStream) {
    let shared;
    try {
      shared = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 1 }, // browsers insist on video; only the sound is used
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
    } catch {
      toast("Sharing was cancelled");
      return;
    }
    if (!shared.getAudioTracks().length) {
      shared.getTracks().forEach((t) => t.stop());
      setLiveHint(
        "No sound was shared. Tap Sound again, choose the Chrome tab with your call or video, and switch on \u201cAlso share tab audio\u201d.",
        false,
        "share-help"
      );
      return;
    }
    liveCallStream = shared;
    shared.getAudioTracks()[0].addEventListener("ended", () => {
      // the user pressed the browser's "Stop sharing"
      if (liveCallStream !== shared) return;
      liveCallStream = null;
      shared.getTracks().forEach((t) => t.stop());
      if (liveSource !== "mic") {
        liveSource = "mic";
        updateSourceButton();
        toast("Sharing ended. Listening to the microphone again.");
        restartLiveEngine();
      }
    });
    if (liveHintAction === "share-help") setLiveHint("");
  }
  liveSource = next;
  if (next === "mic") endCallShare();
  updateSourceButton();
  toast(
    next === "call"
      ? "Translating the shared sound"
      : next === "both"
        ? "Translating the shared sound and your microphone"
        : "Translating the microphone"
  );
  restartLiveEngine();
}

// ---- Speakers ----------------------------------------------------------

// Pitch of a short piece of sound, in Hz, or 0 when it is not a clear voice.
function estimatePitch(samples, sampleRate) {
  const step = Math.max(1, Math.round(sampleRate / 12000));
  const n = Math.floor(samples.length / step);
  if (n < 200) return 0;
  const x = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += samples[i * step + k];
    x[i] = sum / step;
    mean += x[i];
  }
  mean /= n;
  for (let i = 0; i < n; i++) x[i] -= mean;
  const rate = sampleRate / step;
  const minLag = Math.max(2, Math.floor(rate / 350));
  const maxLag = Math.min(n - 64, Math.ceil(rate / 75));
  const scores = [];
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let i = 0; i + lag < n; i++) {
      ab += x[i] * x[i + lag];
      aa += x[i] * x[i];
      bb += x[i + lag] * x[i + lag];
    }
    const score = aa && bb ? ab / Math.sqrt(aa * bb) : 0;
    scores.push(score);
    if (score > best) best = score;
  }
  if (best < 0.6) return 0;
  // the shortest period that fits nearly as well: avoids answering an octave low
  for (let k = 1; k < scores.length - 1; k++) {
    if (scores[k] >= best * 0.93 && scores[k] >= scores[k - 1] && scores[k] >= scores[k + 1]) {
      return rate / (minLag + k);
    }
  }
  return 0;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function youSpeaker() {
  let you = liveSpeakers.find((sp) => sp.you);
  if (!you) {
    you = { id: ++liveSpeakerSeq, name: "You", you: true, pitch: 0, n: 0 };
    liveSpeakers.push(you);
  }
  return you;
}

function speakerForPitch(hz) {
  if (!hz) return null;
  const voices = liveSpeakers.filter((sp) => !sp.you);
  let best = null;
  let bestGap = Infinity;
  voices.forEach((sp) => {
    const gap = Math.abs(Math.log2(hz / sp.pitch));
    if (gap < bestGap) {
      best = sp;
      bestGap = gap;
    }
  });
  // within about three semitones it is the same voice; six voices at most
  if (best && (bestGap <= 0.26 || voices.length >= 6)) {
    const weight = Math.min(best.n, 8);
    best.pitch = 2 ** ((Math.log2(best.pitch) * weight + Math.log2(hz)) / (weight + 1));
    best.n += 1;
    return best;
  }
  const created = { id: ++liveSpeakerSeq, name: `Speaker ${voices.length + 1}`, you: false, pitch: hz, n: 1 };
  liveSpeakers.push(created);
  return created;
}

function speakersInUse() {
  return new Set(liveSegments.filter((seg) => seg.speaker).map((seg) => seg.speaker.id)).size;
}

function refreshSpeakerChips() {
  // names appear once a second voice has been heard
  $("liveFeed").classList.toggle("show-speakers", speakersInUse() >= 2);
  liveSegments.forEach((seg) => {
    if (!seg.speaker) {
      seg.whoEl.classList.add("hidden");
      return;
    }
    seg.whoEl.classList.remove("hidden");
    seg.whoEl.textContent = seg.speaker.name;
    seg.whoEl.dataset.tone = String((liveSpeakers.indexOf(seg.speaker) % 6) + 1);
  });
}

function renameSpeaker(speaker, chip) {
  const input = document.createElement("input");
  input.className = "live-who-input";
  input.value = speaker.name;
  input.maxLength = 24;
  input.setAttribute("aria-label", "Name for this speaker");
  chip.replaceWith(input);
  input.focus();
  input.select();
  let closed = false;
  const close = (save) => {
    if (closed) return;
    closed = true;
    const name = input.value.trim();
    if (save && name) speaker.name = name;
    input.replaceWith(chip);
    refreshSpeakerChips();
  };
  input.onclick = (e) => e.stopPropagation();
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Enter") close(true);
    if (e.key === "Escape") close(false);
  };
  input.onblur = () => close(true);
}

// Who a line belongs to, for the transcript and the summary.
function segWho(seg) {
  if (seg.speaker && speakersInUse() >= 2) return seg.speaker.name;
  return seg.mine ? "Me" : "";
}

function restartLiveEngine() {
  if (!liveOn || livePaused || liveSpeakingReply) return;
  stopLiveEngines();
  setLiveNow("Waiting for speech…", "");
  setLiveStatus("Starting…", "on");
  startLiveEngine();
}

function setPlan(key) {
  if (geminiUse === "never" && key !== "off") {
    toast("Gemini is switched off in Settings (Gemini use: Never).");
    return;
  }
  livePlanKey = key;
  livePlanChosen = true;
  try { localStorage.setItem("tr_live_plan", livePlanKey); } catch {}
  updatePlanButton();
  updateTwoWayButton();
  if (key === "off" && liveSource !== "mic" && !whisperOn) {
    liveSource = "mic"; // shared sound can only be heard through Gemini
    endCallShare();
    updateSourceButton();
    toast("Call audio needs Gemini. Listening to the microphone instead.");
  }
  if (key === "off") {
    // Nothing more goes to Gemini: what the device translated is the translation.
    clearTimeout(liveBackoffTimer);
    livePending.forEach((seg) => finishWithoutGemini(seg));
    livePending = [];
    setLiveGuess("");
    checkGeminiOff();
  } else {
    if (liveHintAction === "gemini-on") setLiveHint("");
    pumpLive();
  }
  if (liveOn && !livePaused && liveEngine !== wantedEngine()) restartLiveEngine();
}

function updateTwoWayButton() {
  const on = twoWayActive();
  $("liveTwoWayBtn").textContent = on ? "Two-way: On" : "Two-way: Off";
  $("liveTwoWayBtn").classList.toggle("off", !on);
  $("liveSwap").classList.toggle("hidden", on); // nothing to swap when it listens for both
  updateLiveLangs();
}

function toggleTwoWay() {
  if (!liveTwoWay && livePlanKey === "off" && !whisperOn) {
    toast("Two-way needs Gemini. Tap the Gemini button to switch it on.");
    return;
  }
  if (liveTwoWay && livePlanKey === "off" && !whisperOn) {
    toast("Two-way is waiting for Gemini. Tap the Gemini button to switch it on.");
    return;
  }
  liveTwoWay = !liveTwoWay;
  try { localStorage.setItem("tr_live_twoway", String(liveTwoWay)); } catch {}
  updateTwoWayButton();
  toast(liveTwoWay ? `Two-way: speak ${src.name} or ${dst.name}` : `One-way: listening for ${src.name} only`);
  if (liveEngine !== wantedEngine() || liveEngine === "stream") restartLiveEngine();
  else if (liveOn && !livePaused) setLiveStatus(listeningText(), "on");
}

function cyclePlan() {
  const order = ["off", "saver", "balanced", "fast", "stream"];
  setPlan(order[(order.indexOf(livePlanKey) + 1) % order.length]);
  toast(
    livePlanKey === "off"
      ? "Gemini off: translation runs on this device only, with no limit"
      : livePlanKey === "saver"
        ? "Saver: at most 6 Gemini requests a minute"
        : livePlanKey === "balanced"
          ? "Balanced: at most 12 Gemini requests a minute"
          : livePlanKey === "stream"
            ? "Stream: Gemini translates continuously, as people speak"
            : "Fast: up to 60 a minute, for a key with billing on"
  );
}

// A line has its final translation: save it, show it in the floating window, say it.
function lineDone(seg) {
  queueSessionSave();
  renderFloat();
  if (liveSpeakOn) speakLine(seg);
}

function finishWithoutGemini(seg) {
  if (seg.dst) return;
  seg.dstEl.classList.remove("pending", "draft");
  if (seg.draft) {
    seg.dst = seg.draft;
    seg.dstEl.textContent = seg.draft;
    lineDone(seg);
  } else if (!liveLocal && liveLocalState === "loading") {
    seg.dstEl.textContent = "…";
    seg.dstEl.classList.add("pending"); // translated as soon as the on-device translator is ready
  } else if (!liveLocal) {
    seg.dstEl.textContent = "(no on-device translator here)";
    seg.dstEl.classList.add("failed");
  }
}

// While the browser is still asking for microphone permission nothing can be
// heard, so the watchdog must not count that time.
function watchMicPermission() {
  try {
    navigator.permissions.query({ name: "microphone" }).then((status) => {
      liveMicPermission = status.state;
      status.onchange = () => {
        liveMicPermission = status.state;
        if (status.state === "granted") liveEngineStartedAt = Date.now();
      };
    }).catch(() => {});
  } catch {
    /* Permissions API not available: fall back to the longer wait below */
  }
}
// clip engine
let liveStream = null;
let liveChunkRecorder = null;
let liveChunkTimer = null;
let liveAudioCtx = null;
let liveLevelTimer = null;
let liveChunkPeak = 0;
// Recorded phrases wait here for their turn with Gemini, so recording never
// stops to wait for a translation and nothing is lost when people talk non-stop.
const LIVE_MAX_WAITING_CLIPS = 6;
let liveClipQueue = [];
let liveClipsInFlight = 0;
let liveClipTimer = null;
let liveClipsSkipped = 0;

function setLiveStatus(text, state) {
  $("liveStatusText").textContent = text;
  $("liveStatus").dataset.state = state || "on";
}

function updateLiveLangs() {
  $("liveLangs").textContent = twoWayActive() ? `${src.name} ⇄ ${dst.name}` : `${src.name} → ${dst.name}`;
}

function listeningText() {
  if (liveEngine === "stream") {
    return twoWayActive() ? `Streaming ${src.name} ⇄ ${dst.name}` : `Streaming into ${dst.name}`;
  }
  const where = liveSource === "call" && liveCallStream ? " in the shared sound" : liveSource === "both" && liveCallStream ? " (mic + shared sound)" : "";
  if (liveEngine === "chunks" && twoWayActive()) return `Listening for ${src.name} or ${dst.name}${where}`;
  return liveEngine === "chunks" ? `Listening for ${src.name}${where || " (AI Audio)"}` : `Listening for ${src.name}`;
}

let liveHintAction = "";
function setLiveHint(text, clickable, action) {
  const hint = $("liveHint");
  hint.textContent = text || "";
  hint.classList.toggle("hidden", !text);
  hint.disabled = !clickable;
  liveHintAction = text ? action || "ai-audio" : "";
}

function liveWatchdog() {
  if (!liveOn || livePaused || liveSpeakingReply || !liveEngineStartedAt) return;
  const waited = Date.now() - liveEngineStartedAt;

  if (liveEngine === "speech") {
    const deadAfter = liveMicPermission === "granted" ? LIVE_DEAD_AFTER : LIVE_DEAD_AFTER * 3;
    if (liveMicPermission === "prompt" || liveMicPermission === "denied") return; // waiting on the permission prompt
    if (!liveAudioStarted && liveResultCount === 0 && waited > deadAfter && livePlanKey !== "off") {
      // The browser has a speech API but it never opened the microphone (common outside Chrome).
      switchLiveToChunks();
      return;
    }
    if (liveResultCount === 0 && waited > LIVE_HINT_AFTER && liveHintAction !== "gemini-on") {
      if (livePlanKey === "off") {
        setLiveHint(`Nothing heard yet. Make sure ${src.name} is the language being spoken (Swap languages changes it) and the microphone is allowed.`, false);
      } else {
        setLiveHint(`Nothing heard yet. Make sure ${src.name} is the language being spoken (Swap languages changes it). Still nothing? Tap here to listen with AI Audio instead.`, true);
      }
    }
  } else if (liveEngine === "chunks" && liveAudioCtx && liveLevelsOk && waited > LIVE_HINT_AFTER && liveLoudest < LIVE_SILENCE_LEVEL) {
    setLiveHint("The microphone is silent. Check that the right microphone is selected and not muted (the icon in the address bar), then Pause and Resume.", false);
  }
}

function setLiveBadge(text) {
  $("liveBadge").textContent = text;
  $("liveBadge").classList.toggle("hidden", !text);
}

// Chinese, Japanese, Korean and Thai pack far more meaning into each character,
// so the "enough has been said" thresholds are scaled down for them.
function liveScale(n) {
  return ["han", "kana", "hangul", "thai"].includes(src.script) ? Math.max(2, Math.round(n / 3)) : n;
}

// ---- Instant drafts from the browser's own translator ---------------------
async function setupLiveLocal() {
  const key = `${src.code}>${dst.code}`;
  if (liveLocal && liveLocalKey === key) return;
  const gen = ++liveLocalGen;
  if (liveLocal) {
    try { liveLocal.destroy(); } catch {}
  }
  liveLocal = null;
  liveLocalKey = "";
  setLiveBadge("");
  if (!livePlanChosen) {
    livePlanKey = "balanced"; // without instant drafts, Gemini is the only translation: go a bit faster
    updatePlanButton();
  }
  if (!("Translator" in self)) {
    liveLocalState = "unavailable";
    checkGeminiOff();
    return;
  }
  liveLocalState = "loading";
  checkGeminiOff();

  const options = {
    sourceLanguage: LIVE_LOCAL_CODES[src.code],
    targetLanguage: LIVE_LOCAL_CODES[dst.code]
  };
  try {
    const availability = await self.Translator.availability(options);
    if (gen !== liveLocalGen) return;
    if (availability === "unavailable") {
      liveLocalState = "unavailable";
      checkGeminiOff();
      return;
    }
    if (availability !== "available") setLiveBadge("Getting instant translation…");
    const translator = await self.Translator.create({
      ...options,
      monitor(m) {
        m.addEventListener("downloadprogress", (e) => {
          if (gen === liveLocalGen && e.loaded < 1) {
            setLiveBadge(`Getting instant translation ${Math.round((e.loaded || 0) * 100)}%`);
          }
        });
      }
    });
    if (gen !== liveLocalGen) {
      try { translator.destroy(); } catch {}
      return;
    }
    liveLocal = translator;
    liveLocalKey = key;
    liveLocalState = "ready";
    setLiveBadge("Instant");
    if (!livePlanChosen) {
      livePlanKey = liveTwoWay ? "balanced" : "saver"; // one-way has free instant drafts, so Gemini can go slowly
      updatePlanButton();
    }
    checkGeminiOff();
  } catch {
    if (gen === liveLocalGen) {
      setLiveBadge("");
      liveLocalState = "unavailable";
    }
  }
  if (gen === liveLocalGen) checkGeminiOff();
}

// Translate the words heard so far, again and again as the sentence grows.
function queueLiveDraft(text) {
  if (!liveLocal) return;
  liveLocalNext = text;
  if (!liveLocalBusy) runLiveDraft();
}

async function runLiveDraft() {
  liveLocalBusy = true;
  while (liveLocalNext !== null && liveLocal) {
    const text = liveLocalNext;
    liveLocalNext = null;
    const phrase = liveProvSeq;
    try {
      const out = text.trim() ? await translateKeepingTerms(liveLocal, text) : "";
      if (phrase === liveProvSeq && liveInterim.trim()) $("liveNowDst").textContent = out;
    } catch {
      /* keep the last draft */
    }
  }
  liveLocalBusy = false;
}

function scrollLiveFeed() {
  const feed = $("liveFeed");
  feed.scrollTop = feed.scrollHeight;
}

function setLiveGuess(text) {
  $("liveGuessText").textContent = text || "";
  $("liveNowGuess").classList.toggle("hidden", !text);
}

function setLiveNow(srcText, dstText) {
  $("liveNowSrc").textContent = srcText;
  $("liveNowDst").textContent = dstText || "";
  setLiveGuess("");
  renderFloat();
}

// Ask Gemini where the unfinished sentence is probably heading. The answer is
// shown as a labelled guess, separate from the translation of what was said.
function maybePredict() {
  if (!livePredictOn || !liveOn || livePaused || liveEngine !== "speech") return;
  const heard = liveInterim.trim();
  if (heard.length < liveScale(LIVE_PREDICT_MIN) || livePredictBusy) return;
  const now = Date.now();
  if (now - livePredictAt < LIVE_PREDICT_GAP) return;
  if (Math.abs(heard.length - livePredictLen) < liveScale(8)) return;
  if (now < livePredictBackoffUntil || now < liveBackoffUntil) return;
  if (!liveCanSpend(0.5)) return; // never use more than half the allowance on guesses

  const phrase = liveProvSeq;
  livePredictBusy = true;
  livePredictAt = now;
  livePredictLen = heard.length;
  liveSpend();
  const last = liveSegments[liveSegments.length - 1];
  callTranslateApi({
    mode: "predict",
    text: heard.slice(0, 2000),
    from: src.code,
    to: dst.code,
    tone,
    topic: liveTopic,
    context: last ? last.src.slice(-300) : ""
  })
    .then((data) => {
      if (phrase !== liveProvSeq || !liveInterim.trim() || !livePredictOn) return; // the sentence already ended
      if (!liveLocal && data.so_far) $("liveNowDst").textContent = data.so_far;
      setLiveGuess(data.next || "");
    })
    .catch((err) => {
      if (err && err.status === 429) {
        livePredictBackoffUntil = Date.now() + LIVE_BACKOFF_MS * 2;
        setLiveGuess("");
      }
    })
    .finally(() => {
      livePredictBusy = false;
    });
}

// ---- Suggested replies ------------------------------------------------------
function scheduleReplies() {
  clearTimeout(liveReplyTimer);
  if (livePlanKey !== "fast" || !liveOn) return; // automatic suggestions only when quota is plentiful
  liveReplyTimer = setTimeout(() => requestReplies(false), LIVE_REPLY_WAIT);
}

function requestReplies(manual) {
  if (!liveOn || liveReplyBusy || liveSpeakingReply) return;
  if (livePlanKey === "off") {
    if (manual) toast("Suggest reply needs Gemini. Tap the Gemini button to switch it on.");
    return;
  }
  if (!manual && (livePaused || liveInterim.trim())) return; // they are still talking: wait for the next pause
  const now = Date.now();
  if (now < liveReplyBackoffUntil || now < liveBackoffUntil) {
    if (manual) toast("Gemini's limit was just hit. Try again in a moment.");
    return;
  }
  if (!manual && !liveCanSpend(0.7)) return;

  const said = liveSegments.filter((seg) => !seg.waiting);
  const recent = (twoWayActive() ? said : said.filter((seg) => seg.from === src.code)).slice(-4);
  if (!recent.length || (!manual && recent[recent.length - 1].mine)) {
    if (manual) toast("Nothing to reply to yet");
    return;
  }
  const convo = recent.map((seg) => `${seg.mine ? "Me" : "Them"}: ${seg.src}`).join("\n").slice(-1500);

  const seq = ++liveReplySeq;
  const spokenLang = src;
  liveReplyBusy = true;
  liveSpend();
  $("liveReplies").classList.remove("hidden");
  $("liveReplies").classList.add("loading");
  $("liveRepliesBtn").disabled = true;
  callTranslateApi({ mode: "replies", text: convo, from: src.code, to: dst.code, tone, topic: liveTopic })
    .then((data) => {
      if (seq !== liveReplySeq || !liveOn) return;
      renderReplies(Array.isArray(data.replies) ? data.replies : [], spokenLang);
    })
    .catch((err) => {
      if (err && err.status === 429) {
        liveReplyBackoffUntil = Date.now() + LIVE_BACKOFF_MS * 2;
        if (manual) toast("Gemini's limit was hit. Try again in a moment.");
      } else if (manual) {
        toast("Could not get suggestions. Try again.");
      }
    })
    .finally(() => {
      liveReplyBusy = false;
      $("liveRepliesBtn").disabled = false;
      $("liveReplies").classList.remove("loading");
      if (!$("liveReplyList").children.length) $("liveReplies").classList.add("hidden");
    });
}

function renderReplies(replies, spokenLang) {
  const list = $("liveReplyList");
  list.textContent = "";
  replies.slice(0, 3).forEach((reply) => {
    const say = String((reply && reply.say) || "").trim();
    if (!say) return;
    const meaning = String(reply.meaning || "").trim();
    const romanization = String(reply.romanization || "").trim();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "live-reply";
    const sayEl = document.createElement("span");
    sayEl.className = "live-reply-say";
    sayEl.textContent = say;
    btn.append(sayEl);
    if (romanization) {
      const romEl = document.createElement("span");
      romEl.className = "live-reply-rom";
      romEl.textContent = romanization;
      btn.append(romEl);
    }
    if (meaning) {
      const meanEl = document.createElement("span");
      meanEl.className = "live-reply-mean";
      meanEl.textContent = meaning;
      btn.append(meanEl);
    }
    btn.onclick = () => useReply(say, meaning, spokenLang, btn);
    list.append(btn);
  });
  $("liveReplies").classList.toggle("hidden", !list.children.length);
}

// Say something out loud. Listening stops while the device talks, or it would
// hear and transcribe its own voice.
function speakAloud(text, langObj, statusText) {
  const canSpeak = "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
  if (!canSpeak || liveSpeakingReply || !text) return;
  liveSpeakingReply = true;
  if (liveOn && !livePaused) stopLiveEngines();
  setLiveStatus(statusText, "paused");
  let done = false;
  const resume = () => {
    if (done) return;
    done = true;
    liveSpeakingReply = false;
    if (liveOn && !livePaused) {
      setLiveNow("Waiting for speech…", "");
      setLiveStatus("Starting…", "on");
      startLiveEngine();
    }
  };
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).slice(0, 600));
    u.lang = langObj.speech;
    u.onend = resume;
    u.onerror = resume;
    window.speechSynthesis.speak(u);
    setTimeout(resume, 15000); // never stay deaf if the voice fails silently
  } catch {
    resume();
  }
}

// Tapping a suggestion says it out loud in their language and logs it as yours.
function useReply(say, meaning, spokenLang, btn) {
  if (liveSpeakingReply) return;
  addLiveSegment(say, meaning || say, true);
  btn.classList.add("used");
  speakAloud(say, spokenLang, "Speaking your reply…");
}

// Tapping a line in the feed plays its translation, so the other person can hear it.
function speakSegment(seg) {
  if (seg.waiting) return;
  const words = seg.dst || seg.draft;
  const lang = byCodeOrNull(seg.to);
  if (words && lang) speakAloud(words, lang, "Speaking the translation…");
}

function byCodeOrNull(code) {
  return LANGUAGES.find((l) => l.code === code) || null;
}

function updatePredictButton() {
  $("livePredict").textContent = livePredictOn ? "Predict: On" : "Predict: Off";
  $("livePredict").classList.toggle("off", !livePredictOn);
}

function togglePredict() {
  if (!livePredictOn && livePlanKey === "off") {
    toast("Predict needs Gemini. Tap the Gemini button to switch it on.");
    return;
  }
  livePredictOn = !livePredictOn;
  try { localStorage.setItem("tr_live_predict", String(livePredictOn)); } catch {}
  if (!livePredictOn) setLiveGuess("");
  livePredictLen = 0;
  updatePredictButton();
}

function addLiveSegment(text, knownTranslation, mine, waitingClip) {
  const clean = waitingClip ? "Listening to this part…" : String(text || "").trim();
  if (!clean) return null;

  const el = document.createElement("div");
  el.className = mine ? "live-seg mine" : "live-seg";
  const dstEl = document.createElement("div");
  dstEl.className = "live-seg-dst pending";
  dstEl.textContent = "…";
  const srcEl = document.createElement("div");
  srcEl.className = "live-seg-src";
  srcEl.textContent = clean;
  dstEl.dir = "auto"; // right-to-left languages such as Arabic line up correctly
  srcEl.dir = "auto";
  const whoEl = document.createElement("button");
  whoEl.type = "button";
  whoEl.className = "live-seg-who hidden";
  whoEl.title = "Rename this speaker";
  el.append(whoEl, dstEl, srcEl);
  $("liveFeed").append(el);
  $("liveEmpty").classList.add("hidden");

  const seg = { id: ++liveSegId, src: clean, dst: "", from: src.code, to: dst.code, el, dstEl, srcEl, whoEl, speaker: null, mine: Boolean(mine), waiting: Boolean(waitingClip) };
  liveSegments.push(seg);
  el.onclick = () => speakSegment(seg);
  whoEl.onclick = (e) => {
    e.stopPropagation();
    if (seg.speaker) renameSpeaker(seg.speaker, whoEl);
  };
  if (waitingClip) {
    el.classList.add("waiting");
    scrollLiveFeed();
    return seg; // filled in when Gemini answers
  }
  if (!mine) scheduleReplies();

  if (knownTranslation) {
    seg.dst = knownTranslation;
    dstEl.textContent = knownTranslation;
    dstEl.classList.remove("pending");
    seg.spoken = true; // a reply the user tapped, or a streamed line: already said aloud
    lineDone(seg);
  } else {
    if (liveLocal) {
      translateKeepingTerms(liveLocal, clean).then((out) => {
        if (!seg.dst && out && seg.src === clean) {
          seg.draft = out;
          dstEl.textContent = out;
          dstEl.classList.remove("pending", "failed");
          dstEl.classList.add("draft");
          if (livePlanKey === "off") finishWithoutGemini(seg);
          scrollLiveFeed();
        }
      }).catch(() => {
        if (livePlanKey === "off") finishWithoutGemini(seg);
      });
    } else if (livePlanKey === "off") {
      finishWithoutGemini(seg);
    }
    if (livePlanKey !== "off") {
      const remembered = cacheGet(liveCacheKey(seg));
      if (remembered) {
        applyLiveResult(seg, remembered.t, remembered.h); // said before: no new request
      } else {
        livePending.push(seg);
        pumpLive();
      }
    }
  }
  scrollLiveFeed();
  return seg;
}

function removeLiveSegment(seg) {
  seg.el.remove();
  liveSegments = liveSegments.filter((other) => other !== seg);
  if (!liveSegments.length) $("liveEmpty").classList.remove("hidden");
  if (seg.speaker) refreshSpeakerChips();
}

// Send the waiting phrases to Gemini together: one request for several phrases.
function pumpLive() {
  clearTimeout(liveBackoffTimer);
  if (!livePending.length || liveInFlight) return;
  const now = Date.now();
  const waits = [liveBackoffUntil - now, liveLastBatchAt + livePlan().batchEvery - now];
  if (!liveCanSpend() && liveSpent.length) waits.push(liveSpent[0] + 60000 - now);
  const wait = Math.max(...waits);
  if (wait > 0) {
    liveBackoffTimer = setTimeout(pumpLive, wait + 40);
    return;
  }

  const first = livePending[0];
  const batch = livePending.filter((seg) => seg.from === first.from && seg.to === first.to).slice(0, 8);
  livePending = livePending.filter((seg) => !batch.includes(seg));
  translateLiveBatch(batch);
}

function liveCacheKey(seg) {
  return cacheKey("live", seg.from, seg.to, seg.src, liveTopic);
}

// Gemini's answer for one line (fresh, or remembered from an earlier time it was said).
function applyLiveResult(seg, translation, heard) {
  if (heard && heard !== seg.src) {
    // Gemini worked out what was really said: show the corrected words.
    seg.src = heard;
    seg.srcEl.textContent = heard;
    seg.srcEl.classList.add("fixed");
  }
  seg.dst = translation;
  seg.dstEl.textContent = translation || seg.draft || "(no translation)";
  seg.dstEl.classList.remove("pending", "failed");
  if (translation) seg.dstEl.classList.remove("draft");
  if (seg.dst || seg.draft) lineDone(seg);
}

function translateLiveBatch(batch) {
  liveInFlight = 1;
  liveLastBatchAt = Date.now();
  liveSpend();
  const index = liveSegments.indexOf(batch[0]);
  const previous = index > 0 ? liveSegments[index - 1] : null;

  callTranslateApi({
    mode: "live",
    texts: batch.map((seg) => seg.src.slice(0, 1000)),
    from: batch[0].from,
    to: batch[0].to,
    tone,
    topic: liveTopic,
    context: previous && previous.from === batch[0].from ? previous.src.slice(-300) : ""
  })
    .then((data) => {
      const items = Array.isArray(data.items) ? data.items : [];
      batch.forEach((seg, n) => {
        const item = items[n] || {};
        const translation = String(item.translation || "").trim();
        const heard = String(item.heard || "").trim();
        if (translation) cachePut(liveCacheKey(seg), { t: translation, h: heard });
        applyLiveResult(seg, translation, heard);
      });
      if (liveOn && !livePaused && Date.now() >= liveBackoffUntil) {
        setLiveStatus(listeningText(), "on");
      }
    })
    .catch((err) => {
      if (err && err.status === 429) {
        // Out of quota for the moment: keep the words, try again shortly.
        liveBackoffUntil = Date.now() + LIVE_BACKOFF_MS;
        livePending.push(...batch);
        livePending.sort((a, b) => a.id - b.id); // keep phrases in spoken order
        setLiveStatus(
          liveLocal
            ? "Gemini limit reached. Instant translation continues; polishing resumes shortly."
            : "Translation limit reached. Still listening; translations resume shortly.",
          "warn"
        );
        return;
      }
      batch.forEach((seg) => {
        if (seg.draft) return; // keep the instant translation on screen
        seg.dstEl.textContent = (err && err.message) || "Translation failed";
        seg.dstEl.classList.remove("pending");
        seg.dstEl.classList.add("failed");
      });
    })
    .finally(() => {
      liveInFlight = 0;
      scrollLiveFeed();
      pumpLive();
    });
}

// A long sentence with no pause would show nothing until it ends, so translate
// what has been heard so far and show it in the "now" line.
function maybeTranslateInterim() {
  if (!liveOn || livePaused || liveEngine !== "speech") return;
  if (liveLocal) return; // the on-device translator already covers this, instantly
  if (livePredictOn && Date.now() >= livePredictBackoffUntil) return; // Predict returns the translation so far too
  const heard = liveInterim.trim();
  if (heard.length < liveScale(LIVE_PROVISIONAL_MIN)) return;
  if (Date.now() - liveProvAt < Math.max(LIVE_PROVISIONAL_GAP, livePlan().batchEvery / 2)) return;
  if (heard.length - liveProvLen < liveScale(12)) return;
  if (liveInFlight || livePending.length || Date.now() < liveBackoffUntil) return;
  if (!liveCanSpend(0.5)) return;

  const seq = ++liveProvSeq;
  liveProvAt = Date.now();
  liveProvLen = heard.length;
  liveSpend();
  const last = liveSegments[liveSegments.length - 1];
  callTranslateApi({
    mode: "live",
    text: heard.slice(0, 2000),
    from: src.code,
    to: dst.code,
    tone,
    context: last ? last.src.slice(-300) : ""
  })
    .then((data) => {
      if (seq === liveProvSeq && liveInterim.trim()) {
        $("liveNowDst").textContent = data.translation || "";
      }
    })
    .catch((err) => {
      if (err && err.status === 429) liveBackoffUntil = Date.now() + LIVE_BACKOFF_MS;
    });
}

// ---- Engine 1: the browser's live speech recognition (Chrome) -------------
function startLiveSpeech() {
  liveEngine = "speech";
  liveQuickStops = 0;
  liveEngineStartedAt = Date.now();
  liveAudioStarted = false;
  liveResultCount = 0;
  if (liveHintAction !== "gemini-on") setLiveHint("");
  const rec = new SpeechRecognition();
  liveRec = rec;
  rec.lang = src.speech;
  useLocalSpeech(rec, src.speech);
  rec.continuous = true;
  rec.interimResults = true;

  rec.onstart = () => {
    liveRecStartedAt = Date.now();
    if (liveOn && !livePaused && Date.now() >= liveBackoffUntil) {
      setLiveStatus(listeningText(), "on");
    }
  };

  rec.onaudiostart = () => {
    if (rec === liveRec) liveAudioStarted = true;
  };

  rec.onspeechstart = () => {
    if (rec === liveRec && !liveInterim) $("liveNowSrc").textContent = "Hearing you…";
  };

  rec.onresult = (event) => {
    if (rec !== liveRec) return;
    liveQuickStops = 0;
    liveResultCount += 1;
    liveAudioStarted = true;
    if (liveResultCount === 1 && liveHintAction !== "gemini-on") setLiveHint("");
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const piece = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        liveProvSeq += 1; // drop any early translation of this phrase
        liveProvLen = 0;
        livePredictLen = 0;
        setLiveGuess("");
        addLiveSegment(piece);
      } else {
        interim += piece;
      }
    }
    liveInterim = interim;
    if (interim) {
      $("liveNowSrc").textContent = interim;
      queueLiveDraft(interim);
      maybePredict();
    } else {
      setLiveNow("Listening…", "");
    }
  };

  rec.onerror = (event) => {
    if (rec !== liveRec) return;
    const error = event.error;
    if (error === "no-speech" || error === "aborted") return;
    if (error === "not-allowed") {
      stopLiveEngines();
      livePaused = true;
      $("livePause").textContent = "Resume";
      setLiveStatus("Microphone is blocked. Allow the mic for this site, then tap Resume.", "warn");
      return;
    }
    if (error === "audio-capture") {
      stopLiveEngines();
      livePaused = true;
      $("livePause").textContent = "Resume";
      setLiveStatus("No microphone was found.", "warn");
      return;
    }
    if (error === "language-not-supported" && SPEECH_ALT[rec.lang]) {
      rec.lang = SPEECH_ALT[rec.lang]; // try the browser's other code for this language; onend restarts it
      return;
    }
    // network, service-not-allowed, language-not-supported: no live speech here
    switchLiveToChunks();
  };

  rec.onend = () => {
    if (rec !== liveRec || !liveOn || livePaused) return;
    // Chrome stops after a few seconds of silence: start again straight away.
    liveQuickStops = Date.now() - liveRecStartedAt < 1500 ? liveQuickStops + 1 : 0;
    if (liveQuickStops >= 3) {
      switchLiveToChunks();
      return;
    }
    liveRecStartedAt = Date.now();
    try {
      rec.start();
    } catch {
      setTimeout(() => {
        if (rec === liveRec && liveOn && !livePaused) {
          try { rec.start(); } catch {}
        }
      }, 200);
    }
  };

  liveRecStartedAt = Date.now();
  try {
    rec.start();
  } catch {
    switchLiveToChunks();
  }
}

function switchLiveToChunks() {
  liveSpeechBroken = true;
  stopLiveEngines();
  if (liveOn && !livePaused) startLiveEngine();
}

// ---- Engine 2: short clips sent to Gemini (any browser) -------------------
let liveMixNode = null;            // every sound source, joined (what the stream engine listens to)
let liveLinePitches = [];          // voice pitch readings for the line being streamed

// Opens the chosen sound sources and starts measuring loudness. Returns false if
// it could not (or if Live was stopped meanwhile).
async function openLiveInputs(engine) {
  if (liveHintAction !== "gemini-on" && liveHintAction !== "share-help" && liveHintAction !== "stream-off") setLiveHint("");
  const useCall = liveSource !== "mic" && Boolean(liveCallStream);
  const useMic = liveSource !== "call" || !useCall;
  setLiveStatus(useMic ? "Starting microphone…" : "Starting…", "on");
  if (useMic) {
    try {
      liveMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      livePaused = true;
      $("livePause").textContent = "Resume";
      setLiveStatus("Microphone is blocked or unavailable. Allow the mic, then tap Resume.", "warn");
      return false;
    }
  }
  if (!liveOn || livePaused || liveEngine !== engine) {
    if (liveMicStream) liveMicStream.getTracks().forEach((t) => t.stop());
    liveMicStream = null;
    return false;
  }
  const callAudio = useCall ? new MediaStream(liveCallStream.getAudioTracks()) : null;
  liveStream = useMic ? liveMicStream : callAudio;

  // Measure loudness (so silent clips are not sent) and, with two sources, mix them.
  liveTaps = [];
  liveLoudTap = null;
  liveMixNode = null;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    liveAudioCtx = new AudioCtx();
    const ctx = liveAudioCtx;
    const joined = ctx.createGain();
    const tap = (stream, kind) => {
      const node = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      node.connect(analyser);
      node.connect(joined);
      liveTaps.push({ kind, analyser, samples: new Float32Array(analyser.fftSize), level: 0 });
      return node;
    };
    const micNode = useMic ? tap(liveMicStream, "mic") : null;
    const callNode = callAudio ? tap(callAudio, "call") : null;
    try {
      await Promise.race([ctx.resume(), new Promise((done) => setTimeout(done, 600))]);
    } catch {}
    if (ctx !== liveAudioCtx || !liveOn || livePaused || liveEngine !== engine) return false; // stopped meanwhile
    liveMixNode = joined;
    if (micNode && callNode && ctx.state === "running") {
      const mix = ctx.createMediaStreamDestination();
      joined.connect(mix);
      liveStream = mix.stream;
    } else if (micNode && callNode) {
      liveStream = callAudio; // cannot mix right now: the call matters most
    }
    liveLevelsOk = ctx.state === "running";
    liveLevelTimer = setInterval(() => {
      // A suspended audio context reads pure silence: never mistake that for a quiet room.
      liveLevelsOk = Boolean(liveAudioCtx) && liveAudioCtx.state === "running";
      if (!liveLevelsOk) return;
      let level = 0;
      liveTaps.forEach((t) => {
        t.analyser.getFloatTimeDomainData(t.samples);
        let sum = 0;
        for (let i = 0; i < t.samples.length; i++) sum += t.samples[i] * t.samples[i];
        t.level = Math.sqrt(sum / t.samples.length);
        if (t.level >= level) {
          level = t.level;
          liveLoudTap = t;
        }
      });
      liveLevelNow = level;
      if (level < liveVoiceLevel()) liveNoise = liveNoise ? liveNoise * 0.95 + level * 0.05 : level;
      liveChunkPeak = Math.max(liveChunkPeak, level);
      liveLoudest = Math.max(liveLoudest, level);
      if (liveEngine === "stream" && level >= liveVoiceLevel() && liveLoudTap && liveLinePitches.length < 80) {
        const hz = estimatePitch(liveLoudTap.samples, liveAudioCtx.sampleRate);
        if (hz) liveLinePitches.push(hz);
      }
      if (level >= LIVE_SILENCE_LEVEL && !$("liveHint").classList.contains("hidden") && $("liveHint").disabled && liveHintAction !== "share-help") setLiveHint("");
    }, 100);
  } catch {
    liveAudioCtx = null; // no loudness check: every clip is sent
  }
  return true;
}

async function startLiveChunks() {
  liveEngine = "chunks";
  liveEngineStartedAt = 0;
  liveLoudest = 0;
  if (!(await openLiveInputs("chunks"))) return;
  if (localClips()) {
    setLiveStatus("Loading the speech model…", "on");
    try {
      await loadWhisper();
    } catch {
      setLiveHint("The speech model could not be loaded. Check the connection, or tap here to switch Gemini on.", true, "gemini-on");
      return;
    }
    if (!liveOn || livePaused || liveEngine !== "chunks") return;
  }
  liveEngineStartedAt = Date.now();
  setLiveStatus(listeningText(), "on");
  setLiveNow("Listening… translations arrive every few seconds.", "");
  recordLiveChunk();
}

// ---- Streaming engine ---------------------------------------------------------
// The sound goes to Gemini's live translation model over one open connection and
// the translation comes back phrase by phrase while the person is still talking.

const STREAM_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const STREAM_CHUNK = 1600;          // samples per message: 100 ms at 16 kHz
const STREAM_ROTATE_MS = 9 * 60 * 1000; // a fresh connection before the session's time limit
let liveStreams = [];               // open sessions, one per language translated into
let liveStreamNode = null;
let liveStreamBuf = new Int16Array(STREAM_CHUNK);
let liveStreamFill = 0;
let liveStreamFails = 0;
let liveStreamAvoid = "";         // a streaming model that refused a session: ask for the other one
let liveStreamSilence = "";
let livePlayCtx = null;
let livePlayAt = 0;
let livePlayUntil = 0;
let livePlayFrom = null;

function bytesToBase64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

async function startLiveStream() {
  liveEngine = "stream";
  liveEngineStartedAt = 0;
  liveLoudest = 0;
  if (!(await openLiveInputs("stream"))) return;
  if (!liveAudioCtx || liveAudioCtx.state !== "running" || !liveMixNode || typeof WebSocket !== "function") {
    streamFallback("this browser cannot stream sound");
    return;
  }
  const ctx = liveAudioCtx;
  liveStreamFill = 0;
  liveLinePitches = [];
  liveStreamNode = ctx.createScriptProcessor(4096, 1, 1);
  liveStreamNode.onaudioprocess = (e) => pushStreamAudio(e.inputBuffer.getChannelData(0), ctx.sampleRate);
  liveMixNode.connect(liveStreamNode);
  liveStreamNode.connect(ctx.destination); // it plays silence; some browsers only run a connected node
  liveEngineStartedAt = Date.now();
  setLiveStatus("Connecting to Gemini…", "on");
  setLiveNow("Waiting for speech…", "");
  openStreamSession(dst, false);
  if (twoWayActive()) openStreamSession(src, true); // the other direction: what is said in the right-hand language
}

// Sound arrives at the device's own rate; Gemini wants 16 kHz, 16-bit.
function pushStreamAudio(input, rate) {
  const ratio = rate / 16000;
  for (let pos = 0; pos + ratio <= input.length + 0.001; pos += ratio) {
    const from = Math.floor(pos);
    const to = Math.min(input.length, Math.max(from + 1, Math.floor(pos + ratio)));
    let sum = 0;
    for (let i = from; i < to; i++) sum += input[i];
    const value = Math.max(-1, Math.min(1, sum / (to - from)));
    liveStreamBuf[liveStreamFill++] = value < 0 ? value * 32768 : value * 32767;
    if (liveStreamFill === STREAM_CHUNK) {
      liveStreamFill = 0;
      sendStreamChunk(bytesToBase64(new Uint8Array(liveStreamBuf.buffer)));
    }
  }
}

function sendStreamChunk(data) {
  if (!liveStreamSilence) liveStreamSilence = bytesToBase64(new Uint8Array(STREAM_CHUNK * 2));
  // While a translation is being played aloud, the session for the other direction
  // must not hear it through the microphone, or it would translate it straight back.
  const playing = liveSpeakOn && Date.now() < livePlayUntil && liveSource !== "call";
  liveStreams.forEach((sess) => {
    if (!sess.ready || sess.replaced || !sess.ws || sess.ws.readyState !== 1) return;
    const chunk = playing && sess !== livePlayFrom ? liveStreamSilence : data;
    try {
      sess.ws.send(JSON.stringify({ realtimeInput: { audio: { data: chunk, mimeType: "audio/pcm;rate=16000" } } }));
    } catch {}
  });
}

// "zh-Hant", "cmn-Hant-TW" and "zh-TW" are all Chinese; "en-US" is English.
function baseLanguage(code) {
  const base = String(code || "").toLowerCase().split("-")[0];
  return base === "cmn" || base === "yue" ? "zh" : base === "tl" ? "fil" : base === "in" ? "id" : base;
}

function dropStream(sess) {
  liveStreams = liveStreams.filter((other) => other !== sess);
}

function openStreamSession(target, mine, replacing) {
  const sess = {
    target, mine, ws: null, ready: false, closed: false, replaced: false, rotating: false,
    inBuf: "", outBuf: "", lastAt: 0, heardAt: 0, openedAt: Date.now(), chain: Promise.resolve()
  };
  liveStreams.push(sess);
  callTranslateApi(liveStreamAvoid ? { mode: "token", to: target.code, avoid: liveStreamAvoid } : { mode: "token", to: target.code })
    .then((grant) => {
      sess.model = grant.model || "";
      if (sess.closed || !liveOn || liveEngine !== "stream") {
        sess.closed = true;
        dropStream(sess);
        return;
      }
      const ws = new WebSocket(`${STREAM_URL}?access_token=${encodeURIComponent(grant.token)}`);
      sess.ws = ws;
      ws.onopen = () => ws.send(JSON.stringify({ setup: grant.setup }));
      ws.onmessage = (ev) => {
        // messages arrive as binary JSON; read them strictly in order
        sess.chain = sess.chain
          .then(() => (typeof ev.data === "string" ? ev.data : ev.data.text()))
          .then((raw) => streamMessage(sess, JSON.parse(raw), replacing))
          .catch(() => {});
      };
      ws.onclose = (ev) => streamClosed(sess, ev);
    })
    .catch((err) => {
      sess.closed = true;
      dropStream(sess);
      if (replacing) {
        replacing.rotating = false;
        return;
      }
      if (!liveOn || liveEngine !== "stream") return;
      if (mine) {
        setLiveHint(`Two-way streaming is not available right now, so only ${dst.name} translations are shown. Tap to hide.`, true, "stream-off");
        return;
      }
      streamFallback((err && err.message) || "Gemini could not start a streaming session");
    });
  return sess;
}

function streamMessage(sess, msg, replacing) {
  if (sess.closed) return;
  if (msg.setupComplete) {
    sess.ready = true;
    if (replacing && !replacing.closed) {
      replacing.replaced = true;
      flushStream(replacing, true);
      try { replacing.ws.close(); } catch {}
    }
    if (liveOn && !livePaused && liveEngine === "stream") setLiveStatus(listeningText(), "on");
    return;
  }
  if (msg.goAway && !sess.rotating && !sess.replaced) {
    sess.rotating = true; // Gemini is about to end this session: open the next one first
    openStreamSession(sess.target, sess.mine, sess);
    return;
  }
  const content = msg.serverContent;
  if (!content) return;
  let heard = (content.inputTranscription && content.inputTranscription.text) || "";
  const said = (content.outputTranscription && content.outputTranscription.text) || "";
  if (heard) liveResultCount += 1;
  // Speech that is already in this session's target language is not translated by
  // it (the other direction's session handles it): do not keep its words here.
  const heardIn = baseLanguage(content.inputTranscription && content.inputTranscription.languageCode);
  if (heard && heardIn && heardIn === baseLanguage(sess.target.code) && baseLanguage(src.code) !== baseLanguage(dst.code)) heard = "";
  // Words left over from long ago do not belong to the line that is starting now.
  if (said && !sess.outBuf && sess.inBuf && Date.now() - sess.heardAt > 5000) sess.inBuf = "";
  if (heard) {
    sess.inBuf += heard;
    sess.heardAt = Date.now();
  }
  if (said) sess.outBuf += said;
  if (liveSpeakOn && content.modelTurn && Array.isArray(content.modelTurn.parts)) {
    content.modelTurn.parts.forEach((part) => {
      if (part.inlineData && part.inlineData.data) playStreamAudio(sess, part.inlineData.data);
    });
  }
  if (heard || said) {
    sess.lastAt = Date.now();
    flushStream(sess, false);
    showStreamNow();
  }
}

// The line being spoken right now: the session that is translating wins.
function showStreamNow() {
  if (liveEngine !== "stream") return;
  const busy = liveStreams.filter((sess) => sess.outBuf.trim());
  const sess = busy[busy.length - 1] || liveStreams.find((other) => other.inBuf.trim());
  if (sess) setLiveNow(sess.inBuf.trim() || "…", sess.outBuf.trim());
  else if ($("liveNowDst").textContent || !/^(Listening|Waiting)/.test($("liveNowSrc").textContent)) setLiveNow("Listening…", "");
}

const SENTENCE_END = /[.!?。！？…]["'”’）)]*\s*/g;

// Turn what has streamed in so far into a finished line when a sentence has ended,
// when it has grown long, or (force) when the speaker has gone quiet.
function flushStream(sess, force) {
  const out = sess.outBuf.trim();
  if (!out) return;
  const ends = out.match(SENTENCE_END) || [];
  const closed = ends.length > 0 && /[.!?。！？…]["'”’）)]*$/.test(out);
  const long = out.length >= (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(out) ? 70 : 150);
  if (!force && !closed && !long) return;
  // The original words run slightly ahead of the translation: keep back whatever
  // belongs to the next sentence.
  let original = sess.inBuf;
  let rest = "";
  if (closed && !force) {
    let cut = 0;
    let seen = 0;
    SENTENCE_END.lastIndex = 0;
    let hit;
    while (seen < ends.length && (hit = SENTENCE_END.exec(original))) {
      cut = hit.index + hit[0].length;
      seen += 1;
    }
    if (cut > 0 && original.slice(cut).trim()) {
      rest = original.slice(cut);
      original = original.slice(0, cut);
    }
  }
  sess.inBuf = rest.replace(/^\s+/, "");
  sess.outBuf = "";
  const seg = addLiveSegment(original.trim() || "…", out, sess.mine);
  if (!seg) return;
  if (sess.mine) {
    seg.from = dst.code;
    seg.to = src.code;
  }
  if (liveLinePitches.length >= 3) {
    seg.speaker = speakerForPitch(median(liveLinePitches));
    refreshSpeakerChips();
  }
  liveLinePitches = [];
}

function streamTick() {
  if (liveEngine !== "stream" || !liveOn || livePaused) return;
  const now = Date.now();
  liveStreams.slice().forEach((sess) => {
    if (sess.outBuf.trim() && now - sess.lastAt > 1800) {
      flushStream(sess, true); // the speaker paused
      showStreamNow();
    } else if (!sess.outBuf.trim() && sess.inBuf && now - sess.lastAt > 3500) {
      sess.inBuf = ""; // it was in the language being translated into: nothing to show
      showStreamNow();
    }
    if (sess.ready && !sess.rotating && !sess.replaced && !sess.inBuf && !sess.outBuf && now - sess.openedAt > STREAM_ROTATE_MS) {
      sess.rotating = true;
      openStreamSession(sess.target, sess.mine, sess);
    }
  });
}

function streamClosed(sess, ev) {
  if (sess.closed) return;
  sess.closed = true;
  dropStream(sess);
  if (sess.replaced || !liveOn || livePaused || liveEngine !== "stream") return;
  flushStream(sess, true);
  const healthy = sess.ready && Date.now() - sess.openedAt > 15000;
  if (!sess.ready && sess.model) liveStreamAvoid = sess.model; // closed before it even started: try the other model next
  liveStreamFails = healthy ? 0 : liveStreamFails + 1;
  if (liveStreamFails >= 2) {
    streamFallback(String((ev && ev.reason) || "").slice(0, 120) || "the connection kept closing");
    return;
  }
  setLiveStatus("Reconnecting…", "warn");
  setTimeout(() => {
    if (liveOn && !livePaused && liveEngine === "stream") openStreamSession(sess.target, sess.mine);
  }, 700);
}

// Streaming is not working: carry on with clips, and say so.
function streamFallback(reason) {
  liveStreamFails = 0;
  livePlanKey = "balanced"; // not saved: the next Live session tries streaming again
  updatePlanButton();
  updateTwoWayButton();
  setLiveHint(`Streaming stopped (${reason}). Translating in short clips instead. Tap to hide.`, true, "stream-off");
  restartLiveEngine();
}

// The translated speech Gemini sends back (24 kHz), played when Speak is on.
function playStreamAudio(sess, data) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!livePlayCtx) livePlayCtx = new AudioCtx();
    const raw = atob(data);
    const count = raw.length >> 1;
    if (!count) return;
    const buffer = livePlayCtx.createBuffer(1, count, 24000);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < count; i++) {
      let value = raw.charCodeAt(2 * i) | (raw.charCodeAt(2 * i + 1) << 8);
      if (value >= 32768) value -= 65536;
      samples[i] = value / 32768;
    }
    const node = livePlayCtx.createBufferSource();
    node.buffer = buffer;
    node.connect(livePlayCtx.destination);
    const start = Math.max(livePlayCtx.currentTime + 0.03, livePlayAt);
    node.start(start);
    livePlayAt = start + buffer.duration;
    livePlayUntil = Date.now() + (livePlayAt - livePlayCtx.currentTime) * 1000 + 300;
    livePlayFrom = sess;
  } catch {}
}

function stopStreamPlayback() {
  if (livePlayCtx) {
    try { livePlayCtx.close(); } catch {}
    livePlayCtx = null;
  }
  livePlayAt = 0;
  livePlayUntil = 0;
  livePlayFrom = null;
}

// How long one clip should be. Each clip is one Gemini request, so on average a
// clip must last as long as the plan's gap between requests.
function clipTiming() {
  if (localClips()) return { min: 1200, max: 7000 }; // no request budget to respect on the device
  const gap = 60000 / livePlan().perMinute; // Saver 10 s, Balanced 5 s, Fast 1 s
  return {
    min: Math.max(800, Math.round(gap * 0.8)),
    max: Math.min(12000, Math.max(4000, Math.round(gap * 1.4)))
  };
}

function recordLiveChunk() {
  if (!liveOn || livePaused || liveEngine !== "chunks" || !liveStream) return;
  let recorder;
  try {
    recorder = new MediaRecorder(liveStream, { audioBitsPerSecond: 32000 });
  } catch {
    recorder = new MediaRecorder(liveStream);
  }
  liveChunkRecorder = recorder;
  liveChunkPeak = 0;
  let loudTicks = 0; // tenths of a second with voice in this clip
  let micTicks = 0;
  let callTicks = 0;
  const pitches = [];
  const pieces = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) pieces.push(e.data);
  };
  recorder.onstop = () => {
    const hadLevels = Boolean(liveAudioCtx) && liveLevelsOk;
    recordLiveChunk(); // start the next clip before handling this one
    const blob = new Blob(pieces, { type: recorder.mimeType || "audio/webm" });
    // Only clips that really contain a voice are sent: given silence or a short
    // noise, the model can invent words that nobody said.
    const voiced = !hadLevels || loudTicks >= LIVE_MIN_VOICE_TICKS;
    if (liveOn && blob.size > 1500 && voiced) {
      queueLiveClip(blob, { pitch: pitches.length >= 3 ? median(pitches) : 0, mixed: micTicks + callTicks > 0, mic: micTicks > callTicks });
    }
  };
  recorder.start();
  const startedAt = Date.now();
  const stop = () => {
    if (recorder.state !== "inactive") recorder.stop();
  };

  clearTimeout(liveChunkTimer);
  clearInterval(liveVadTimer);
  const timing = clipTiming();
  if (!liveAudioCtx || !liveLevelsOk) {
    // No loudness reading: fall back to fixed-length clips.
    liveChunkTimer = setTimeout(stop, Math.max(LIVE_CHUNK_MS, timing.min));
    return;
  }

  // Follow the voice. A clip ends at a pause, so words are not cut in half; the
  // longer someone has been talking, the shorter the pause that is enough, and a
  // clip never runs past its maximum, so non-stop speech still goes out steadily.
  let speechAt = 0;
  let lastLoudAt = 0;
  liveVadTimer = setInterval(() => {
    if (recorder !== liveChunkRecorder || recorder.state === "inactive") {
      clearInterval(liveVadTimer);
      return;
    }
    const now = Date.now();
    if (liveLevelNow >= liveVoiceLevel()) {
      loudTicks += 1;
      lastLoudAt = now;
      const loud = liveLoudTap;
      if (loud && liveAudioCtx) {
        if (liveTaps.length > 1) {
          if (loud.kind === "mic") micTicks += 1;
          else callTicks += 1;
        }
        if (pitches.length < 60) {
          const hz = estimatePitch(loud.samples, liveAudioCtx.sampleRate);
          if (hz) pitches.push(hz);
        }
      }
      if (!speechAt && loudTicks >= 2) {
        speechAt = now;
        if (!liveInterim) $("liveNowSrc").textContent = "Hearing you…";
      }
    }
    const clipMs = now - startedAt;
    if (!speechAt) {
      if (clipMs > 8000) stop(); // nobody spoke: drop this clip and keep listening
      return;
    }
    const speechMs = now - speechAt;
    const quietMs = now - lastLoudAt;
    if (quietMs >= LIVE_PAUSE_MS && loudTicks < LIVE_MIN_VOICE_TICKS) {
      // a click or a cough, not speech: forget it and keep listening
      if (!liveInterim) $("liveNowSrc").textContent = "Listening…";
      stop();
      return;
    }
    const endOfTurn = quietMs >= 1500; // they stopped talking: send what was said right away
    const pauseNeeded = speechMs < timing.min ? Infinity : speechMs < timing.min * 1.3 ? LIVE_PAUSE_MS : 250;
    if (endOfTurn || quietMs >= pauseNeeded || speechMs >= timing.max || clipMs >= 28000) {
      stop();
    }
  }, 100);
}

function queueLiveClip(blob, voice) {
  const seg = addLiveSegment("", null, false, true);
  liveClipQueue.push({ blob, seg, voice: voice || null, from: src, to: dst, twoWay: twoWayActive() });
  pumpClips();
}

function pumpClips() {
  clearTimeout(liveClipTimer);
  // Hopelessly behind: let the oldest waiting part go so the screen stays current.
  while (liveClipQueue.length > LIVE_MAX_WAITING_CLIPS) {
    removeLiveSegment(liveClipQueue.shift().seg);
    liveClipsSkipped += 1;
  }
  const now = Date.now();
  while (liveClipQueue.length && liveClipsInFlight < (localClips() ? 1 : 2) && now >= liveBackoffUntil && (localClips() || liveCanSpend())) {
    sendLiveClip(liveClipQueue.shift());
  }
  if (!liveClipQueue.length) return;

  const waits = [300];
  if (now < liveBackoffUntil) waits.push(liveBackoffUntil - now);
  if (!liveCanSpend() && liveSpent.length) waits.push(liveSpent[0] + 60000 - now);
  liveClipTimer = setTimeout(pumpClips, Math.max(...waits) + 30);
  if (liveOn && !livePaused && !liveSpeakingReply && liveClipQueue.length >= 2 && now >= liveBackoffUntil) {
    setLiveStatus(
      `Catching up: ${liveClipQueue.length} parts waiting` +
        (localClips() || liveCanSpend() ? "" : ` (the ${livePlan().label} plan allows ${livePlan().perMinute} a minute)`),
      "warn"
    );
  }
}

function sendLiveClip(item) {
  liveClipsInFlight += 1;
  if (!localClips()) liveSpend();
  transcribeAndTranslateAudio(item.blob, item.from, item.to, true, item.twoWay)
    .then((res) => {
      const transcript = String(res.transcript || "").trim();
      const translation = String(res.translation || "").trim();
      const seg = item.seg;
      if (!liveSegments.includes(seg)) return; // the transcript was cleared meanwhile
      if (!transcript || !translation) {
        removeLiveSegment(seg); // nothing was actually said in that part
        return;
      }
      // In two-way mode Gemini says which language it heard; the translation is in the other one.
      const spokeRight = item.twoWay && res.language === item.to.code;
      if (liveSpeakOn && (looksLikeEcho(transcript) || looksLikeEcho(translation))) {
        removeLiveSegment(seg); // the microphone heard this device reading a translation aloud
        return;
      }
      seg.waiting = false;
      seg.src = transcript;
      seg.srcEl.textContent = transcript;
      seg.dst = translation;
      seg.dstEl.textContent = translation;
      seg.dstEl.classList.remove("pending");
      seg.mine = spokeRight;
      seg.el.classList.remove("waiting");
      seg.el.classList.toggle("mine", spokeRight);
      seg.from = spokeRight ? item.to.code : item.from.code;
      seg.to = spokeRight ? item.from.code : item.to.code;
      if (item.voice) {
        // with the mic and a call mixed, whoever was louder on the mic side is the user
        seg.speaker = item.voice.mixed && item.voice.mic ? youSpeaker() : speakerForPitch(item.voice.pitch);
        refreshSpeakerChips();
      }
      $("liveEmpty").classList.add("hidden");
      lineDone(seg);
      if (!spokeRight) scheduleReplies();
    })
    .catch((err) => {
      if (err && err.status === 429) {
        // Out of quota for the moment: keep the recording and try again shortly.
        liveBackoffUntil = Date.now() + LIVE_BACKOFF_MS;
        liveClipQueue.unshift(item);
        setLiveStatus("Translation limit reached. Still recording; translations resume shortly.", "warn");
        return;
      }
      removeLiveSegment(item.seg);
      if (err && err.noPack) {
        setLiveHint("The words were heard, but the translation pack for these languages is not on this device. Download it in Profile › Offline packs. Tap to hide.", true, "stream-off");
      }
    })
    .finally(() => {
      liveClipsInFlight -= 1;
      scrollLiveFeed();
      if (liveOn && !livePaused && !liveSpeakingReply && Date.now() >= liveBackoffUntil && liveClipQueue.length < 2) {
        setLiveStatus(listeningText(), "on");
        if (!liveInterim && !liveClipQueue.length) $("liveNowSrc").textContent = "Listening…";
      }
      pumpClips();
    });
}

// ---- Shared controls -------------------------------------------------------
function stopLiveEngines() {
  const rec = liveRec;
  liveRec = null;
  if (rec) {
    try { rec.abort(); } catch {}
  }
  clearTimeout(liveChunkTimer);
  clearInterval(liveVadTimer);
  clearInterval(liveLevelTimer);
  const recorder = liveChunkRecorder;
  liveChunkRecorder = null;
  if (recorder && recorder.state !== "inactive") {
    recorder.onstop = null;
    try { recorder.stop(); } catch {}
  }
  liveStreams.forEach((sess) => {
    if (liveOn) flushStream(sess, true); // keep what was said so far
    sess.closed = true;
    try { if (sess.ws) sess.ws.close(); } catch {}
  });
  liveStreams = [];
  if (liveStreamNode) {
    liveStreamNode.onaudioprocess = null;
    try { liveStreamNode.disconnect(); } catch {}
    liveStreamNode = null;
  }
  liveMixNode = null;
  stopStreamPlayback();
  // The microphone is released; a shared call stays shared until the user ends it.
  if (liveMicStream) {
    liveMicStream.getTracks().forEach((t) => t.stop());
    liveMicStream = null;
  }
  liveStream = null;
  liveTaps = [];
  liveLoudTap = null;
  if (liveAudioCtx) {
    try { liveAudioCtx.close(); } catch {}
    liveAudioCtx = null;
  }
  liveInterim = "";
  liveProvSeq += 1;
}

function startLiveEngine() {
  if (geminiUse === "never" && livePlanKey !== "off") {
    livePlanKey = "off";
    updatePlanButton();
    updateTwoWayButton();
  }
  if (livePlanKey === "off" && !whisperOn && !(SpeechRecognition && !liveSpeechBroken)) {
    setLiveStatus("This browser needs Gemini to listen. Use Chrome, or switch Gemini on.", "warn");
    checkGeminiOff();
    return;
  }
  if (livePlanKey === "stream") {
    startLiveStream();
  } else if (wantsClipEngine()) {
    startLiveChunks();
  } else {
    startLiveSpeech();
  }
}

async function keepScreenOn() {
  try {
    if ("wakeLock" in navigator) liveWakeLock = await navigator.wakeLock.request("screen");
  } catch {
    liveWakeLock = null;
  }
}

function openLive() {
  if (liveOn) return;
  if (isRecording) {
    toast("Finish the current recording first");
    return;
  }
  if (src.auto) {
    // A live conversation needs two set languages.
    src = concreteSrc();
    detectedLang = null;
    saveState();
    render();
    toast(`Live mode is using ${src.name} and ${dst.name}`);
  }
  liveOn = true;
  livePaused = false;
  liveSeconds = 0;
  $("liveTimer").textContent = "00:00";
  $("livePause").textContent = "Pause";
  updateLiveLangs();
  updatePredictButton();
  updatePlanButton();
  updateTwoWayButton();
  if (geminiUse === "never" && livePlanKey !== "off") {
    livePlanKey = "off";
    updatePlanButton();
    updateTwoWayButton();
  }
  updateSourceButton();
  updateSpeakButton();
  updateFloatButton();
  $("liveTopic").value = liveTopic;
  setLiveHint("");
  setLiveNow("Waiting for speech…", "");
  setLiveStatus("Starting…", "on");
  $("liveScreen").classList.remove("hidden");
  clearInterval(liveTimerId);
  let half = 0;
  liveTimerId = setInterval(() => {
    half += 1;
    if (half % 2 === 0 && !livePaused) {
      liveSeconds += 1;
      $("liveTimer").textContent = formatTimer(liveSeconds);
    }
    maybeTranslateInterim();
    maybePredict();
    streamTick();
    liveWatchdog();
    if (half % 4 === 0) updateLiveMeter();
  }, 500);
  keepScreenOn();
  watchMicPermission();
  setupLiveLocal();
  startLiveEngine();
}

function closeLive() {
  liveOn = false;
  livePaused = false;
  clearInterval(liveTimerId);
  clearTimeout(liveBackoffTimer);
  clearTimeout(liveReplyTimer);
  clearTimeout(liveClipTimer);
  liveClipQueue.forEach((item) => removeLiveSegment(item.seg));
  liveClipQueue = [];
  liveReplySeq += 1;
  liveSpeakingReply = false;
  try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch {}
  stopLiveEngines();
  endCallShare();
  liveSource = "mic";
  stopSpeaking();
  closeFloat();
  saveLiveSession();
  if (liveWakeLock) {
    try { liveWakeLock.release(); } catch {}
    liveWakeLock = null;
  }
  $("liveScreen").classList.add("hidden");
}

function toggleLivePause() {
  if (!liveOn) return;
  livePaused = !livePaused;
  $("livePause").textContent = livePaused ? "Resume" : "Pause";
  if (livePaused) {
    stopLiveEngines();
    setLiveHint("");
    setLiveStatus("Paused", "paused");
    setLiveNow("Paused. Tap Resume to keep listening.", "");
  } else {
    setLiveNow("Waiting for speech…", "");
    setLiveStatus("Starting…", "on");
    startLiveEngine();
  }
}

function swapLiveLanguages() {
  [src, dst] = [dst, src];
  saveState();
  render();
  updateLiveLangs();
  liveReplySeq += 1;
  $("liveReplyList").textContent = "";
  $("liveReplies").classList.add("hidden");
  if (liveOn) setupLiveLocal();
  if (liveOn && !livePaused) {
    stopLiveEngines();
    setLiveNow("Waiting for speech…", "");
    startLiveEngine();
  }
}

function copyLiveTranscript() {
  const text = liveSegments
    .filter((s) => !s.waiting)
    .map((s) => `${segWho(s) ? segWho(s) + ": " : ""}${s.src}\n→ ${s.dst || s.draft || "(not translated)"}`)
    .join("\n\n");
  if (!text) {
    toast("Nothing to copy yet");
    return;
  }
  navigator.clipboard.writeText(text).then(
    () => toast("Transcript copied"),
    () => toast("Copy unavailable")
  );
}

function clearLiveTranscript() {
  saveLiveSession(); // what is on screen stays in History
  liveSegments.forEach((s) => s.el.remove());
  liveSegments = [];
  livePending = [];
  liveClipQueue = [];
  liveSpeakers = [];
  liveSpeakerSeq = 0;
  summaryCache = {};
  saveLiveSession.cancel();
  liveSessionId = null; // the next line starts a new saved conversation
  renderFloat();
  $("liveFeed").classList.remove("show-speakers");
  liveReplySeq += 1;
  $("liveReplyList").textContent = "";
  $("liveReplies").classList.add("hidden");
  $("liveEmpty").classList.remove("hidden");
}

// ---- Meeting summary --------------------------------------------------------
// Works on the conversation on screen, or on one saved in History.

const SUMMARY_MAX_CHARS = 38000;
let summaryCache = {};
let summaryView = "";        // a language code, or "transcript"
let summarySeq = 0;
let summaryData = null;
let summarySource = null;    // { key, lines: [{who, src, dst}], a, b, seconds, at, stored }

function currentLiveLines() {
  return liveSegments
    .filter((seg) => !seg.waiting && seg.src)
    .map((seg) => ({ who: segWho(seg), src: seg.src, dst: seg.dst || seg.draft || "", mine: seg.mine }));
}

function liveSummarySource() {
  return { key: "live", lines: currentLiveLines(), a: src, b: dst, seconds: liveSeconds, at: Date.now(), stored: false };
}

function summaryTranscript() {
  const lines = summarySource.lines.map((line) => `${line.who ? line.who + ": " : ""}${line.src}`);
  let size = 0;
  let from = lines.length;
  while (from > 0 && size + lines[from - 1].length + 1 <= SUMMARY_MAX_CHARS) {
    from -= 1;
    size += lines[from].length + 1;
  }
  return { text: lines.slice(from).join("\n"), trimmed: from > 0 };
}

function openSummary(source, view) {
  const chosen = source || liveSummarySource();
  if (!chosen.lines.length) {
    toast("Nothing to summarise yet");
    return;
  }
  summarySource = chosen;
  const { a, b } = chosen;
  if (view) summaryView = view;
  else if (summaryView !== a.code && summaryView !== b.code) summaryView = b.code;
  const holder = $("summaryLangs");
  holder.textContent = "";
  [
    [b.code, `${b.flag} ${b.name}`],
    [a.code, `${a.flag} ${a.name}`],
    ["transcript", "Transcript"]
  ].forEach(([code, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "summary-lang" + (code === summaryView ? " on" : "");
    btn.textContent = label;
    btn.onclick = () => openSummary(summarySource, code);
    holder.append(btn);
  });
  $("summaryTitle").textContent = chosen.stored ? "Saved conversation" : "Meeting summary";
  $("summaryDelete").classList.toggle("hidden", !chosen.stored);
  $("summaryModal").classList.remove("hidden");
  loadSummary();
}

function loadSummary() {
  const lines = summarySource.lines;
  const body = $("summaryBody");
  summaryData = null;
  summarySeq += 1;
  if (summaryView === "transcript") {
    buildSummaryInto(body, null, true, true);
    setSummaryActions(true);
    return;
  }
  setSummaryActions(false);
  const key = `${summarySource.key}:${summaryView}:${lines.length}:${lines[lines.length - 1].src.length}`;
  if (summaryCache[key]) {
    showSummary(summaryCache[key]);
    return;
  }
  body.textContent = "";
  const wait = document.createElement("p");
  wait.className = "summary-wait";
  wait.textContent = "Writing the summary…";
  body.append(wait);
  const seq = summarySeq;
  const sent = summaryTranscript();
  const lang = summaryView;
  const viaGemini = () =>
    callTranslateApi({
      mode: "summary",
      from: summarySource.a.code,
      to: summarySource.b.code,
      lang,
      text: sent.text,
      topic: summarySource.stored ? "" : liveTopic
    });
  const asked =
    geminiUse === "never"
      ? summarizeOnDevice(sent.text, lang)
      : viaGemini().catch((err) => {
          // out of quota: the browser's own model can still write a shorter summary
          if (err && err.status === 429 && "Summarizer" in self) return summarizeOnDevice(sent.text, lang);
          throw err;
        });
  asked
    .then((data) => {
      data.trimmed = sent.trimmed;
      summaryCache[key] = data;
      if (seq === summarySeq && !$("summaryModal").classList.contains("hidden")) showSummary(data);
    })
    .catch((err) => {
      if (seq !== summarySeq) return;
      body.textContent = "";
      const p = document.createElement("p");
      p.className = "summary-wait";
      p.textContent =
        err && err.status === 429
          ? "Gemini's limit is used up for the moment. Try again in a minute."
          : (err && err.message) || "The summary could not be written.";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "v-btn secondary";
      retry.textContent = "Try again";
      retry.onclick = loadSummary;
      body.append(p, retry);
    });
}

function setSummaryActions(on) {
  ["summaryPdf", "summaryDownload", "summaryCopy"].forEach((id) => {
    $(id).disabled = !on;
  });
}

// A summary from the browser's built-in model (Chrome on a computer): no Gemini request.
async function summarizeOnDevice(text, langCode) {
  if (!("Summarizer" in self)) {
    throw new Error("Summaries need Gemini, or Chrome's built-in model on a computer. Allow Gemini in Settings to get one.");
  }
  const input = text.slice(-12000);
  const wanted = (LIVE_LOCAL_CODES[langCode] || langCode).split("-")[0];
  const run = async (type) => {
    let model;
    try {
      model = await self.Summarizer.create({ type, format: "plain-text", length: "medium", outputLanguage: wanted });
    } catch {
      model = await self.Summarizer.create({ type, format: "plain-text", length: "medium" });
    }
    try {
      return String(await model.summarize(input));
    } finally {
      try { model.destroy(); } catch {}
    }
  };
  const overview = (await run("tldr")).trim();
  const points = (await run("key-points"))
    .split("\n")
    .map((line) => line.replace(/^\s*[-*•\d.)]+\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 8);
  return { lang: langCode, title: "", overview, keyPoints: points, decisions: [], actionItems: [], openQuestions: [], headings: {}, onDevice: true };
}

// The sections of a summary that have something in them: [heading, lines]
function summarySections(data) {
  const h = data.headings || {};
  const tasks = (data.actionItems || []).map(
    (item) => item.task + (item.owner ? ` — ${item.owner}` : "") + (item.due ? ` (${item.due})` : "")
  );
  return [
    [h.keyPoints || "Key points", data.keyPoints || []],
    [h.decisions || "Decisions", data.decisions || []],
    [h.actionItems || "Action items", tasks],
    [h.openQuestions || "Open questions", data.openQuestions || []]
  ].filter((section) => section[1].length);
}

// data may be null: then only the transcript is written.
function buildSummaryInto(holder, data, withTranscript, onScreen) {
  holder.textContent = "";
  const add = (tag, text, cls) => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.dir = "auto";
    if (cls) node.className = cls;
    holder.append(node);
    return node;
  };
  const big = withTranscript && !onScreen;
  if (data || big) add(big ? "h1" : "h3", (data && data.title) || "Conversation transcript");
  if (big || onScreen) add("p", summaryMeta(), "summary-meta");
  if (data) {
    if (data.overview) add("p", data.overview);
    summarySections(data).forEach(([heading, lines]) => {
      add(big ? "h2" : "h4", heading);
      const ul = document.createElement("ul");
      lines.forEach((line) => {
        const li = document.createElement("li");
        li.textContent = line;
        li.dir = "auto";
        ul.append(li);
      });
      holder.append(ul);
    });
    if (data.trimmed) add("p", "The conversation was long: this summary covers its most recent part.", "summary-meta");
    if (data.onDevice) add("p", "Written on this device, without Gemini: shorter and simpler than a Gemini summary.", "summary-meta");
  }
  if (!withTranscript) return;
  if (data) add("h2", (data.headings && data.headings.transcript) || "Transcript");
  summarySource.lines.forEach((line) => {
    const row = document.createElement("div");
    row.className = "print-line";
    const original = document.createElement("p");
    original.dir = "auto";
    if (line.who) {
      const strong = document.createElement("strong");
      strong.textContent = line.who + ": ";
      original.append(strong);
    }
    original.append(line.src);
    const translated = document.createElement("p");
    translated.dir = "auto";
    translated.className = "print-translation";
    translated.textContent = line.dst || "";
    row.append(original, translated);
    holder.append(row);
  });
}

function summaryMeta() {
  const when = new Date(summarySource.at);
  const day = when.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  return `${day} · ${summarySource.a.name} ⇄ ${summarySource.b.name} · ${formatTimer(summarySource.seconds || 0)}`;
}

function showSummary(data) {
  summaryData = data;
  buildSummaryInto($("summaryBody"), data, false);
  setSummaryActions(true);
}

function summaryMarkdown(data) {
  const out = [`# ${(data && data.title) || "Conversation transcript"}`, "", summaryMeta(), ""];
  if (data) {
    if (data.overview) out.push(data.overview, "");
    summarySections(data).forEach(([heading, lines]) => {
      out.push(`## ${heading}`, "", ...lines.map((line) => `- ${line}`), "");
    });
    out.push(`## ${(data.headings && data.headings.transcript) || "Transcript"}`, "");
  }
  summarySource.lines.forEach((line) => {
    out.push(`${line.who ? `**${line.who}:** ` : ""}${line.src}`, `> ${line.dst || ""}`, "");
  });
  return out.join("\n");
}

function summaryFileName(ext) {
  const d = new Date((summarySource && summarySource.at) || Date.now());
  const two = (n) => String(n).padStart(2, "0");
  return `meeting-summary-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.${ext}`;
}

function downloadText(text, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

// The browser's print dialog saves the print area as a PDF.
function printArea(name) {
  const before = document.title;
  document.title = name;
  window.print();
  document.title = before;
}

$("liveSummaryBtn").onclick = () => openSummary();
$("closeSummary").onclick = () => {
  summarySeq += 1;
  $("summaryModal").classList.add("hidden");
};
$("summaryCopy").onclick = () => {
  navigator.clipboard.writeText(summaryMarkdown(summaryData)).then(
    () => toast(summaryData ? "Summary copied" : "Transcript copied"),
    () => toast("Copy unavailable")
  );
};
$("summaryDownload").onclick = () => downloadText(summaryMarkdown(summaryData), summaryFileName("md"));
$("summaryPdf").onclick = () => {
  buildSummaryInto($("printArea"), summaryData, true);
  printArea(summaryFileName("pdf").replace(/\.pdf$/, ""));
};
$("summaryDelete").onclick = () => {
  if (!summarySource || !summarySource.stored) return;
  deleteSession(summarySource.key);
  $("summaryModal").classList.add("hidden");
  toast("Conversation deleted");
};

// ---- Install as an app ------------------------------------------------------

let installEvent = null;

function updateInstallCard() {
  const installed =
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  const apple = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $("installBtn").classList.toggle("hidden", installed || !installEvent);
  $("installHint").textContent = installed
    ? "Installed: you are using the app."
    : installEvent
      ? "Put Translator on your home screen or desktop. It opens in its own window, like any other app."
      : apple
        ? "On iPhone or iPad: tap the Share button in Safari, then “Add to Home Screen”."
        : "In Chrome or Edge, open the browser menu and choose “Install app” or “Add to Home screen”.";
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e;
  updateInstallCard();
});
window.addEventListener("appinstalled", () => {
  installEvent = null;
  updateInstallCard();
  toast("Translator is installed");
});
$("installBtn").onclick = async () => {
  if (!installEvent) return;
  installEvent.prompt();
  try { await installEvent.userChoice; } catch {}
  installEvent = null;
  updateInstallCard();
};
updateInstallCard();

// The service worker keeps a copy of the app so it opens without a connection.
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

$("openLive").onclick = openLive;
$("liveSourceBtn").onclick = cycleSource;
$("liveSpeakBtn").onclick = toggleSpeak;
$("liveFloatBtn").onclick = toggleFloat;
$("liveClose").onclick = closeLive;
$("livePause").onclick = toggleLivePause;
$("liveSwap").onclick = swapLiveLanguages;
$("liveCopy").onclick = copyLiveTranscript;
$("liveClear").onclick = clearLiveTranscript;
$("livePredict").onclick = togglePredict;
$("liveRepliesBtn").onclick = () => requestReplies(true);
$("livePlanBtn").onclick = cyclePlan;
$("liveTwoWayBtn").onclick = toggleTwoWay;
$("liveTopic").addEventListener("input", () => {
  liveTopic = $("liveTopic").value.trim().slice(0, 200);
  try { localStorage.setItem("tr_live_topic", liveTopic); } catch {}
});
$("liveHint").onclick = () => {
  const action = liveHintAction;
  setLiveHint("");
  if (action === "gemini-on") {
    setPlan("saver");
    toast("Gemini is on again (Saver)");
    return;
  }
  if (liveOn && !livePaused && liveEngine === "speech") switchLiveToChunks();
};

// Coming back to the tab: make sure the screen stays on again.
document.addEventListener("visibilitychange", () => {
  if (liveOn && document.visibilityState === "visible") keepScreenOn();
});

// =========================================================================
// PASSCODE (only asked for when the site owner has set one on the server)
// =========================================================================

let passcodeWaiting = null;

// Shows the passcode sheet and resolves once a code has been entered.
function askPasscode(wasWrong) {
  if (passcodeWaiting) return passcodeWaiting.promise;
  const waiting = {};
  waiting.promise = new Promise((resolve, reject) => {
    waiting.resolve = resolve;
    waiting.reject = reject;
  });
  passcodeWaiting = waiting;
  $("codeDesc").textContent = wasWrong
    ? "That passcode was not accepted. Try again."
    : "This translator is private. Enter the passcode to use it.";
  $("codeInput").value = "";
  $("codeModal").classList.remove("hidden");
  setTimeout(() => $("codeInput").focus(), 50);
  return waiting.promise;
}

function closePasscode(code) {
  const waiting = passcodeWaiting;
  passcodeWaiting = null;
  $("codeModal").classList.add("hidden");
  if (!waiting) return;
  if (code) {
    passcode = code;
    try { localStorage.setItem("tr_code", code); } catch {}
    waiting.resolve();
  } else {
    waiting.reject(new Error("A passcode is needed to translate."));
  }
}

$("codeSave").onclick = () => {
  const code = $("codeInput").value.trim();
  if (code) closePasscode(code);
};
$("codeCancel").onclick = () => closePasscode("");
$("codeInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("codeSave").click();
});

// =========================================================================
// SPEAK: read each translated line aloud (interpreter mode)
// =========================================================================

let liveSpeakOn = false;
let liveSpeakQueue = [];
let liveSpeakBusy = false;
let liveSpeakHeld = false;   // the browser's recogniser is paused while the device talks
let liveSpokenLog = [];      // what the device said recently, to recognise its own echo

function updateSpeakButton() {
  $("liveSpeakBtn").textContent = liveSpeakOn ? "Speak: On" : "Speak: Off";
  $("liveSpeakBtn").classList.toggle("off", !liveSpeakOn);
}

function toggleSpeak() {
  liveSpeakOn = !liveSpeakOn;
  updateSpeakButton();
  if (!liveSpeakOn) stopSpeaking();
  toast(liveSpeakOn ? "Translations are read aloud. Earbuds work best." : "Reading aloud is off");
}

function stopSpeaking() {
  liveSpeakQueue = [];
  liveSpeakBusy = false;
  try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch {}
  stopStreamPlayback();
  if (liveSpeakHeld) {
    liveSpeakHeld = false;
    if (liveOn && !livePaused && !liveSpeakingReply) {
      setLiveStatus("Starting…", "on");
      startLiveEngine();
    }
  }
}

function speakLine(seg) {
  if (seg.spoken || !seg.dst) return;
  seg.spoken = true;
  if (!("speechSynthesis" in window) || typeof window.SpeechSynthesisUtterance !== "function") return;
  liveSpeakQueue.push({ text: seg.dst.slice(0, 400), lang: byCodeOrNull(seg.to) || dst });
  if (liveSpeakQueue.length > 3) liveSpeakQueue.splice(0, liveSpeakQueue.length - 3); // never fall far behind
  speakNext();
}

function speakNext() {
  if (liveSpeakBusy || liveSpeakingReply) return;
  const item = liveSpeakQueue.shift();
  if (!item) return;
  liveSpeakBusy = true;
  if (liveEngine === "speech" && liveOn && !livePaused && !liveSpeakHeld) {
    // the browser's recogniser would write down the device's own voice
    stopLiveEngines();
    liveSpeakHeld = true;
    setLiveStatus("Speaking the translation…", "paused");
  }
  liveSpokenLog.push({ text: item.text, at: Date.now() });
  if (liveSpokenLog.length > 12) liveSpokenLog.shift();
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    liveSpeakBusy = false;
    if (liveSpeakQueue.length) {
      speakNext();
    } else if (liveSpeakHeld) {
      liveSpeakHeld = false;
      if (liveOn && !livePaused) {
        setLiveNow("Waiting for speech…", "");
        setLiveStatus("Starting…", "on");
        startLiveEngine();
      }
    }
  };
  try {
    const u = new SpeechSynthesisUtterance(item.text);
    u.lang = item.lang.speech;
    u.onend = done;
    u.onerror = done;
    window.speechSynthesis.speak(u);
    setTimeout(done, 20000); // never stay deaf if the voice fails silently
  } catch {
    done();
  }
}

function plainLetters(text) {
  return String(text || "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

// True when a transcript is (nearly) something this device just read aloud.
function looksLikeEcho(text) {
  const heard = plainLetters(text);
  if (heard.length < 2) return false;
  const now = Date.now();
  return liveSpokenLog.some((entry) => {
    if (now - entry.at > 25000) return false;
    const spoken = plainLetters(entry.text);
    if (!spoken) return false;
    if (heard.length >= 4 && (spoken.includes(heard) || heard.includes(spoken))) return true;
    const pairs = new Map();
    for (let i = 0; i < spoken.length - 1; i++) {
      const pair = spoken.slice(i, i + 2);
      pairs.set(pair, (pairs.get(pair) || 0) + 1);
    }
    let shared = 0;
    for (let i = 0; i < heard.length - 1; i++) {
      const pair = heard.slice(i, i + 2);
      const left = pairs.get(pair) || 0;
      if (left > 0) {
        shared += 1;
        pairs.set(pair, left - 1);
      }
    }
    return (2 * shared) / Math.max(1, spoken.length + heard.length - 2) >= 0.6;
  });
}

// =========================================================================
// FLOATING CAPTIONS: a small always-on-top window with the latest lines
// =========================================================================

const CAN_FLOAT = "documentPictureInPicture" in window;
let liveFloatWin = null;

function updateFloatButton() {
  $("liveFloatBtn").classList.toggle("hidden", !CAN_FLOAT);
  $("liveFloatBtn").textContent = liveFloatWin ? "Captions: Floating" : "Float captions";
  $("liveFloatBtn").classList.toggle("off", !liveFloatWin);
}

function closeFloat() {
  const win = liveFloatWin;
  liveFloatWin = null;
  if (win) {
    try { win.close(); } catch {}
  }
  updateFloatButton();
}

async function toggleFloat() {
  if (liveFloatWin) {
    closeFloat();
    return;
  }
  let win;
  try {
    win = await window.documentPictureInPicture.requestWindow({ width: 480, height: 200 });
  } catch {
    toast("The floating window could not be opened");
    return;
  }
  const doc = win.document;
  const style = doc.createElement("style");
  style.textContent = `
    html, body { margin: 0; height: 100%; background: #0d1530; color: #fff; overflow: hidden;
      font-family: -apple-system, "Segoe UI", Roboto, "Noto Sans TC", sans-serif; }
    body { display: flex; flex-direction: column; justify-content: flex-end; padding: 10px 14px; box-sizing: border-box; }
    .prev { color: #9fb0dd; font-size: 15px; line-height: 1.35; margin-bottom: 6px; }
    .now { font-size: 24px; font-weight: 700; line-height: 1.3; }
    .src { color: #7f8db5; font-size: 13px; line-height: 1.35; margin-top: 6px; }
    .prev, .now, .src { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; }
    .prev { -webkit-line-clamp: 2; } .now { -webkit-line-clamp: 3; } .src { -webkit-line-clamp: 2; }`;
  doc.head.append(style);
  doc.title = "Live captions";
  ["prev", "now", "src"].forEach((name) => {
    const line = doc.createElement("div");
    line.className = name;
    line.id = name;
    line.dir = "auto";
    doc.body.append(line);
  });
  win.addEventListener("pagehide", () => {
    if (liveFloatWin === win) {
      liveFloatWin = null;
      updateFloatButton();
    }
  });
  liveFloatWin = win;
  updateFloatButton();
  renderFloat();
}

function renderFloat() {
  if (!liveFloatWin) return;
  const doc = liveFloatWin.document;
  const lines = liveSegments.filter((seg) => !seg.waiting && (seg.dst || seg.draft));
  const last = lines[lines.length - 1];
  const before = lines[lines.length - 2];
  const nowDst = $("liveNowDst").textContent.trim();
  const nowSrc = $("liveNowSrc").textContent.trim();
  const talking = Boolean(nowDst);
  // While someone is talking: the line before on top, the running translation large.
  const text = (seg) => (seg ? seg.dst || seg.draft || "" : "");
  doc.getElementById("prev").textContent = talking ? text(last) : text(before);
  doc.getElementById("now").textContent = talking ? nowDst : text(last) || "Waiting for speech…";
  doc.getElementById("src").textContent = talking ? nowSrc : last ? last.src : "";
}

// =========================================================================
// SAVED CONVERSATIONS: every Live session is kept in History
// =========================================================================

const SESSIONS_KEY = "tr_sessions";
const SESSIONS_MAX = 15;
let sessions = [];
try {
  sessions = JSON.parse(localStorage.getItem(SESSIONS_KEY)) || [];
} catch {
  sessions = [];
}
let liveSessionId = null;
let liveSessionAt = 0;
let sessionSaveTimer = null;

function persistSessions() {
  for (;;) {
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
      return;
    } catch {
      if (sessions.length <= 1) return;
      sessions.pop(); // storage is full: let the oldest conversation go
    }
  }
}

function saveLiveSession() {
  clearTimeout(sessionSaveTimer);
  const lines = currentLiveLines();
  if (!lines.length) return;
  if (!liveSessionId) {
    liveSessionId = "s" + Date.now();
    liveSessionAt = Date.now();
  }
  const slim = (lang) => ({ code: lang.code, name: lang.name, flag: lang.flag });
  const record = {
    id: liveSessionId,
    at: liveSessionAt,
    a: slim(src),
    b: slim(dst),
    seconds: liveSeconds,
    lines: lines.slice(-600).map((line) => ({ who: line.who, src: line.src, dst: line.dst }))
  };
  sessions = [record, ...sessions.filter((item) => item.id !== record.id)].slice(0, SESSIONS_MAX);
  persistSessions();
  renderSessions();
}
saveLiveSession.cancel = () => clearTimeout(sessionSaveTimer);

function queueSessionSave() {
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(saveLiveSession, 1500);
}

function deleteSession(id) {
  sessions = sessions.filter((item) => item.id !== id);
  if (id === liveSessionId) liveSessionId = null;
  persistSessions();
  renderSessions();
}

function renderSessions() {
  const list = $("sessionList");
  list.textContent = "";
  $("sessionBlock").classList.toggle("hidden", !sessions.length);
  sessions.forEach((record) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "session-item";
    const when = new Date(record.at);
    const title = document.createElement("strong");
    title.textContent =
      when.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
      ", " +
      when.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) +
      ` · ${record.a.name} ⇄ ${record.b.name}`;
    const sub = document.createElement("span");
    sub.dir = "auto";
    sub.textContent = `${record.lines.length} ${record.lines.length === 1 ? "line" : "lines"} · ${record.lines[0].src}`;
    item.append(title, sub);
    item.onclick = () =>
      openSummary(
        {
          key: record.id,
          lines: record.lines,
          a: byCodeOrNull(record.a.code) || record.a,
          b: byCodeOrNull(record.b.code) || record.b,
          seconds: record.seconds,
          at: record.at,
          stored: true
        },
        "transcript"
      );
    list.append(item);
  });
}

window.addEventListener("pagehide", saveLiveSession);
renderSessions();

// =========================================================================
// IMAGE TRANSLATION: a photo, screenshot or pasted image
// =========================================================================

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Shrinks a photo so it uploads fast: at most 1600 px on its long side, as JPEG.
async function shrinkImage(file) {
  let picture;
  try {
    picture = await createImageBitmap(file);
  } catch {
    picture = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("That image could not be opened."));
      img.src = URL.createObjectURL(file);
    });
  }
  const scale = Math.min(1, 1600 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("That image could not be read."))), "image/jpeg", 0.85);
  });
}

// ---- Reading a photo on the device (Tesseract), when Gemini is off or out of quota ----
const OCR_CODES = {
  en: "eng", "zh-TW": "chi_tra", "zh-CN": "chi_sim", ja: "jpn", ko: "kor", id: "ind", ms: "msa", th: "tha", vi: "vie",
  fil: "fil", hi: "hin", ar: "ara", es: "spa", pt: "por", fr: "fra", de: "deu", it: "ita", nl: "nld", ru: "rus", tr: "tur"
};
const OCR_DATA = "https://cdn.jsdelivr.net/npm/@tesseract.js-data"; // one reading pack per language, 2 to 12 MB, kept by the browser

async function readImageOnDevice(blob, lang) {
  const code = OCR_CODES[lang.code];
  if (!code) throw new Error(`Photos in ${lang.name} cannot be read on this device.`);
  const mod = await import("./vendor/tesseract/tesseract.esm.min.js");
  const createWorker = mod.createWorker || (mod.default && mod.default.createWorker);
  const base = new URL("./vendor/tesseract/", location.href).href;
  const worker = await createWorker(code, 1, {
    workerPath: base + "worker.min.js",
    corePath: base,
    langPath: `${OCR_DATA}/${code}/4.0.0_best_int`,
    errorHandler() {}, // failures come back through the promise; without this they are also thrown loose
    logger(m) {
      if (m.status === "recognizing text") $("goLabel").textContent = `Reading… ${Math.round((m.progress || 0) * 100)}%`;
      else if (/language|traineddata/.test(m.status || "")) $("goLabel").textContent = "Getting the reading pack…";
    }
  });
  try {
    const { data } = await worker.recognize(blob);
    // the reader puts a space between Chinese, Japanese and Korean characters
    return String(data.text || "")
      .replace(/([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af，。、！？：；「」（）])[ \t]+(?=[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af，。、！？：；「」（）])/g, "$1")
      .replace(/[ \t]+\n/g, "\n")
      .trim();
  } finally {
    try { await worker.terminate(); } catch {}
  }
}

async function translateImageOnDevice(blob) {
  const reading = concreteSrc(); // the reader has to be told the language
  const text = await readImageOnDevice(blob, reading);
  if (!text) return { text: "", translation: "" };
  const from = reading.code === dst.code ? concreteSrc() : reading;
  const lines = [];
  for (const line of text.split("\n")) {
    const out = line.trim() ? await translateOnDevice(line, from, dst, true) : "";
    if (out === null) {
      throw new Error("The text was read, but this language pair is not on this device yet (Profile › Offline packs).");
    }
    lines.push(out);
  }
  return {
    text,
    translation: lines.join("\n"),
    note: "Read and translated on this device, without Gemini.",
    language: from.code,
    target: dst.code,
    onDevice: true
  };
}

let imageBusy = false;

async function translateImage(file) {
  if (imageBusy || !file) return;
  if (isRecording) {
    toast("Finish the current recording first");
    return;
  }
  imageBusy = true;
  $("go").disabled = true;
  $("goLabel").textContent = "Reading image…";
  $("r1Note").classList.add("hidden");
  try {
    const small = await shrinkImage(file);
    let res;
    try {
      res = await callTranslateApi({
        mode: "image",
        image: await blobToBase64(small),
        mimeType: "image/jpeg",
        from: src.code,
        to: dst.code,
        alt: src.auto ? concreteSrc().code : undefined,
        tone
      });
    } catch (err) {
      // Gemini is off, or out of quota: read the photo here instead
      if (!(err && (err.blocked || err.status === 429)) || !("Translator" in self)) throw err;
      res = await translateImageOnDevice(small);
    }
    if (!res.text) {
      toast("No readable text was found in that image");
      return;
    }
    if (src.auto) applyDetected(res);
    showVia(res.onDevice ? "device" : "gemini");
    $("r1Improve").classList.add("hidden");
    $("input").value = res.text;
    updateClearButton();
    $("r1Text").textContent = res.translation;
    $("r1Text").classList.remove("placeholder");
    $("r2Text").textContent = res.text;
    $("r2Text").classList.remove("placeholder");
    if (res.note) {
      $("r1Note").textContent = "💡 " + res.note;
      $("r1Note").classList.remove("hidden");
    }
    addHistory(res.text, res.translation);
  } catch (err) {
    toast((err && err.message) || "The image could not be translated");
  } finally {
    imageBusy = false;
    $("go").disabled = false;
    $("goLabel").textContent = "Translate";
  }
}

$("imageBtn").onclick = () => $("imageInput").click();
$("imageInput").addEventListener("change", () => {
  const file = $("imageInput").files[0];
  $("imageInput").value = "";
  translateImage(file);
});
// Pasting a screenshot into the text box translates it.
$("input").addEventListener("paste", (e) => {
  const items = (e.clipboardData && e.clipboardData.items) || [];
  for (const item of items) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      e.preventDefault();
      translateImage(item.getAsFile());
      return;
    }
  }
});

// =========================================================================
// FILE TRANSLATION: PDF, Word (.docx) and text files
// =========================================================================

const DOC_PIECE_CHARS = 6000;     // one request's worth of text
const DOC_MAX_CHARS = 120000;     // longest text document translated in one go
const DOC_MAX_PDF = 3 * 1024 * 1024;
const DOC_TEXT_TYPES = ["txt", "md", "markdown", "srt", "vtt", "csv", "log", "json", "html", "htm", "xml"];
let docJob = 0;
let docResult = "";
let docName = "document";
let docBlob = null;   // a translated Word file, when the original was one
let docExt = "md";    // what the Download button saves

// Reads one file out of a .zip (a .docx is a zip) without any library.
async function unzipEntry(buffer, wanted) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("That file is not a valid Word document.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < count && at + 46 <= buffer.byteLength; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(new Uint8Array(buffer, at + 46, nameLen));
    if (name === wanted) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = new Uint8Array(buffer, start, packed);
      if (method === 0) return data.slice().buffer;
      if (method !== 8 || typeof DecompressionStream !== "function") {
        throw new Error("This browser cannot open Word files. Save the document as PDF and try again.");
      }
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Response(stream).arrayBuffer();
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error("That file is not a valid Word document.");
}

// The text of a Word document, with headings and list items marked as Markdown.
async function docxToText(file) {
  const xml = new TextDecoder().decode(await unzipEntry(await file.arrayBuffer(), "word/document.xml"));
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const out = [];
  const paragraphs = doc.getElementsByTagNameNS(W, "p");
  for (const para of paragraphs) {
    let text = "";
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1 || child.namespaceURI !== W) continue;
        if (child.localName === "t") text += child.textContent;
        else if (child.localName === "tab") text += "\t";
        else if (child.localName === "br" || child.localName === "cr") text += "\n";
        else if (child.localName !== "pPr" && child.localName !== "rPr") walk(child);
      }
    };
    walk(para);
    text = text.trim();
    if (!text) continue;
    const styleNode = para.getElementsByTagNameNS(W, "pStyle")[0];
    const style = styleNode ? styleNode.getAttributeNS(W, "val") || styleNode.getAttribute("w:val") || "" : "";
    const heading = /^(?:Heading|berschrift|Titre)?\s*([1-6])$/i.exec(style.replace(/^Heading/i, "Heading "));
    if (/^title$/i.test(style)) text = "# " + text;
    else if (/^heading/i.test(style) && heading) text = "#".repeat(Number(heading[1])) + " " + text;
    else if (para.getElementsByTagNameNS(W, "numPr").length) text = "- " + text;
    out.push(text);
  }
  return out.join("\n\n");
}

// Splits a long text at paragraph breaks into pieces small enough for one request.
function splitIntoPieces(text) {
  const pieces = [];
  let current = "";
  const push = () => {
    if (current.trim()) pieces.push(current.trim());
    current = "";
  };
  text.split(/\n{2,}/).forEach((para) => {
    let rest = para;
    while (rest.length > DOC_PIECE_CHARS) {
      // one enormous paragraph: cut at a line or sentence end where possible
      const window_ = rest.slice(0, DOC_PIECE_CHARS);
      const cut = Math.max(window_.lastIndexOf("\n"), window_.lastIndexOf(". "), window_.lastIndexOf("。")) + 1 || DOC_PIECE_CHARS;
      push();
      pieces.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut);
    }
    if (current.length + rest.length + 2 > DOC_PIECE_CHARS) push();
    current += (current ? "\n\n" : "") + rest;
  });
  push();
  return pieces;
}

// A small Markdown reader: headings, lists, tables, bold and paragraphs.
function renderMarkdownInto(holder, markdown) {
  holder.textContent = "";
  const inline = (node, text) => {
    String(text).split(/(\*\*[^*]+\*\*)/).forEach((bit) => {
      if (/^\*\*[^*]+\*\*$/.test(bit)) {
        const strong = document.createElement("strong");
        strong.textContent = bit.slice(2, -2);
        node.append(strong);
      } else if (bit) {
        node.append(bit);
      }
    });
  };
  let list = null;
  let table = null;
  let para = null;
  const close = () => {
    list = null;
    table = null;
    para = null;
  };
  String(markdown || "").split("\n").forEach((raw) => {
    const line = raw.trimEnd();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (!line.trim()) {
      close();
    } else if (heading) {
      close();
      const h = document.createElement(heading[1].length === 1 ? "h2" : heading[1].length === 2 ? "h3" : "h4");
      h.dir = "auto";
      inline(h, heading[2]);
      holder.append(h);
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) return; // the |---|---| row
      if (!table) {
        close();
        table = document.createElement("table");
        holder.append(table);
      }
      const row = document.createElement("tr");
      line.trim().slice(1, -1).split("|").forEach((cell) => {
        const td = document.createElement(table.rows.length ? "td" : "th");
        td.dir = "auto";
        inline(td, cell.trim());
        row.append(td);
      });
      table.append(row);
    } else if (item) {
      if (!list) {
        close();
        list = document.createElement("ul");
        holder.append(list);
      }
      const li = document.createElement("li");
      li.dir = "auto";
      inline(li, item[1]);
      list.append(li);
    } else {
      if (!para) {
        close();
        para = document.createElement("p");
        para.dir = "auto";
        holder.append(para);
      } else {
        para.append(document.createElement("br"));
      }
      inline(para, line);
    }
  });
}

// The text of a PDF, read in the browser (pdf.js). Empty for a scanned PDF.
async function pdfToText(file) {
  const pdfjs = await import("./vendor/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", location.href).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...PDF_EXTRAS }).promise;
  const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
  const join = (a, b) => (!a ? b : cjk.test(a[a.length - 1]) || cjk.test(b[0] || "") || a.endsWith("-") ? a + b : a + " " + b);
  const paragraphs = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    let line = "";
    let para = "";
    let lastY = null;
    let lastH = 10;
    const endLine = () => {
      if (line.trim()) para = join(para, line.trim());
      line = "";
    };
    const endPara = () => {
      endLine();
      if (para) paragraphs.push(para);
      para = "";
    };
    for (const item of content.items) {
      if (typeof item.str !== "string") continue;
      const y = item.transform[5];
      const h = item.height || lastH;
      if (lastY !== null && Math.abs(y - lastY) > h * 1.9) endPara();
      else if (lastY !== null && Math.abs(y - lastY) > h * 0.5) endLine();
      line += item.str;
      if (item.hasEOL) endLine();
      if (item.str.trim()) {
        lastY = y;
        lastH = h;
      }
    }
    endPara();
  }
  return paragraphs.join("\n\n");
}

// Translates a document line by line with the device's translator, keeping the
// Markdown marks (headings, bullets, table bars) where they were.
async function translateDocOnDevice(text, from, to, job) {
  const lines = text.split("\n");
  const total = lines.filter((line) => line.trim()).length || 1;
  const out = [];
  let done = 0;
  const say = async (piece) => {
    if (!piece.trim()) return piece;
    const parts = piece.length > 1200 ? piece.match(/[^.!?。！？]+[.!?。！？]*\s*/g) || [piece] : [piece];
    let result = "";
    for (const part of parts) {
      const got = part.trim() ? await translateOnDevice(part, from, to, true) : part;
      result += got === null ? part : got + (/\s$/.test(part) && !/\s$/.test(got) ? " " : "");
    }
    return result.trim();
  };
  for (const line of lines) {
    if (job !== docJob) return null;
    if (!line.trim() || /^\s*\|[\s:|-]+\|\s*$/.test(line)) {
      out.push(line);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split("|");
      const turned = [];
      for (const cell of cells) turned.push(" " + (await say(cell.trim())) + " ");
      out.push("|" + turned.join("|") + "|");
    } else {
      const parts = /^(\s*(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+|>\s+)?)([\s\S]*)$/.exec(line);
      out.push(parts[1] + (await say(parts[2])));
    }
    done += 1;
    if (done % 5 === 0 || done === total) {
      $("docStatus").textContent = `Translating on this device… ${Math.round((done / total) * 100)}%`;
      docResult = out.join("\n");
      if (done % 25 === 0) renderMarkdownInto($("docBody"), docResult);
    }
  }
  return out.join("\n");
}

// Which languages a document goes between when it is translated on the device.
async function devicePairFor(sample, wait, turn) {
  if (geminiUse === "polish" || !("Translator" in self)) return null;
  if (turn && turn.swapped) return (await getDeviceTranslator(turn.from, turn.to, wait)) ? turn : null;
  let from = src;
  if (src.auto) {
    from = await detectOnDevice(sample.slice(0, 600));
    if (!from) return null;
  }
  const to = from.code === dst.code ? concreteSrc() : dst;
  if (from.code === to.code) return null;
  return (await getDeviceTranslator(from, to, wait)) ? { from, to } : null;
}

// ---- Keeping a document's own format --------------------------------------

// Translates a list of paragraphs or lines one for one: on the device when it can,
// otherwise through Gemini in batches that come back with the same number of lines.
let docTarget = null; // the language the open file was translated into

// A file that is already in the language on the right is translated into the one on
// the left (a Chinese file with English → Chinese chosen comes back in English).
function fileDirection(sample) {
  if (!src.auto && guessLanguageByScript(sample) === dst.code) return { from: dst, to: src, swapped: true };
  return { from: src, to: dst, swapped: false };
}

async function translateUnits(texts, job) {
  const out = new Array(texts.length).fill("");
  if (!texts.length) return out;
  const sample = [...texts].sort((a, b) => b.length - a.length).slice(0, 12).join(" ");
  const turn = fileDirection(sample);
  docTarget = turn.to;
  const pair = await devicePairFor(sample, geminiUse === "never", turn);
  if (pair) {
    for (let n = 0; n < texts.length; n++) {
      if (job !== docJob) return null;
      const got = await translateOnDevice(texts[n], pair.from, pair.to, true);
      out[n] = got === null ? texts[n] : got;
      if (n % 5 === 4 || n === texts.length - 1) $("docStatus").textContent = `Translating on this device… ${Math.round(((n + 1) / texts.length) * 100)}%`;
    }
    return out;
  }
  if (geminiUse === "never") {
    throw new Error("This language pair is not on this device yet. Download it in Profile › Offline packs.");
  }
  if (texts.join("").length > DOC_MAX_CHARS) {
    throw new Error(`That document is too long (${Math.round(texts.join("").length / 1000)}k characters; the limit is ${DOC_MAX_CHARS / 1000}k). Split it and try again.`);
  }
  const base = { mode: "lines", from: turn.from.code, to: turn.to.code, tone };
  // one request, or the same lines in two halves if the count came back wrong
  const ask = async (from, to) => {
    if (job !== docJob) return;
    try {
      const res = await documentRequest({ ...base, lines: texts.slice(from, to) }, job);
      (res.items || []).forEach((line, n) => { out[from + n] = line; });
    } catch (err) {
      if (!(err && err.status === 502) || to - from < 2) {
        if (to - from > 1 || !(err && err.status === 502)) throw err;
        out[from] = texts[from]; // a single line Gemini would not return: left as it was
        return;
      }
      const mid = Math.ceil((from + to) / 2);
      await ask(from, mid);
      await ask(mid, to);
    }
  };
  let start = 0;
  while (start < texts.length) {
    if (job !== docJob) return null;
    let end = start;
    let size = 0;
    while (end < texts.length && end - start < 40 && (end === start || size + texts[end].length <= 5000)) {
      size += texts[end].length;
      end += 1;
    }
    $("docStatus").textContent = `Translating into ${turn.to.name}… ${Math.round((start / texts.length) * 100)}%`;
    await ask(start, end);
    start = end;
  }
  return job === docJob ? out : null;
}

// --- reading and rewriting a .zip (a Word file is one) ---
function zipEntries(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("That file is not a valid Word document.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = [];
  for (let n = 0; n < count && at + 46 <= buffer.byteLength; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const nameBytes = new Uint8Array(buffer.slice(at + 46, at + 46 + nameLen));
    entries.push({
      name: new TextDecoder().decode(nameBytes),
      nameBytes,
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      time: view.getUint16(at + 12, true),
      date: view.getUint16(at + 14, true),
      crc: view.getUint32(at + 16, true),
      csize: view.getUint32(at + 20, true),
      usize: view.getUint32(at + 24, true),
      start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    });
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

async function zipEntryBytes(buffer, entry) {
  const data = new Uint8Array(buffer, entry.start, entry.csize);
  if (entry.method === 0) return data.slice();
  if (entry.method !== 8 || typeof DecompressionStream !== "function") {
    throw new Error("This browser cannot open Word files. Save the document as PDF and try again.");
  }
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
}

let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// The same zip with some files replaced; everything else is copied untouched.
async function rebuildZip(buffer, entries, replaced, type) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    let data = new Uint8Array(buffer, entry.start, entry.csize);
    let { method, crc, usize } = entry;
    if (replaced.has(entry.name)) {
      const raw = replaced.get(entry.name);
      crc = crc32(raw);
      usize = raw.length;
      if (typeof CompressionStream === "function") {
        data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
        method = 8;
      } else {
        data = raw;
        method = 0;
      }
    }
    const flags = entry.flags & 0x0800; // only "the name is UTF-8" is kept
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, flags, true);
    head.setUint16(8, method, true);
    head.setUint16(10, entry.time, true);
    head.setUint16(12, entry.date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true);
    head.setUint32(22, usize, true);
    head.setUint16(26, entry.nameBytes.length, true);
    parts.push(head.buffer, entry.nameBytes, data);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, flags, true);
    dir.setUint16(10, method, true);
    dir.setUint16(12, entry.time, true);
    dir.setUint16(14, entry.date, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, data.length, true);
    dir.setUint32(24, usize, true);
    dir.setUint16(28, entry.nameBytes.length, true);
    dir.setUint32(42, offset, true);
    central.push(dir.buffer, entry.nameBytes);
    offset += 30 + entry.nameBytes.length + data.length;
  }
  const dirSize = central.reduce((sum, part) => sum + part.byteLength, 0);
  const tail = new DataView(new ArrayBuffer(22));
  tail.setUint32(0, 0x06054b50, true);
  tail.setUint16(8, entries.length, true);
  tail.setUint16(10, entries.length, true);
  tail.setUint32(12, dirSize, true);
  tail.setUint32(16, offset, true);
  return new Blob([...parts, ...central, tail.buffer], { type });
}

// Shares a translated paragraph out over the pieces the original was written in,
// in the same proportions, so bold or coloured parts stay roughly where they were.
function spreadOverRuns(text, lengths) {
  const total = lengths.reduce((sum, n) => sum + n, 0);
  const filled = lengths.map(() => "");
  const last = lengths.reduce((found, n, i) => (n > 0 ? i : found), -1);
  if (last < 0 || !total) return filled;
  const spaced = /\s/.test(text) && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text);
  const tokens = spaced ? text.match(/\S+\s*|\s+/g) || [text] : Array.from(text);
  let used = 0;
  let k = 0;
  let before = 0;
  lengths.forEach((len, i) => {
    if (!len) return;
    before += len;
    const until = i === last ? Infinity : Math.round((text.length * before) / total);
    while (k < tokens.length && (used < until || i === last) && (i === last || used + tokens[k].length / 2 <= until)) {
      filled[i] += tokens[k];
      used += tokens[k].length;
      k += 1;
    }
  });
  return filled;
}

// ---- PDF: same pages, translated text in the same places -----------------------
const PDF_SCALE = 2;      // pages are redrawn at twice their size, for sharp text
// Many Chinese, Japanese and Korean PDFs name a standard character map or font and
// do not carry it; without these two folders their text cannot be read or drawn.
const PDF_EXTRAS = {
  cMapUrl: new URL("./vendor/cmaps/", location.href).href,
  cMapPacked: true,
  standardFontDataUrl: new URL("./vendor/standard_fonts/", location.href).href
};
const PDF_MAX_PAGES = 40;  // the most pages translated in one go
const PDF_ASK_PAGES = 12;  // a longer PDF asks which pages to translate
const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

// The pieces of text on a page, grouped into blocks (a paragraph, a heading, a table cell).
// The start of a list item: a bullet, "1.", "(a)", "一、" and the like.
const LIST_MARK_RE = /^\s*(?:[•●○■□▪◦·‣⁃*\uf0b7\uf0a7\uf0d8]\s*|[-–—]\s+|\(?\d{1,3}[.)]\s+|\d{1,3}、|\(?[a-zA-Z][.)]\s+|[（(]?[一二三四五六七八九十]{1,3}[)）、.．]|[①-⑳])/;

// Looks at a small picture of the page: is there a ruled line, or a change of
// background colour, between two lines of text (as between two rows of a table)?
function pageProbe(image, ratio) {
  const { data, width, height } = image;
  const at = (x, y) => {
    const col = Math.min(width - 1, Math.max(0, Math.round(x * ratio)));
    const row = Math.min(height - 1, Math.max(0, Math.round(y * ratio)));
    return (row * width + col) * 4;
  };
  const STEPS = 24;
  // (x0..x1: the two lines' extent; base and size: the upper line; nextTop: where the lower line's letters begin)
  return (x0, x1, base, size, nextTop) => {
    // the background behind the upper line: the commonest colour across it
    const tally = new Map();
    [0.25, 0.5, 0.75].forEach((up) => {
      for (let k = 0; k <= STEPS; k++) {
        const i = at(x0 + ((x1 - x0) * k) / STEPS, base - size * up);
        const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
        const seen = tally.get(key);
        if (seen) seen.n += 1;
        else tally.set(key, { n: 1, i });
      }
    });
    const back = [...tally.values()].sort((a, b) => b.n - a.n)[0].i;
    const from = Math.round((base + size * 0.05) * ratio);
    const to = Math.max(from, Math.round(nextTop * ratio));
    for (let row = from; row <= to; row++) {
      let changed = 0;
      for (let k = 0; k <= STEPS; k++) {
        const i = at(x0 + ((x1 - x0) * k) / STEPS, row / ratio);
        if (Math.abs(data[i] - data[back]) + Math.abs(data[i + 1] - data[back + 1]) + Math.abs(data[i + 2] - data[back + 2]) > 30) changed++;
      }
      if (changed >= (STEPS + 1) * 0.7) return true;
    }
    return false;
  };
}

function pdfBlocks(items, viewport, util, ruleBetween) {
  const runs = [];
  items.forEach((item) => {
    if (typeof item.str !== "string" || !item.str.trim()) return;
    const m = util.transform(viewport.transform, item.transform);
    if (Math.abs(m[1]) > Math.abs(m[0]) * 0.05) return; // rotated text is left as it is
    const size = Math.abs(m[3]);
    if (size < 4) return;
    // a font the PDF leans over to look italic (usual for Chinese fonts, which have no italic) is still upright text
    const slant = Math.abs(m[2]) > size * 0.08;
    runs.push({ x: m[4], base: m[5], w: item.width * viewport.scale, size, str: item.str, font: item.fontName, slant });
  });
  runs.sort((a, b) => (Math.abs(a.base - b.base) > Math.min(a.size, b.size) * 0.45 ? a.base - b.base : a.x - b.x));
  // 1. pieces on one line with no wide gap between them
  const segments = [];
  runs.forEach((run) => {
    const last = segments[segments.length - 1];
    const sameLine = last && Math.abs(last.base - run.base) <= Math.min(last.size, run.size) * 0.45;
    const gap = last ? run.x - (last.x + last.w) : 0;
    if (sameLine && gap < last.size * 1.2 && gap > -last.size * 0.6 && Math.abs(last.size - run.size) < last.size * 0.2) {
      const spaced = gap > last.size * 0.18 && !/\s$/.test(last.str) && !/^\s/.test(run.str) && !(CJK_RE.test(last.str.slice(-1)) && CJK_RE.test(run.str[0]));
      last.str += (spaced ? " " : "") + run.str;
      last.w = run.x + run.w - last.x;
    } else {
      segments.push({ ...run });
    }
  });
  // 2. lines stacked under each other with the same left edge and size: one block
  const blocks = [];
  // a line that follows a bullet drawn on its own starts a list item
  segments.forEach((seg) => {
    seg.item = LIST_MARK_RE.test(seg.str) || segments.some((mark) => {
      const gap = seg.x - (mark.x + mark.w);
      return mark !== seg && Math.abs(mark.base - seg.base) < seg.size * 0.3 && gap > 0 && gap < seg.size * 4 &&
        mark.str.trim().length <= 3 && (!/\p{L}/u.test(mark.str) || LIST_MARK_RE.test(mark.str + " "));
    });
  });
  segments.forEach((seg) => {
    const home = seg.item ? null : blocks.find((b) => {
      const drop = seg.base - b.lastBase;
      if (!(
        Math.abs(seg.size - b.size) < b.size * 0.15 &&
        drop > b.size * 0.7 && drop < b.size * 1.75 &&
        seg.x > b.x - b.size * 1.5 && seg.x < b.x + b.size * 3 &&
        seg.x < b.x + b.w
      )) return false;
      // the same spacing as the lines already in the block
      if (b.pitch && Math.abs(drop - b.pitch) > b.pitch * 0.2) return false;
      // the line above stopped early although this line's first word would have fitted: a new paragraph, row or entry
      const firstWord = CJK_RE.test(seg.str[0]) ? seg.size * 2.5 : Math.min(seg.w, ((seg.str.trim().split(/\s+/)[0] || "").length + 1) * seg.size * 0.5);
      if (b.lastW + firstWord < Math.max(b.maxW, seg.w) * 0.97) return false;
      // a ruled line or a change of background between them: two rows of a table
      if (ruleBetween && ruleBetween(Math.min(b.x, seg.x), Math.max(b.x + b.w, seg.x + seg.w), b.lastBase, b.size, seg.base - seg.size * 0.78)) return false;
      return true;
    });
    if (home) {
      if (!home.pitch) home.pitch = seg.base - home.lastBase;
      home.lastW = seg.w;
      home.maxW = Math.max(home.maxW, seg.w);
      const joinNoSpace = CJK_RE.test(home.text.slice(-1)) || CJK_RE.test(seg.str[0]) || home.text.endsWith("-");
      home.text += (joinNoSpace ? "" : " ") + seg.str.trim();
      home.w = Math.max(home.x + home.w, seg.x + seg.w) - Math.min(home.x, seg.x);
      home.x = Math.min(home.x, seg.x);
      home.lastBase = seg.base;
      home.lines += 1;
    } else {
      blocks.push({ x: seg.x, top: seg.base - seg.size * 0.95, lastBase: seg.base, w: seg.w, lastW: seg.w, maxW: seg.w, size: seg.size, text: seg.str.trim(), lines: 1, font: seg.font, slant: seg.slant });
    }
  });
  blocks.forEach((b) => {
    b.bottom = b.lastBase + b.size * 0.32;
  });
  blocks.forEach((b) => {
    b.keep = !/\p{L}/u.test(b.text); // numbers and symbols only: left exactly as printed
  });
  return blocks;
}

function wrapForCanvas(ctx, text, width) {
  const tokens = CJK_RE.test(text) ? text.match(/[A-Za-z0-9][A-Za-z0-9.,%:/@_'-]*\s*|[\s\S]/g) || [text] : text.match(/\S+\s*/g) || [text];
  const lines = [];
  let line = "";
  tokens.forEach((token) => {
    // a line never starts with a closing mark such as "。" or "，": it stays with the line above
    if (line && /^[，。、；：！？）」』】〉》”’％%,.;:!?)\]]/.test(token)) {
      line += token;
      return;
    }
    if (line && ctx.measureText((line + token).trimEnd()).width > width) {
      lines.push(line.trimEnd());
      line = token.trimStart();
    } else {
      line += token;
    }
  });
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

// Covers a block's original text and writes the translation in its place.
function paintBlock(ctx, block, text, roomRight, centred) {
  const pad = block.pad || Math.max(1, block.size * 0.08);
  const left = Math.max(0, Math.floor(block.x - pad));
  const top = Math.max(0, Math.floor(block.top - pad));
  const width = Math.ceil(block.w + pad * 2);
  const height = Math.ceil(block.bottom - block.top + pad * 2);
  // paper colour: the commonest colour in the block; ink colour: the pixel that differs most from it
  const sample = ctx.getImageData(left, top, Math.min(width, 320), Math.min(height, Math.ceil(block.size * 1.3))).data;
  const tally = new Map();
  for (let i = 0; i < sample.length; i += 12) {
    const key = ((sample[i] >> 3) << 10) | ((sample[i + 1] >> 3) << 5) | (sample[i + 2] >> 3);
    const seen = tally.get(key);
    if (seen) seen.n += 1;
    else tally.set(key, { n: 1, rgb: [sample[i], sample[i + 1], sample[i + 2]] });
  }
  const paper = [...tally.values()].sort((a, b) => b.n - a.n)[0].rgb;
  let ink = [20, 20, 20];
  let far = 0;
  for (let i = 0; i < sample.length; i += 16) {
    const d = Math.abs(sample[i] - paper[0]) + Math.abs(sample[i + 1] - paper[1]) + Math.abs(sample[i + 2] - paper[2]);
    if (d > far) {
      far = d;
      ink = [sample[i], sample[i + 1], sample[i + 2]];
    }
  }
  // the patch that hides the original text stops short of a ruled line above or below it
  let eraseTop = top;
  let eraseBottom = Math.min(ctx.canvas.height, top + height);
  if (width > 4 && height > 4) {
    const area = ctx.getImageData(left, top, Math.min(width, ctx.canvas.width - left), eraseBottom - top);
    const ruled = (row) => {
      let off = 0;
      let all = 0;
      for (let col = 0; col < area.width; col += 2) {
        const i = (row * area.width + col) * 4;
        all++;
        if (Math.abs(area.data[i] - paper[0]) + Math.abs(area.data[i + 1] - paper[1]) + Math.abs(area.data[i + 2] - paper[2]) > 48) off++;
      }
      return off >= all * 0.85;
    };
    const firstBase = Math.round(block.top + block.size * 0.95 - top);
    const lastBase = Math.round(block.lastBase - top);
    for (let row = Math.min(area.height - 1, lastBase + Math.round(block.size * 0.1)); row < area.height; row++) {
      if (ruled(row)) {
        eraseBottom = top + row;
        break;
      }
    }
    for (let row = Math.max(0, firstBase - Math.round(block.size * 0.8)); row >= 0; row--) {
      if (ruled(row)) {
        eraseTop = top + row + 1;
        break;
      }
    }
  }
  ctx.fillStyle = `rgb(${paper[0]}, ${paper[1]}, ${paper[2]})`;
  ctx.fillRect(left, eraseTop, width, eraseBottom - eraseTop);
  // a one-line block may run on to the right as far as there is room (up to the next
  // ruled line, such as the edge of a table cell); a paragraph keeps its width
  let clear = roomRight;
  if (!centred && block.lines === 1 && roomRight > block.w + 6) {
    const startX = Math.ceil(block.x + block.w + 3);
    const span = Math.floor(Math.min(block.x + roomRight, ctx.canvas.width - 1) - startX);
    const rows = Math.max(2, Math.ceil(block.bottom - block.top));
    if (span > 2) {
      const strip = ctx.getImageData(startX, Math.max(0, Math.floor(block.top)), span, rows).data;
      for (let dx = 0; dx < span; dx++) {
        let off = 0;
        for (let dy = 0; dy < rows; dy += 2) {
          const i = (dy * span + dx) * 4;
          if (Math.abs(strip[i] - paper[0]) + Math.abs(strip[i + 1] - paper[1]) + Math.abs(strip[i + 2] - paper[2]) > 48) off++;
        }
        if (off >= Math.ceil(rows / 2) * 0.8) {
          clear = startX + dx - block.x - block.size * 0.25;
          break;
        }
      }
    }
  }
  const room = centred ? Math.max(block.w, ctx.canvas.width * 0.84) : block.lines === 1 ? Math.max(block.w, clear) : block.w;
  let size = block.size;
  let lines = [];
  for (let attempt = 0; attempt < 12; attempt++) {
    ctx.font = `${block.italic ? "italic " : ""}${block.bold ? "700 " : ""}${size}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Noto Sans CJK TC", "Segoe UI", system-ui, sans-serif`;
    lines = wrapForCanvas(ctx, text, room);
    const tall = lines.length * size * 1.22;
    if (lines.length <= block.lines || tall <= block.bottom - block.top + size * 0.3 || size <= block.size * 0.55) break;
    size *= 0.93;
  }
  ctx.fillStyle = `rgb(${ink[0]}, ${ink[1]}, ${ink[2]})`;
  ctx.textBaseline = "alphabetic";
  const step = block.lines > 1 ? Math.min(size * 1.3, (block.lastBase - (block.top + block.size * 0.95)) / (block.lines - 1) || size * 1.22) : size * 1.22;
  const middle = block.x + block.w / 2;
  lines.forEach((line, n) => {
    const x = centred ? Math.max(0, middle - ctx.measureText(line).width / 2) : block.x;
    ctx.fillText(line, x, block.top + size * 0.95 + n * Math.max(step, size * 1.12));
  });
}

// A PDF made of one picture per page (JPEG), at the original page sizes.
function pdfFromPages(pages) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const add = (data) => {
    const bytes = typeof data === "string" ? enc.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id, body, stream) => {
    offsets[id] = length;
    add(`${id} 0 obj\n${body}\n`);
    if (stream) {
      add("stream\n");
      add(stream);
      add("\nendstream\n");
    }
    add("endobj\n");
  };
  add("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  const kids = pages.map((_, n) => `${3 + n * 3} 0 R`).join(" ");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  pages.forEach((page, n) => {
    const id = 3 + n * 3;
    const draw = `q ${page.w.toFixed(2)} 0 0 ${page.h.toFixed(2)} 0 0 cm /Im0 Do Q`;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.w.toFixed(2)} ${page.h.toFixed(2)}] /Contents ${id + 1} 0 R /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> >>`);
    object(id + 1, `<< /Length ${draw.length} >>`, enc.encode(draw));
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${page.pxW} /Height ${page.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>`, page.jpeg);
  });
  const count = 3 + pages.length * 3;
  const xref = length;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) add(String(offsets[id]).padStart(10, "0") + " 00000 n \n");
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}

// Returns false when the PDF has no text to work with (a scan), so the caller can
// fall back to plain translation.
// Some PDFs carry text that cannot be read back: their fonts use private codes (common
// in textbooks printed with zhuyin), so the letters come out as rare or control
// characters. A scanned page has no text at all. Such pages are read as pictures.
function textLooksBroken(text) {
  const letters = text.replace(/[\s\d]/g, "");
  if (letters.length < 8) return true;
  const odd = (letters.match(/[\u0000-\u001f\u2500-\u257f\u3400-\u4dbf\ue000-\uf8ff\ufffd]/g) || []).length;
  return odd / letters.length > 0.03;
}

// A long PDF: ask which pages to translate. Resolves with [first, last], or null
// when another file is opened meanwhile.
function choosePages(total, job) {
  return new Promise((resolve) => {
    const body = $("docBody");
    body.textContent = "";
    const box = document.createElement("div");
    box.className = "page-pick";
    const say = document.createElement("p");
    say.textContent = `This PDF has ${total} pages. Choose up to ${PDF_MAX_PAGES} pages to translate.`;
    const row = document.createElement("div");
    row.className = "page-pick-row";
    const field = (id, value) => {
      const input = document.createElement("input");
      input.type = "number";
      input.id = id;
      input.min = "1";
      input.max = String(total);
      input.value = String(value);
      input.inputMode = "numeric";
      return input;
    };
    const from = field("pickFrom", 1);
    const to = field("pickTo", Math.min(total, 10));
    const go = document.createElement("button");
    go.type = "button";
    go.className = "v-btn";
    go.id = "pickGo";
    go.textContent = "Translate these pages";
    row.append("Pages ", from, " to ", to);
    box.append(say, row, go);
    body.append(box);
    $("docStatus").textContent = "Choose the pages to translate.";
    const watch = setInterval(() => {
      if (job !== docJob) {
        clearInterval(watch);
        resolve(null);
      }
    }, 400);
    go.addEventListener("click", () => {
      let first = Math.max(1, Math.min(total, parseInt(from.value, 10) || 1));
      let last = Math.max(1, Math.min(total, parseInt(to.value, 10) || first));
      if (last < first) [first, last] = [last, first];
      if (last - first + 1 > PDF_MAX_PAGES) {
        last = first + PDF_MAX_PAGES - 1;
        from.value = String(first);
        to.value = String(last);
        say.textContent = `That was more than ${PDF_MAX_PAGES} pages, so it now ends at page ${last}. Press the button again to start.`;
        return;
      }
      clearInterval(watch);
      body.textContent = "";
      resolve([first, last]);
    });
  });
}

// One page sent as a picture: Gemini returns where each piece of text is and its translation.
async function readPageAsPicture(canvas, turn, fixed, job) {
  const shrink = Math.min(1, 1600 / Math.max(canvas.width, canvas.height));
  const small = document.createElement("canvas");
  small.width = Math.round(canvas.width * shrink);
  small.height = Math.round(canvas.height * shrink);
  small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
  const picture = await new Promise((done) => small.toBlob(done, "image/jpeg", 0.82));
  small.width = 1;
  return documentRequest(
    {
      mode: "page",
      image: await blobToBase64(picture),
      mimeType: "image/jpeg",
      from: turn.from.auto ? "auto" : turn.from.code,
      to: turn.to.code,
      alt: turn.from.auto ? concreteSrc().code : undefined,
      tone,
      fixed
    },
    job
  );
}

// The boxes Gemini found, as blocks the painter understands.
function blocksFromBoxes(found, canvas) {
  return found
    .map((piece) => {
      const [y0, x0, y1, x1] = piece.box;
      const top = (y0 / 1000) * canvas.height;
      const bottom = (y1 / 1000) * canvas.height;
      const x = (x0 / 1000) * canvas.width;
      const w = ((x1 - x0) / 1000) * canvas.width;
      const lines = Math.max(1, piece.lines || 1);
      const size = Math.max(9, ((bottom - top) / lines) * (lines === 1 ? 0.86 : 0.8));
      return { x, w, top: top - size * 0.04, bottom, lastBase: bottom - size * 0.24, size, lines, lastW: w, maxW: w, bold: Boolean(piece.bold), italic: false, pad: Math.max(3, size * 0.16), text: "", out: piece.translation };
    })
    .filter((block) => block.w > 6 && block.bottom - block.top > 6 && block.out);
}

// Returns false when the PDF cannot be handled here, so the caller can fall back
// to plain translation.
async function translatePdfKeepingLayout(file, job) {
  let pdfjs;
  let doc;
  let first = 1;
  let last = 0;
  const layouts = [];
  try {
    pdfjs = await import("./vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", location.href).href;
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...PDF_EXTRAS }).promise;
    last = doc.numPages;
    if (doc.numPages > PDF_ASK_PAGES) {
      const picked = await choosePages(doc.numPages, job);
      if (!picked || job !== docJob) return false;
      [first, last] = picked;
    }
    for (let n = first; n <= last; n++) {
      if (job !== docJob) return false;
      $("docStatus").textContent = `Reading page ${n}${last > first ? ` (${n - first + 1} of ${last - first + 1})` : ""}…`;
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: PDF_SCALE });
      const items = (await page.getTextContent()).items;
      // a page with no readable text is read as a picture later
      if (textLooksBroken(items.map((item) => item.str || "").join(""))) {
        layouts.push({ n, page, viewport, blocks: [], picture: true });
        continue;
      }
      let probe = null;
      try {
        const sketch = document.createElement("canvas");
        sketch.width = Math.ceil(viewport.width);
        sketch.height = Math.ceil(viewport.height);
        const pen = sketch.getContext("2d", { willReadFrequently: true });
        pen.fillStyle = "#fff";
        pen.fillRect(0, 0, sketch.width, sketch.height);
        await page.render({ canvasContext: pen, viewport }).promise;
        probe = pageProbe(pen.getImageData(0, 0, sketch.width, sketch.height), 1);
        sketch.width = 1;
      } catch {
        /* no picture: lines are grouped by their spacing alone */
      }
      layouts.push({ n, page, viewport, blocks: pdfBlocks(items, viewport, pdfjs.Util, probe), picture: false });
    }
  } catch {
    return false;
  }
  const blocks = layouts.flatMap((layout) => layout.blocks).filter((b) => !b.keep);
  const pictures = layouts.filter((layout) => layout.picture).length;
  const readable = blocks.reduce((sum, b) => sum + b.text.length, 0) >= 20;
  if (!readable && (!pictures || geminiUse === "never")) return false;
  // pages with real text: translated as text, on the device when it can
  let turn = null;
  if (readable) {
    const translated = await translateUnits(blocks.map((b) => b.text), job);
    if (!translated) return false;
    blocks.forEach((block, n) => {
      block.out = translated[n] || block.text;
    });
    turn = docTarget && docTarget.code !== dst.code ? { from: dst, to: src } : { from: src, to: dst };
  }
  // picture pages take the direction of the text pages, or the first of them decides it
  let fixed = Boolean(turn);
  if (!turn) {
    turn = { from: src, to: dst };
    docTarget = dst;
  }
  const pages = [];
  const shown = [];
  let missed = 0;
  let lastError = null;
  for (let k = 0; k < layouts.length; k++) {
    if (job !== docJob) return false;
    const { n, page, viewport, picture } = layouts[k];
    let here = layouts[k].blocks;
    $("docStatus").textContent = `Rebuilding page ${n}${layouts.length > 1 ? ` (${k + 1} of ${layouts.length})` : ""}…`;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    if (picture && geminiUse !== "never") {
      $("docStatus").textContent = `Reading page ${n} as a picture${layouts.length > 1 ? ` (${k + 1} of ${layouts.length})` : ""}… each one takes a few seconds.`;
      try {
        let seen;
        try {
          seen = await readPageAsPicture(canvas, turn, fixed, job);
        } catch (err) {
          // one more try when Gemini was too slow or its answer could not be read
          if (!(err && (err.status === 502 || err.status === 504)) || job !== docJob) throw err;
          seen = await readPageAsPicture(canvas, turn, fixed, job);
        }
        if (job !== docJob) return false;
        if (!fixed) {
          if (!src.auto && seen.into === turn.from.code) turn = { from: turn.to, to: turn.from };
          docTarget = turn.to;
          fixed = true;
        }
        here = blocksFromBoxes(seen.blocks || [], canvas);
      } catch (err) {
        if (err && (err.blocked || err.status === 401 || err.status === 403)) throw err;
        missed += 1;
        lastError = err;
        here = [];
      }
    } else if (picture) {
      missed += 1;
    }
    const todo = here.filter((b) => !b.keep);
    const leftEdge = Math.min(...here.map((b) => b.x));
    todo.forEach((block) => {
      // bold and italic come from the name of the font the block starts with
      if (block.font) {
        try {
          const face = page.commonObjs.has(block.font) ? page.commonObjs.get(block.font) : null;
          const name = (face && face.name) || "";
          block.bold = /bold|black|heavy|semibold|demi/i.test(name);
          block.italic = /italic|oblique/i.test(name);
        } catch {
          /* the font is not known: plain text */
        }
      }
      if (block.slant) block.italic = true;
      // a single line sitting in the middle of the page, away from the left margin: a centred title
      const centred = block.lines === 1 && Math.abs(block.x + block.w / 2 - canvas.width / 2) < canvas.width * 0.015 && block.x > leftEdge + block.size * 0.5;
      // how far a one-line block may extend: up to the next block on its right, or the margin
      let limit = canvas.width - block.x - canvas.width * 0.04;
      here.forEach((other) => {
        if (other !== block && other.x > block.x + block.w * 0.5 && other.top < block.bottom && other.bottom > block.top) {
          limit = Math.min(limit, other.x - block.x - block.size * 0.6);
        }
      });
      paintBlock(ctx, block, block.out, limit, centred);
    });
    shown.push(...todo.map((b) => b.out));
    const jpeg = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.88));
    pages.push({ w: viewport.width / PDF_SCALE, h: viewport.height / PDF_SCALE, pxW: canvas.width, pxH: canvas.height, jpeg: new Uint8Array(await jpeg.arrayBuffer()) });
    canvas.width = 1; // free the page before the next one
  }
  if (!shown.length && lastError) throw lastError;
  docBlob = pdfFromPages(pages);
  docExt = "pdf";
  docResult = shown.join("\n\n");
  renderMarkdownInto($("docBody"), docResult);
  $("docStatus").textContent =
    "The download is a PDF with the original page layout. Its text is drawn into the pages, so it cannot be selected or searched." +
    (doc.numPages > last - first + 1 ? ` It has pages ${first} to ${last} of ${doc.numPages}.` : "") +
    (missed ? ` ${missed} page${missed > 1 ? "s" : ""} could not be read and ${missed > 1 ? "were" : "was"} left as ${missed > 1 ? "they are" : "it is"}.` : "");
  return true;
}

const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// A Word file comes back as a Word file: same styles, tables, pictures, headers.
async function translateDocx(file, job) {
  const buffer = await file.arrayBuffer();
  const entries = zipEntries(buffer);
  const targets = entries.filter((e) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(e.name));
  if (!targets.some((e) => e.name === "word/document.xml")) throw new Error("That file is not a valid Word document.");
  const parsed = [];
  const units = [];
  for (const entry of targets) {
    const dom = new DOMParser().parseFromString(new TextDecoder().decode(await zipEntryBytes(buffer, entry)), "application/xml");
    if (dom.getElementsByTagName("parsererror").length) continue;
    parsed.push({ entry, dom });
    for (const para of Array.from(dom.getElementsByTagNameNS(WORD_NS, "p"))) {
      const pieces = Array.from(para.getElementsByTagNameNS(WORD_NS, "t")).filter((t) => {
        let up = t.parentNode;
        while (up && !(up.namespaceURI === WORD_NS && up.localName === "p")) up = up.parentNode;
        return up === para; // text of a text box inside this paragraph belongs to its own paragraph
      });
      const text = pieces.map((t) => t.textContent).join("");
      if (!text.trim() || !/\p{L}/u.test(text)) continue;
      const styleNode = para.getElementsByTagNameNS(WORD_NS, "pStyle")[0];
      const style = styleNode ? styleNode.getAttributeNS(WORD_NS, "val") || styleNode.getAttribute("w:val") || "" : "";
      const level = /^title$/i.test(style) ? 1 : (/^heading\s*([1-6])$/i.exec(style) || [])[1];
      units.push({
        pieces,
        text,
        body: entry.name === "word/document.xml",
        mark: level ? "#".repeat(Number(level)) + " " : para.getElementsByTagNameNS(WORD_NS, "numPr").length ? "- " : ""
      });
    }
  }
  if (!units.length) throw new Error("No text was found in that file.");
  const translated = await translateUnits(units.map((u) => u.text.trim()), job);
  if (!translated) return false;
  units.forEach((unit, n) => {
    const lead = /^\s*/.exec(unit.text)[0];
    const trail = /\s*$/.exec(unit.text)[0];
    const shares = spreadOverRuns(lead + (translated[n] || unit.text.trim()) + trail, unit.pieces.map((t) => t.textContent.length));
    unit.pieces.forEach((t, i) => {
      t.textContent = shares[i];
      t.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    });
  });
  const replaced = new Map();
  parsed.forEach(({ entry, dom }) => {
    const xml = new XMLSerializer().serializeToString(dom);
    replaced.set(entry.name, new TextEncoder().encode(/^<\?xml/.test(xml) ? xml : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + xml));
  });
  docBlob = await rebuildZip(buffer, entries, replaced, DOCX_TYPE);
  docExt = "docx";
  docResult = units
    .map((unit, n) => (unit.body ? unit.mark + (translated[n] || unit.text.trim()) : ""))
    .filter(Boolean)
    .join("\n\n");
  renderMarkdownInto($("docBody"), docResult);
  $("docStatus").textContent = "The download is a Word file with the original formatting.";
  return true;
}

// Text files keep every line where it was: subtitles keep their numbers and times,
// Markdown keeps its marks, and the download has the original file type.
async function translateTextFile(file, ext, job) {
  const lines = (await file.text()).replace(/\r\n?/g, "\n").split("\n");
  const units = [];
  lines.forEach((line, i) => {
    if (!line.trim() || !/\p{L}/u.test(line) || /-->/.test(line)) return; // blank, numbers only, subtitle times
    const parts = /^(\s*(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+|>\s+)?)([\s\S]*?)(\s*)$/.exec(line);
    units.push({ i, lead: parts[1], text: parts[2], trail: parts[3] });
  });
  if (!units.length) throw new Error("No text was found in that file.");
  const translated = await translateUnits(units.map((u) => u.text), job);
  if (!translated) return false;
  units.forEach((unit, n) => {
    lines[unit.i] = unit.lead + (translated[n] || unit.text) + unit.trail;
  });
  docResult = lines.join("\n");
  docExt = ext || "txt";
  if (ext === "md" || ext === "markdown" || ext === "txt" || !ext) {
    renderMarkdownInto($("docBody"), docResult);
  } else {
    const pre = document.createElement("pre");
    pre.className = "doc-plain";
    pre.dir = "auto";
    pre.textContent = docResult;
    $("docBody").textContent = "";
    $("docBody").append(pre);
  }
  $("docStatus").textContent = "";
  return true;
}

function setDocActions(on) {
  ["docPdf", "docDownload", "docCopy"].forEach((id) => {
    $(id).disabled = !on;
  });
}

async function documentRequest(payload, job) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callTranslateApi(payload);
    } catch (err) {
      if (!(err && err.status === 429) || attempt >= 3 || job !== docJob) throw err;
      $("docStatus").textContent = "Gemini's limit is reached. Waiting 20 seconds, then carrying on…";
      await new Promise((done) => setTimeout(done, 20000));
    }
  }
}

async function translateFile(file) {
  if (!file) return;
  const job = ++docJob;
  const name = file.name || "document";
  const ext = (name.match(/\.([a-z0-9]+)$/i) || ["", ""])[1].toLowerCase();
  docName = name.replace(/\.[a-z0-9]+$/i, "");
  docResult = "";
  docBlob = null;
  docExt = "md";
  $("docDownload").textContent = "Download .md";
  $("docTitle").textContent = name;
  $("docBody").textContent = "";
  $("docStatus").textContent = "Reading the file…";
  $("docStatus").classList.remove("hidden");
  setDocActions(false);
  $("docModal").classList.remove("hidden");
  const base = { mode: "document", from: src.code, to: dst.code, tone };
  try {
    const isPdf = ext === "pdf" || file.type === "application/pdf";
    // A PDF with real text keeps its pages: the same layout, redrawn with the translation.
    if (isPdf && file.size <= 120 * 1048576) {
      const laid = await translatePdfKeepingLayout(file, job);
      if (job !== docJob) return;
      if (laid) {
        $("docDownload").textContent = "Download .pdf";
        setDocActions(true);
        return;
      }
      $("docStatus").textContent = "Reading the file…"; // no text layer (a scan): handled below
    }
    // Word and text files keep their own format: each paragraph or line is translated
    // and put back where it was.
    if (ext === "docx" || (!isPdf && (DOC_TEXT_TYPES.includes(ext) || file.type.startsWith("text/")))) {
      const done = ext === "docx" ? await translateDocx(file, job) : await translateTextFile(file, ext, job);
      if (!done || job !== docJob) return;
      $("docDownload").textContent = `Download .${docExt}`;
      $("docStatus").classList.toggle("hidden", !$("docStatus").textContent);
      setDocActions(true);
      return;
    }
    // The device first: read the text here and translate it here, with no size limit.
    let localText = null;
    if (geminiUse !== "polish" && "Translator" in self) {
      if (isPdf && file.size <= 40 * 1048576) {
        try { localText = await pdfToText(file); } catch { localText = null; }
      } else if (ext === "docx") {
        localText = await docxToText(file);
      } else if (!isPdf && (DOC_TEXT_TYPES.includes(ext) || file.type.startsWith("text/"))) {
        localText = await file.text();
      }
      localText = localText ? localText.replace(/\r\n?/g, "\n").trim() : "";
    }
    const pair = localText ? await devicePairFor(localText, geminiUse === "never") : null;
    if (pair) {
      $("docStatus").textContent = "Translating on this device…";
      const local = await translateDocOnDevice(localText, pair.from, pair.to, job);
      if (local === null || job !== docJob) return;
      docResult = local;
      renderMarkdownInto($("docBody"), docResult);
      $("docStatus").textContent = "Translated on this device, without Gemini.";
      setDocActions(true);
      return;
    }
    if (geminiUse === "never") {
      throw new Error(
        localText === ""
          ? "No text could be read from this file on the device (a scanned PDF needs Gemini)."
          : "This language pair is not on this device yet. Download it in Profile › Offline packs."
      );
    }
    if (isPdf) {
      if (file.size > DOC_MAX_PDF) {
        throw new Error(`PDFs up to 3 MB can be translated. This one is ${(file.size / 1048576).toFixed(1)} MB.`);
      }
      $("docStatus").textContent = `Translating the PDF into ${dst.name}… this can take up to a minute.`;
      const res = await documentRequest({ ...base, file: await blobToBase64(file), mimeType: "application/pdf" }, job);
      if (job !== docJob) return;
      docResult = res.translation || "";
      renderMarkdownInto($("docBody"), docResult);
      $("docStatus").textContent = res.cut
        ? "The document was long: the translation stops before the end. Split the PDF to get the rest."
        : "";
    } else {
      let text;
      if (ext === "docx") text = await docxToText(file);
      else if (DOC_TEXT_TYPES.includes(ext) || file.type.startsWith("text/")) text = await file.text();
      else throw new Error("That file type isn't supported. Use a PDF, a Word file (.docx) or a text file.");
      text = text.replace(/\r\n?/g, "\n").trim();
      if (!text) throw new Error("No text was found in that file.");
      if (text.length > DOC_MAX_CHARS) {
        throw new Error(`That document is too long (${Math.round(text.length / 1000)}k characters; the limit is ${DOC_MAX_CHARS / 1000}k). Split it and try again.`);
      }
      const pieces = splitIntoPieces(text);
      const done = [];
      for (let n = 0; n < pieces.length; n++) {
        if (job !== docJob) return;
        $("docStatus").textContent =
          pieces.length > 1 ? `Translating part ${n + 1} of ${pieces.length} into ${dst.name}…` : `Translating into ${dst.name}…`;
        const res = await documentRequest({ ...base, text: pieces[n] }, job);
        if (job !== docJob) return;
        done.push(res.translation || "");
        docResult = done.join("\n\n");
        renderMarkdownInto($("docBody"), docResult);
      }
      $("docStatus").textContent = "";
    }
    $("docStatus").classList.toggle("hidden", !$("docStatus").textContent);
    setDocActions(Boolean(docResult));
  } catch (err) {
    if (job !== docJob) return;
    $("docStatus").textContent = (err && err.message) || "The file could not be translated.";
    setDocActions(Boolean(docResult)); // keep whatever was translated before the failure
  }
}

$("fileBtn").onclick = () => $("fileInput").click();
$("fileInput").addEventListener("change", () => {
  const file = $("fileInput").files[0];
  $("fileInput").value = "";
  translateFile(file);
});
$("closeDoc").onclick = () => {
  docJob += 1; // stops a translation that is still running
  $("docModal").classList.add("hidden");
};
$("docCopy").onclick = () => {
  navigator.clipboard.writeText(docResult).then(
    () => toast("Translation copied"),
    () => toast("Copy unavailable")
  );
};
$("docDownload").onclick = () => {
  const name = `${docName} (${(docBlob && docTarget ? docTarget : dst).name}).${docExt}`;
  if (!docBlob) {
    downloadText(docResult, name);
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(docBlob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};
$("docPdf").onclick = () => {
  renderMarkdownInto($("printArea"), docResult);
  printArea(`${docName} (${dst.name})`);
};

// =========================================================================
// IMPROVE WITH GEMINI, and OFFLINE PACKS (what this device can do by itself)
// =========================================================================

$("r1Improve").onclick = () => {
  forceGemini = true;
  runTranslation();
};

const PACK_TEXT = {
  available: "Ready",
  downloadable: "Not downloaded",
  downloading: "Downloading…",
  unavailable: "Not available on this device",
  unsupported: "Not supported in this browser"
};

function quickly(promise) {
  return Promise.race([promise, new Promise((done) => setTimeout(() => done("unavailable"), 2000))]).catch(() => "unavailable");
}

async function renderPacks() {
  const list = $("packList");
  const a = concreteSrc();
  const b = dst;
  const rows = [];
  const translator = (from, to) => ({
    label: `Translate ${from.name} → ${to.name}`,
    check: () =>
      "Translator" in self && from.local && to.local
        ? quickly(self.Translator.availability({ sourceLanguage: LIVE_LOCAL_CODES[from.code], targetLanguage: LIVE_LOCAL_CODES[to.code] }))
        : "unsupported",
    get: (progress) =>
      self.Translator.create({
        sourceLanguage: LIVE_LOCAL_CODES[from.code],
        targetLanguage: LIVE_LOCAL_CODES[to.code],
        monitor(m) {
          m.addEventListener("downloadprogress", (e) => progress(e.loaded || 0));
        }
      }).then((made) => {
        deviceTranslators[`${LIVE_LOCAL_CODES[from.code]}>${LIVE_LOCAL_CODES[to.code]}`] = made;
      })
  });
  const speech = (lang) => ({
    label: `Listen in ${lang.name}`,
    code: lang.speech,
    // asked only when the user taps Check: some browsers answer this slowly
    ask: true,
    check: () =>
      SpeechRecognition && typeof SpeechRecognition.available === "function"
        ? quickly(SpeechRecognition.available({ langs: [lang.speech], processLocally: true })).then((status) => {
            setLocalSpeech(lang.speech, status === "available");
            return status;
          })
        : "unsupported",
    get: () =>
      SpeechRecognition.install({ langs: [lang.speech], processLocally: true }).then((ok) => {
        if (ok === false) throw new Error("not installed");
        setLocalSpeech(lang.speech, true);
      })
  });
  rows.push(translator(a, b), translator(b, a), speech(a), speech(b), {
    label: "Speech model for two-way and call audio (about 200 MB)",
    check: () => (whisperOn ? "available" : "downloadable"),
    get: (progress) => loadWhisper(progress)
  }, {
    label: "Summaries on this device",
    check: () => ("Summarizer" in self ? quickly(self.Summarizer.availability()) : "unsupported"),
    get: (progress) =>
      self.Summarizer.create({
        monitor(m) {
          m.addEventListener("downloadprogress", (e) => progress(e.loaded || 0));
        }
      }).then((made) => {
        try { made.destroy(); } catch {}
      })
  });
  list.textContent = "";
  for (const row of rows) {
    const line = document.createElement("div");
    line.className = "pack-row";
    const name = document.createElement("span");
    name.textContent = row.label;
    const state = document.createElement("span");
    state.className = "pack-state";
    state.textContent = "Checking…";
    line.append(name, state);
    list.append(line);
    const supported = !row.ask || (SpeechRecognition && typeof SpeechRecognition.available === "function");
    if (row.ask && supported && localSpeech[row.code] !== "available") {
      state.textContent = "";
      const ask = document.createElement("button");
      ask.type = "button";
      ask.className = "pack-get";
      ask.textContent = "Check";
      ask.onclick = () => {
        ask.remove();
        state.textContent = "Checking…";
        look();
      };
      line.append(ask);
      continue;
    }
    look();
    function look() {
      Promise.resolve(row.check()).then(shown);
    }
    function shown(status) {
      state.textContent = PACK_TEXT[status] || PACK_TEXT.unavailable;
      state.classList.toggle("ready", status === "available");
      if (status !== "downloadable" && status !== "downloading") return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pack-get";
      btn.textContent = "Download";
      btn.onclick = () => {
        btn.remove();
        state.textContent = PACK_TEXT.downloading;
        row
          .get((loaded) => {
            state.textContent = `Downloading ${Math.round(loaded * 100)}%`;
          })
          .then(
            () => {
              state.textContent = PACK_TEXT.available;
              state.classList.add("ready");
            },
            () => {
              state.textContent = "The download did not finish. Try again.";
            }
          );
      };
      line.append(btn);
    }
  }
}

document.querySelector("nav button[data-tab='profile']").addEventListener("click", renderPacks);

// =========================================================================
// SPEECH MODEL ON THE DEVICE (Whisper): two-way and call audio without Gemini
// =========================================================================
// The model runs in the browser (WebGPU when the computer has it). It is fetched
// once (about 200 MB with WebGPU, 80 MB without) and then kept by the browser.

const WHISPER_LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
const WHISPER_MODEL = "onnx-community/whisper-base";
// app language code -> [Whisper's name for it, Whisper's language token]
const WHISPER_LANGS = {
  en: ["english", "en"], "zh-TW": ["chinese", "zh"], "zh-CN": ["chinese", "zh"], ja: ["japanese", "ja"], ko: ["korean", "ko"],
  id: ["indonesian", "id"], ms: ["malay", "ms"], th: ["thai", "th"], vi: ["vietnamese", "vi"], fil: ["tagalog", "tl"],
  hi: ["hindi", "hi"], ar: ["arabic", "ar"], es: ["spanish", "es"], pt: ["portuguese", "pt"], fr: ["french", "fr"],
  de: ["german", "de"], it: ["italian", "it"], nl: ["dutch", "nl"], ru: ["russian", "ru"], tr: ["turkish", "tr"]
};
let whisperOn = false; // the user has installed the model (Profile › Offline packs)
try {
  whisperOn = localStorage.getItem("tr_whisper") === "1";
} catch {}
let whisper = null;
let whisperLib = null;
let whisperLoading = null;
let whisperCtx = null;

function loadWhisper(progress) {
  if (whisper) return Promise.resolve(whisper);
  if (!whisperLoading) {
    whisperLoading = (async () => {
      whisperLib = await import(WHISPER_LIB);
      let adapter = null;
      try {
        adapter = navigator.gpu ? await navigator.gpu.requestAdapter() : null;
      } catch {}
      const device = adapter ? "webgpu" : "wasm";
      const files = {};
      whisper = await whisperLib.pipeline("automatic-speech-recognition", WHISPER_MODEL, {
        device,
        dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
        progress_callback(p) {
          if (!progress || !p || !p.file || !p.total) return;
          files[p.file] = [p.loaded || 0, p.total];
          const all = Object.values(files);
          progress(all.reduce((sum, f) => sum + f[0], 0) / Math.max(1, all.reduce((sum, f) => sum + f[1], 0)));
        }
      });
      whisperOn = true;
      try { localStorage.setItem("tr_whisper", "1"); } catch {}
      return whisper;
    })().catch((err) => {
      whisperLoading = null;
      throw err;
    });
  }
  return whisperLoading;
}

// A recorded clip as the 16 kHz mono samples the model expects.
async function clipTo16k(blob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!whisperCtx) whisperCtx = new AudioCtx();
  const audio = await whisperCtx.decodeAudioData(await blob.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * 16000)), 16000);
  const node = offline.createBufferSource();
  node.buffer = audio;
  node.connect(offline.destination);
  node.start();
  return (await offline.startRendering()).getChannelData(0);
}

// Which of two languages a clip is in: the model's own first guess, limited to those two.
async function whisperPick(asr, audio, a, b) {
  const tokenA = WHISPER_LANGS[a.code][1];
  const tokenB = WHISPER_LANGS[b.code][1];
  if (tokenA === tokenB) return a;
  try {
    const id = (token) => asr.tokenizer.model.convert_tokens_to_ids([token])[0];
    const features = await asr.processor(audio);
    const start = new whisperLib.Tensor("int64", [BigInt(id("<|startoftranscript|>"))], [1, 1]);
    const out = await asr.model({ input_features: features.input_features, decoder_input_ids: start });
    const scores = out.logits.data;
    return scores[id(`<|${tokenB}|>`)] > scores[id(`<|${tokenA}|>`)] ? b : a;
  } catch {
    return a;
  }
}

// Things the model writes when it heard no real speech.
function cleanWhisperText(text) {
  const out = String(text || "")
    .replace(/[\[(（【][^\])）】]{0,40}[\])）】]/g, " ") // [BLANK_AUDIO], (music), （字幕）
    .replace(/\s+/g, " ")
    .trim();
  if (/^(thank you[.!]?|thanks for watching[.!]?|you[.!]?|bye[.!]?|[.…。!?！？\s]*)$/i.test(out)) return "";
  if (/^(字幕|請不吝點贊|请不吝点赞|ご視聴ありがとうございました)/.test(out)) return "";
  return out;
}

async function transcribeClipOnDevice(blob, fromLang, toLang, twoWay) {
  const asr = await loadWhisper();
  const left = fromLang.auto ? concreteSrc() : fromLang;
  if (!WHISPER_LANGS[left.code] || !WHISPER_LANGS[toLang.code]) {
    throw new Error("This language cannot be written down on the device.");
  }
  const audio = await clipTo16k(blob);
  const spoken = twoWay || fromLang.auto ? await whisperPick(asr, audio, left, toLang) : left;
  const heard = await asr(audio, { language: WHISPER_LANGS[spoken.code][0], task: "transcribe", chunk_length_s: 30 });
  const transcript = cleanWhisperText(heard && heard.text);
  if (!transcript) return { transcript: "", translation: "", language: spoken.code };
  const target = spoken.code === left.code ? toLang : left;
  const translation = await translateOnDevice(transcript, spoken, target, true);
  if (translation === null) {
    const missing = new Error("The translation pack for these languages is not on this device (Profile › Offline packs).");
    missing.noPack = true;
    throw missing;
  }
  return { transcript, translation, language: spoken.code, target: target.code, note: "" };
}

// =========================================================================
// TRANSLATE WHILE TYPING: the answer is on screen by the time you stop
// =========================================================================
// On the device it follows every pause in typing (free, no network). Without a
// device translator, Gemini is asked once typing has stopped for a moment, and the
// answer is remembered, so pressing Translate afterwards costs nothing and no time.

let typeAhead = true;
try {
  typeAhead = localStorage.getItem("tr_type_ahead") !== "0";
} catch {}
let typeTimer = null;
let typeSeq = 0;
let typeAsked = []; // times of recent Gemini requests made while typing
const TYPE_DEVICE_MS = 220;
const TYPE_GEMINI_MS = 800;
const TYPE_GEMINI_PER_MIN = 8;

function showTyped(text, res, via) {
  $("r1Text").textContent = res.translation;
  $("r1Text").classList.remove("placeholder");
  $("r2Text").textContent = text;
  $("r2Text").classList.remove("placeholder");
  $("r1Note").textContent = res.note ? "💡 " + res.note : "";
  $("r1Note").classList.toggle("hidden", !res.note);
  showVia(via);
}

// Still the same text in the box, and nothing else has taken over?
function typedStill(seq, text) {
  return seq === typeSeq && !$("go").disabled && !isRecording && $("input").value.trim() === text;
}

async function typeTranslate(text, seq, waited) {
  if (!typedStill(seq, text)) return;
  const key = src.auto ? "" : cacheKey("text", src.code, dst.code, text);
  const saved = key ? cacheGet(key) : null;
  if (saved && (!saved.l || saved.l === src.code)) {
    showTyped(text, { translation: saved.t, note: saved.n || "" }, "saved");
    return;
  }
  // the device: only when the text is in the left-hand language (the button handles the rest)
  const guess = guessLanguageByScript(text);
  const leftToRight = !src.auto && !(guess && guess.code === dst.code && guess.code !== src.code);
  let onDevice = false;
  if (leftToRight && "Translator" in self) {
    const local = await translateOnDevice(text, src, dst, false);
    if (!typedStill(seq, text)) return;
    if (local !== null) {
      showTyped(text, { translation: local, note: "" }, "device");
      onDevice = true;
      if (geminiUse !== "polish") return;
    }
  }
  if (geminiUse === "never") return;
  if (waited < TYPE_GEMINI_MS) {
    typeTimer = setTimeout(() => typeTranslate(text, seq, TYPE_GEMINI_MS), TYPE_GEMINI_MS - waited);
    return;
  }
  // Gemini: only for something worth a request, and not too often
  const enough = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text) ? text.length >= 4 : text.split(/\s+/).length >= 2 && text.length >= 6;
  const now = Date.now();
  typeAsked = typeAsked.filter((at) => now - at < 60000);
  if (!enough || typeAsked.length >= TYPE_GEMINI_PER_MIN || text.length > 600) return;
  typeAsked.push(now);
  try {
    const res = await translateWithGemini(text, src, dst);
    if (!res.translation) return;
    if (key && (!res.language || res.language === src.code)) cachePut(key, { t: res.translation, n: res.note, l: res.language || "", c: 1 });
    if (!typedStill(seq, text)) return;
    if (src.auto) applyDetected(res);
    else flipLanguagesIfNeeded(res.language);
    showTyped(text, res, "gemini");
  } catch {
    if (!onDevice) showVia("");
  }
}

$("input").addEventListener("input", () => {
  clearTimeout(typeTimer);
  typeSeq += 1;
  if (!typeAhead) return;
  const text = $("input").value.trim();
  if (text.length < 2) return;
  const seq = typeSeq;
  typeTimer = setTimeout(() => typeTranslate(text, seq, TYPE_DEVICE_MS), TYPE_DEVICE_MS);
});

$("checkToggle").checked = doubleCheck;
$("checkToggle").addEventListener("change", () => {
  doubleCheck = $("checkToggle").checked;
  try { localStorage.setItem("tr_check", doubleCheck ? "1" : "0"); } catch {}
});

$("typeAheadToggle").checked = typeAhead;
$("typeAheadToggle").addEventListener("change", () => {
  typeAhead = $("typeAheadToggle").checked;
  try { localStorage.setItem("tr_type_ahead", typeAhead ? "1" : "0"); } catch {}
});

render();
