// Gemini is called by the site's own server function (/api/translate), which
// holds the API key. Nothing secret lives in this file and visitors never
// enter a key.
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

const LANGUAGES = [
  { flag: "🇺🇸", name: "English", code: "en", speech: "en-US" },
  { flag: "🇹🇼", name: "中文 (繁體)", code: "zh-TW", speech: "zh-TW" },
  { flag: "🇯🇵", name: "日本語", code: "ja", speech: "ja-JP" },
  { flag: "🇰🇷", name: "한국어", code: "ko", speech: "ko-KR" },
  { flag: "🇪🇸", name: "Español", code: "es", speech: "es-ES" },
  { flag: "🇫🇷", name: "Français", code: "fr", speech: "fr-FR" },
  { flag: "🇩🇪", name: "Deutsch", code: "de", speech: "de-DE" },
  { flag: "🇻🇳", name: "Tiếng Việt", code: "vi", speech: "vi-VN" },
  { flag: "🇹🇭", name: "ไทย", code: "th", speech: "th-TH" }
];

const $ = (id) => document.getElementById(id);

async function callTranslateApi(payload) {
  let response;
  try {
    response = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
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
src = LANGUAGES.find((l) => l.code === (src && src.code)) || LANGUAGES[0];
dst = LANGUAGES.find((l) => l.code === (dst && dst.code)) || LANGUAGES[1];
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
// "gemini": most natural. "device": Chrome's built-in translator, no key and no limits.
let engine = localStorage.getItem("tr_engine") === "device" ? "device" : "gemini";
const deviceTranslators = {};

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
const SPEECH_ALT = { "zh-TW": "cmn-Hant-TW" };

// MediaRecorder (Gemini Multimodal Audio Recording)
let mediaRecorder = null;
let mediaStream = null;
let audioChunks = [];

function saveState() {
  localStorage.setItem("tr_src", JSON.stringify(src));
  localStorage.setItem("tr_dst", JSON.stringify(dst));
  localStorage.setItem("tr_history", JSON.stringify(history));
  localStorage.setItem("tr_favorites", JSON.stringify(favorites));
  localStorage.setItem("tr_voice_mode", voiceMode);
  localStorage.setItem("tr_tone", tone);
  localStorage.setItem("tr_engine", engine);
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
async function translateWithGemini(text, fromLang, toLang) {
  const data = await callTranslateApi({
    mode: "text",
    text,
    from: fromLang.code,
    to: toLang.code,
    tone,
    auto: true
  });
  return {
    translation: data.translation || "",
    note: data.note || "",
    language: data.language || ""
  };
}

// Gemini Multimodal Audio Transcription + Translation (via the server function)
async function transcribeAndTranslateAudio(audioBlob, fromLang, toLang, live, auto) {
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
  $("r2Flag").textContent = src.flag;
  $("r2Name").textContent = src.name;

  $("voiceModePill").textContent = voiceMode === "live" ? "Live Mic" : "AI Audio";
  $("profileVoiceMode").value = voiceMode;
  $("modalVoiceMode").value = voiceMode;
  $("toneSelect").value = tone;
  $("modalTone").value = tone;
  $("modalEngine").value = engine;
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

// Without Gemini, tell the two languages apart by their writing system
// (works when one of them is Chinese, Japanese, Korean or Thai and the other is not).
function guessLanguageByScript(text) {
  const dense = (lang) => ["zh-TW", "ja", "ko", "th"].includes(lang.code);
  if (dense(src) === dense(dst)) return "";
  const letters = String(text).replace(/[\s\d\p{P}\p{S}]/gu, "");
  if (!letters) return "";
  const nonLatin = (letters.match(/[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) || []).length;
  const isDense = nonLatin / letters.length >= 0.3;
  return (isDense ? [src, dst].find(dense) : [src, dst].find((l) => !dense(l))).code;
}

// Translate with the browser's own translator (Chrome on a computer). It runs on
// the device: no API key, no request limit. Returns null when it is not available.
async function translateOnDevice(text, fromLang, toLang) {
  if (!("Translator" in self)) return null;
  const options = {
    sourceLanguage: LIVE_LOCAL_CODES[fromLang.code],
    targetLanguage: LIVE_LOCAL_CODES[toLang.code]
  };
  const key = `${options.sourceLanguage}>${options.targetLanguage}`;
  try {
    if (!deviceTranslators[key]) {
      const availability = await self.Translator.availability(options);
      if (availability === "unavailable") return null;
      if (availability !== "available") toast("Getting the on-device translator ready...");
      deviceTranslators[key] = await self.Translator.create(options);
    }
    const out = await deviceTranslators[key].translate(text);
    return out ? String(out) : null;
  } catch {
    return null;
  }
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
  $("r1Text").textContent = engine === "device" ? "Translating on this device..." : "Translating with Gemini AI...";
  $("r1Text").classList.add("placeholder");
  $("r1Note").classList.add("hidden");

  try {
    let res = null;
    if (engine === "device") {
      flipLanguagesIfNeeded(guessLanguageByScript(text));
      const local = await translateOnDevice(text, src, dst);
      if (local === null) {
        throw new Error("On-device translation isn't available in this browser for these languages (it needs Chrome on a computer). Switch the engine to Gemini in Settings.");
      }
      res = { translation: local, note: "" };
    } else {
      try {
        res = await translateWithGemini(text, src, dst);
        flipLanguagesIfNeeded(res.language);
      } catch (geminiError) {
        // Gemini's allowance is used up: translate on the device instead of failing.
        if (geminiError && geminiError.status === 429) flipLanguagesIfNeeded(guessLanguageByScript(text));
        const local = geminiError && geminiError.status === 429 ? await translateOnDevice(text, src, dst) : null;
        if (local === null) throw geminiError;
        res = { translation: local, note: "Gemini's limit is reached, so this was translated on your device." };
      }
    }
    $("r1Text").textContent = res.translation;
    $("r1Text").classList.remove("placeholder");
    $("r2Text").textContent = text;
    $("r2Text").classList.remove("placeholder");

    if (res.note) {
      $("r1Note").textContent = "💡 " + res.note;
      $("r1Note").classList.remove("hidden");
    }
    addHistory(text, res.translation);
  } catch (err) {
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

  if (voiceMode === "live" && SpeechRecognition) {
    startContinuousSpeechRecognition();
  } else {
    if (voiceMode === "live" && !SpeechRecognition) {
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
      flipLanguagesIfNeeded(res.language);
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

  $("langList").innerHTML = LANGUAGES.map((l) => `
    <button class="lang-option ${l.code === current.code ? "selected" : ""}" data-code="${l.code}" type="button">
      <span style="font-size:22px">${l.flag}</span>
      <span>${l.name}</span>
    </button>
  `).join("");

  document.querySelectorAll(".lang-option").forEach((btn) => {
    btn.onclick = () => {
      const chosen = LANGUAGES.find((l) => l.code === btn.dataset.code);
      if (chosen) {
        if (pickingTarget === "src") {
          if (chosen.code === dst.code) dst = src;
          src = chosen;
        } else {
          if (chosen.code === src.code) src = dst;
          dst = chosen;
        }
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
  [src, dst] = [dst, src];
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
    u.lang = (isDst ? dst : src).speech;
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
  engine = $("modalEngine").value === "device" ? "device" : "gemini";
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
const LIVE_LOCAL_CODES = { en: "en", "zh-TW": "zh-Hant", ja: "ja", ko: "ko", es: "es", fr: "fr", de: "de", vi: "vi", th: "th" };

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
  fast: { label: "Fast", perMinute: 60, batchEvery: 700 }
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
function liveVoiceLevel() {
  return Math.max(LIVE_SILENCE_LEVEL, liveNoise * 3);
}

function twoWayActive() {
  return liveTwoWay && livePlanKey !== "off";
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
    livePlanKey === "off" ? "Gemini off" : `Gemini ${liveSpentThisMinute()}/${livePlan().perMinute} per min`;
}

// With Gemini off, everything depends on the browser's own translator.
function checkGeminiOff() {
  if (!liveOn || livePlanKey !== "off") return;
  if (liveLocal) {
    if (liveHintAction === "gemini-on") setLiveHint("");
    // Translate anything that was said while the translator was still loading.
    liveSegments.filter((seg) => !seg.dst && !seg.draft && !seg.mine).forEach((seg) => {
      const words = seg.src;
      liveLocal.translate(words).then((out) => {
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
  $("livePlanBtn").textContent = `Gemini: ${livePlan().label}`;
  updateLiveMeter();
}

function wantsClipEngine() {
  return twoWayActive() || !(SpeechRecognition && !liveSpeechBroken);
}

function restartLiveEngine() {
  if (!liveOn || livePaused || liveSpeakingReply) return;
  stopLiveEngines();
  setLiveNow("Waiting for speech…", "");
  setLiveStatus("Starting…", "on");
  startLiveEngine();
}

function setPlan(key) {
  livePlanKey = key;
  livePlanChosen = true;
  try { localStorage.setItem("tr_live_plan", livePlanKey); } catch {}
  updatePlanButton();
  updateTwoWayButton();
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
  if (liveOn && !livePaused && (liveEngine === "chunks") !== wantsClipEngine()) restartLiveEngine();
}

function updateTwoWayButton() {
  const on = twoWayActive();
  $("liveTwoWayBtn").textContent = on ? "Two-way: On" : "Two-way: Off";
  $("liveTwoWayBtn").classList.toggle("off", !on);
  $("liveSwap").classList.toggle("hidden", on); // nothing to swap when it listens for both
  updateLiveLangs();
}

function toggleTwoWay() {
  if (!liveTwoWay && livePlanKey === "off") {
    toast("Two-way needs Gemini. Tap the Gemini button to switch it on.");
    return;
  }
  if (liveTwoWay && livePlanKey === "off") {
    toast("Two-way is waiting for Gemini. Tap the Gemini button to switch it on.");
    return;
  }
  liveTwoWay = !liveTwoWay;
  try { localStorage.setItem("tr_live_twoway", String(liveTwoWay)); } catch {}
  updateTwoWayButton();
  toast(liveTwoWay ? `Two-way: speak ${src.name} or ${dst.name}` : `One-way: listening for ${src.name} only`);
  if ((liveEngine === "chunks") !== wantsClipEngine()) restartLiveEngine();
  else if (liveOn && !livePaused) setLiveStatus(listeningText(), "on");
}

function cyclePlan() {
  const order = ["off", "saver", "balanced", "fast"];
  setPlan(order[(order.indexOf(livePlanKey) + 1) % order.length]);
  toast(
    livePlanKey === "off"
      ? "Gemini off: translation runs on this device only, with no limit"
      : livePlanKey === "saver"
        ? "Saver: at most 6 Gemini requests a minute"
        : livePlanKey === "balanced"
          ? "Balanced: at most 12 Gemini requests a minute"
          : "Fast: up to 60 a minute, for a key with billing on"
  );
}

function finishWithoutGemini(seg) {
  if (seg.dst) return;
  seg.dstEl.classList.remove("pending", "draft");
  if (seg.draft) {
    seg.dst = seg.draft;
    seg.dstEl.textContent = seg.draft;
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
let liveChunkQueue = 0;

function setLiveStatus(text, state) {
  $("liveStatusText").textContent = text;
  $("liveStatus").dataset.state = state || "on";
}

function updateLiveLangs() {
  $("liveLangs").textContent = twoWayActive() ? `${src.name} ⇄ ${dst.name}` : `${src.name} → ${dst.name}`;
}

function listeningText() {
  if (liveEngine === "chunks" && twoWayActive()) return `Listening for ${src.name} or ${dst.name}`;
  return liveEngine === "chunks" ? `Listening for ${src.name} (AI Audio)` : `Listening for ${src.name}`;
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
  return ["zh-TW", "ja", "ko", "th"].includes(src.code) ? Math.max(2, Math.round(n / 3)) : n;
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
      const out = text.trim() ? await liveLocal.translate(text) : "";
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

  const recent = (twoWayActive() ? liveSegments : liveSegments.filter((seg) => seg.from === src.code)).slice(-4);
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

function addLiveSegment(text, knownTranslation, mine) {
  const clean = String(text || "").trim();
  if (!clean) return;

  const el = document.createElement("div");
  el.className = mine ? "live-seg mine" : "live-seg";
  const dstEl = document.createElement("div");
  dstEl.className = "live-seg-dst pending";
  dstEl.textContent = "…";
  const srcEl = document.createElement("div");
  srcEl.className = "live-seg-src";
  srcEl.textContent = clean;
  el.append(dstEl, srcEl);
  $("liveFeed").append(el);
  $("liveEmpty").classList.add("hidden");

  const seg = { id: ++liveSegId, src: clean, dst: "", from: src.code, to: dst.code, el, dstEl, srcEl, mine: Boolean(mine) };
  liveSegments.push(seg);
  el.onclick = () => speakSegment(seg);
  if (!mine) scheduleReplies();

  if (knownTranslation) {
    seg.dst = knownTranslation;
    dstEl.textContent = knownTranslation;
    dstEl.classList.remove("pending");
  } else {
    if (liveLocal) {
      liveLocal.translate(clean).then((out) => {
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
      livePending.push(seg);
      pumpLive();
    }
  }
  scrollLiveFeed();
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
async function startLiveChunks() {
  liveEngine = "chunks";
  liveEngineStartedAt = 0;
  liveLoudest = 0;
  if (liveHintAction !== "gemini-on") setLiveHint("");
  setLiveStatus("Starting microphone…", "on");
  try {
    liveStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    livePaused = true;
    $("livePause").textContent = "Resume";
    setLiveStatus("Microphone is blocked or unavailable. Allow the mic, then tap Resume.", "warn");
    return;
  }
  if (!liveOn || livePaused || liveEngine !== "chunks") {
    liveStream.getTracks().forEach((t) => t.stop());
    liveStream = null;
    return;
  }

  // Measure loudness so silent clips are not sent.
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    liveAudioCtx = new AudioCtx();
    const analyser = liveAudioCtx.createAnalyser();
    analyser.fftSize = 1024;
    liveAudioCtx.createMediaStreamSource(liveStream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    try { liveAudioCtx.resume(); } catch {}
    liveLevelsOk = liveAudioCtx.state === "running";
    liveLevelTimer = setInterval(() => {
      // A suspended audio context reads pure silence: never mistake that for a quiet room.
      liveLevelsOk = Boolean(liveAudioCtx) && liveAudioCtx.state === "running";
      if (!liveLevelsOk) return;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const level = Math.sqrt(sum / samples.length);
      liveLevelNow = level;
      if (level < liveVoiceLevel()) liveNoise = liveNoise ? liveNoise * 0.95 + level * 0.05 : level;
      liveChunkPeak = Math.max(liveChunkPeak, level);
      liveLoudest = Math.max(liveLoudest, level);
      if (level >= LIVE_SILENCE_LEVEL && !$("liveHint").classList.contains("hidden") && $("liveHint").disabled) setLiveHint("");
    }, 100);
  } catch {
    liveAudioCtx = null; // no loudness check: every clip is sent
  }

  liveEngineStartedAt = Date.now();
  setLiveStatus(listeningText(), "on");
  setLiveNow("Listening… translations arrive every few seconds.", "");
  recordLiveChunk();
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
    if (liveOn && blob.size > 1500 && voiced) sendLiveChunk(blob);
  };
  recorder.start();
  const startedAt = Date.now();
  const stop = () => {
    if (recorder.state !== "inactive") recorder.stop();
  };

  clearTimeout(liveChunkTimer);
  clearInterval(liveVadTimer);
  if (!liveAudioCtx || !liveLevelsOk) {
    // No loudness reading: fall back to fixed-length clips.
    liveChunkTimer = setTimeout(stop, Math.max(LIVE_CHUNK_MS, Math.ceil(60000 / livePlan().perMinute)));
    return;
  }

  // Follow the voice: a clip ends when the speaker pauses, so each request holds
  // one whole phrase and words are not cut in half.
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
    const canSend = liveCanSpend() && now >= liveBackoffUntil && liveChunkQueue < 2;
    const paused = now - lastLoudAt >= LIVE_PAUSE_MS && now - speechAt >= 600;
    if (paused && loudTicks < LIVE_MIN_VOICE_TICKS) {
      // a click or a cough, not speech: forget it and keep listening
      if (!liveInterim) $("liveNowSrc").textContent = "Listening…";
      stop();
      return;
    }
    if ((paused && canSend) || (clipMs >= LIVE_CLIP_MAX_MS && canSend) || clipMs >= 28000) {
      $("liveNowSrc").textContent = "Translating…";
      stop();
    }
  }, 100);
}

async function sendLiveChunk(blob) {
  if (Date.now() < liveBackoffUntil || liveChunkQueue >= 3 || !liveCanSpend()) return; // too far behind: skip this clip
  liveChunkQueue += 1;
  liveSpend();
  const from = src;
  const to = dst;
  const twoWay = twoWayActive();
  try {
    const res = await transcribeAndTranslateAudio(blob, from, to, true, twoWay);
    const transcript = String(res.transcript || "").trim();
    const translation = String(res.translation || "").trim();
    if (liveOn && transcript && translation) {
      // In two-way mode Gemini says which language it heard; the translation is in the other one.
      const spokeRight = twoWay && res.language === to.code;
      addLiveSegment(transcript, translation, spokeRight);
      const seg = liveSegments[liveSegments.length - 1];
      seg.from = spokeRight ? to.code : from.code;
      seg.to = spokeRight ? from.code : to.code;
      if (!spokeRight) scheduleReplies();
    }
    if (liveOn && !livePaused && !liveSpeakingReply) {
      setLiveStatus(listeningText(), "on");
      if (!liveInterim) $("liveNowSrc").textContent = "Listening…";
    }
  } catch (err) {
    if (err && err.status === 429) {
      liveBackoffUntil = Date.now() + LIVE_BACKOFF_MS;
      setLiveStatus("Translation limit reached. Still listening; translations resume shortly.", "warn");
    }
  } finally {
    liveChunkQueue -= 1;
  }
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
  if (liveStream) {
    liveStream.getTracks().forEach((t) => t.stop());
    liveStream = null;
  }
  if (liveAudioCtx) {
    try { liveAudioCtx.close(); } catch {}
    liveAudioCtx = null;
  }
  liveInterim = "";
  liveProvSeq += 1;
}

function startLiveEngine() {
  if (livePlanKey === "off" && !(SpeechRecognition && !liveSpeechBroken)) {
    setLiveStatus("This browser needs Gemini to listen. Use Chrome, or switch Gemini on.", "warn");
    checkGeminiOff();
    return;
  }
  if (wantsClipEngine()) {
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
  liveOn = true;
  livePaused = false;
  liveSeconds = 0;
  $("liveTimer").textContent = "00:00";
  $("livePause").textContent = "Pause";
  updateLiveLangs();
  updatePredictButton();
  updatePlanButton();
  updateTwoWayButton();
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
  liveReplySeq += 1;
  liveSpeakingReply = false;
  try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch {}
  stopLiveEngines();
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
    .map((s) => `${s.mine ? "Me: " : ""}${s.src}\n→ ${s.dst || s.draft || "(not translated)"}`)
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
  liveSegments.forEach((s) => s.el.remove());
  liveSegments = [];
  livePending = [];
  liveReplySeq += 1;
  $("liveReplyList").textContent = "";
  $("liveReplies").classList.add("hidden");
  $("liveEmpty").classList.remove("hidden");
}

$("openLive").onclick = openLive;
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

render();
