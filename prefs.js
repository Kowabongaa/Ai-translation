// Appearance: the theme (light / dark) and the language of the app's own
// buttons and messages. The app itself is written in English; this file
// translates what it puts on screen, so nothing else has to change.

const $ = (id) => document.getElementById(id);

// ---- Theme --------------------------------------------------------------------

function readPref(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function applyTheme() {
  const choice = readPref("tr_theme", "system");
  const dark =
    choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? "#0c1226" : "#1f5eea";
}

$("themeSelect").value = readPref("tr_theme", "system");
$("themeSelect").addEventListener("change", () => {
  try { localStorage.setItem("tr_theme", $("themeSelect").value); } catch {}
  applyTheme();
});
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
applyTheme();

// ---- App language -------------------------------------------------------------
// English text -> [Traditional Chinese, Indonesian]

const WORDS = {
  "Translator": ["翻譯", "Penerjemah"],
  "Translate": ["翻譯", "Terjemahkan"],
  "Favorites": ["收藏", "Favorit"],
  "History": ["紀錄", "Riwayat"],
  "Profile": ["設定", "Profil"],
  "Live meeting mode": ["即時會議模式", "Mode rapat langsung"],
  "Keeps listening and translates as people speak": ["持續聆聽，邊說邊翻譯", "Terus mendengarkan dan menerjemahkan saat orang berbicara"],
  "Type or tap mic to speak at your own pace...": ["輸入文字，或點麥克風慢慢說…", "Ketik atau ketuk mikrofon, bicara dengan santai..."],
  "Please enter the text to be translated...": ["請輸入要翻譯的內容…", "Masukkan teks yang ingin diterjemahkan..."],
  "Translation History": ["翻譯紀錄", "Riwayat terjemahan"],
  "See All": ["查看全部", "Lihat semua"],
  "All History": ["全部紀錄", "Semua riwayat"],
  "Clear All": ["全部清除", "Hapus semua"],
  "Saved Favorites": ["已收藏", "Favorit tersimpan"],
  "Live conversations": ["即時對話紀錄", "Percakapan langsung"],
  "Your translation history is empty.": ["目前沒有翻譯紀錄。", "Riwayat terjemahan masih kosong."],
  "History cleared": ["紀錄已清除", "Riwayat dihapus"],
  "Select Language": ["選擇語言", "Pilih bahasa"],
  "Detect language": ["偵測語言", "Deteksi bahasa"],
  "Live Mic": ["即時麥克風", "Mik langsung"],
  "AI Audio": ["AI 錄音", "Audio AI"],
  "Done Speaking": ["說完了", "Selesai bicara"],
  "Cancel": ["取消", "Batal"],
  "Continue": ["繼續", "Lanjut"],
  "Copy": ["複製", "Salin"],
  "Close": ["關閉", "Tutup"],
  "Settings": ["設定", "Pengaturan"],
  "Save Settings": ["儲存設定", "Simpan pengaturan"],
  "Patient Voice Mode": ["耐心語音模式", "Mode suara sabar"],
  "Speak naturally. We won't cut you off when you pause...": ["自然地說，停頓時不會被打斷…", "Bicaralah dengan wajar. Jeda tidak akan memotong Anda..."],
  "Listening — pause anytime to think": ["聆聽中，可以隨時停下來想", "Mendengarkan — silakan jeda untuk berpikir"],
  "AI & Voice Settings": ["AI 與語音設定", "Pengaturan AI & suara"],
  "Voice & AI Preferences": ["語音與 AI 偏好", "Preferensi suara & AI"],
  "Configure patient voice capture and translation style": ["設定語音輸入方式與翻譯風格", "Atur cara perekaman suara dan gaya terjemahan"],
  "Voice Capture Mode": ["語音輸入方式", "Mode perekaman suara"],
  "Default Microphone Mode": ["預設麥克風模式", "Mode mikrofon bawaan"],
  "Live Mic streams words continuously; Gemini Audio records until you press Done.": ["即時麥克風會連續辨識；Gemini 錄音會錄到你按完成為止。", "Mik langsung mengenali kata terus-menerus; Audio Gemini merekam sampai Anda menekan Selesai."],
  "Continuous Live Mic": ["連續即時麥克風", "Mik langsung terus-menerus"],
  "Continuous Live Mic (Auto-recovers from pauses)": ["連續即時麥克風（停頓後自動繼續）", "Mik langsung terus-menerus (pulih otomatis setelah jeda)"],
  "Gemini Audio Recording": ["Gemini 錄音", "Rekaman audio Gemini"],
  "Gemini Audio Recorder (Full recording until Done)": ["Gemini 錄音（錄到按完成為止）", "Perekam audio Gemini (merekam sampai Selesai)"],
  "Translation Tone": ["翻譯語氣", "Nada terjemahan"],
  "AI Translation Style": ["AI 翻譯風格", "Gaya terjemahan AI"],
  "Guides AI phrasing and nuance": ["決定 AI 的用字與語感", "Mengarahkan pilihan kata dan nuansa AI"],
  "Natural & Conversational": ["自然口語", "Alami & santai"],
  "Polite & Formal": ["禮貌正式", "Sopan & formal"],
  "Casual & Friendly": ["輕鬆親切", "Santai & akrab"],
  "Translation engine (Translate button)": ["翻譯引擎（翻譯按鈕）", "Mesin terjemahan (tombol Terjemahkan)"],
  "Gemini AI (most natural, uses the server's quota)": ["Gemini AI（最自然，使用伺服器額度）", "Gemini AI (paling alami, memakai kuota server)"],
  "On this device (no limits; Chrome on a computer)": ["在本機翻譯（無限制；需電腦版 Chrome）", "Di perangkat ini (tanpa batas; Chrome di komputer)"],
  "Auto-Translate After Voice": ["說完自動翻譯", "Terjemahkan otomatis setelah bicara"],
  "Automatically translate as soon as you tap \"Done Speaking\"": ["按下「說完了」後立即翻譯", "Langsung menerjemahkan begitu Anda mengetuk \"Selesai bicara\""],
  "Appearance": ["外觀", "Tampilan"],
  "Theme": ["主題", "Tema"],
  "Match the device": ["跟隨裝置", "Ikuti perangkat"],
  "Light": ["淺色", "Terang"],
  "Dark": ["深色", "Gelap"],
  "App language": ["介面語言", "Bahasa aplikasi"],
  "Translate while typing": ["邊打字邊翻譯", "Terjemahkan sambil mengetik"],
  "Glossary": ["詞彙表", "Glosarium"],
  "One term per line. Write": ["每行一個詞。寫成", "Satu istilah per baris. Tulis"],
  "to fix how a term is translated, or just a name to keep it unchanged. Gemini follows it in every translation, including Live mode.": ["可固定某個詞的譯法；只寫名稱則保持原樣。Gemini 在所有翻譯（包含即時模式）都會遵守。", "untuk menetapkan terjemahan sebuah istilah, atau tulis nama saja agar tidak diubah. Gemini mengikutinya di setiap terjemahan, termasuk mode Langsung."],
  "term = translation": ["原文 = 譯文", "istilah = terjemahan"],
  "Install as an app": ["安裝成 App", "Pasang sebagai aplikasi"],
  "Install Translator": ["安裝翻譯", "Pasang Penerjemah"],
  "In Chrome or Edge, open the browser menu and choose “Install app” or “Add to Home screen”.": ["在 Chrome 或 Edge 開啟瀏覽器選單，選擇「安裝應用程式」或「加到主畫面」。", "Di Chrome atau Edge, buka menu browser lalu pilih “Instal aplikasi” atau “Tambahkan ke layar utama”."],
  "On iPhone or iPad: tap the Share button in Safari, then “Add to Home Screen”.": ["在 iPhone 或 iPad：點 Safari 的分享按鈕，再選「加入主畫面」。", "Di iPhone atau iPad: ketuk tombol Bagikan di Safari, lalu “Tambah ke Layar Utama”."],
  "Put Translator on your home screen or desktop. It opens in its own window, like any other app.": ["把翻譯放到主畫面或桌面，像一般 App 一樣在自己的視窗開啟。", "Taruh Penerjemah di layar utama atau desktop. Ia terbuka di jendelanya sendiri seperti aplikasi lain."],
  "Installed: you are using the app.": ["已安裝：你正在使用 App。", "Terpasang: Anda sedang memakai aplikasinya."],
  // Live
  "Live": ["即時", "Langsung"],
  "Starting…": ["啟動中…", "Memulai…"],
  "Starting microphone…": ["正在開啟麥克風…", "Menyalakan mikrofon…"],
  "Connecting to Gemini…": ["正在連線到 Gemini…", "Menghubungkan ke Gemini…"],
  "Reconnecting…": ["重新連線中…", "Menghubungkan ulang…"],
  "Waiting for speech…": ["等待說話…", "Menunggu ucapan…"],
  "Listening…": ["聆聽中…", "Mendengarkan…"],
  "Hearing you…": ["聽到了…", "Terdengar…"],
  "Listening… translations arrive every few seconds.": ["聆聽中…每隔幾秒顯示翻譯。", "Mendengarkan… terjemahan muncul tiap beberapa detik."],
  "Listening to this part…": ["正在處理這一段…", "Memproses bagian ini…"],
  "Paused": ["已暫停", "Dijeda"],
  "Paused. Tap Resume to keep listening.": ["已暫停。點「繼續」恢復聆聽。", "Dijeda. Ketuk Lanjutkan untuk mendengarkan lagi."],
  "Pause": ["暫停", "Jeda"],
  "Resume": ["繼續", "Lanjutkan"],
  "Swap languages": ["交換語言", "Tukar bahasa"],
  "Suggest reply": ["建議回覆", "Saran balasan"],
  "Summary": ["摘要", "Ringkasan"],
  "Copy all": ["全部複製", "Salin semua"],
  "Clear": ["清除", "Hapus"],
  "Float captions": ["浮動字幕", "Teks melayang"],
  "Captions: Floating": ["字幕：浮動中", "Teks: melayang"],
  "You could say": ["你可以說", "Anda bisa bilang"],
  "(tap to speak it aloud)": ["（點一下會唸出來）", "(ketuk untuk diucapkan)"],
  "Guess": ["猜測", "Tebakan"],
  "Topic, names, special terms (optional: helps fix misheard words)": ["主題、人名、專有名詞（選填，可修正聽錯的字）", "Topik, nama, istilah khusus (opsional: membantu membetulkan kata yang salah dengar)"],
  "Put the device near whoever is speaking. Each phrase appears here with its translation a moment after it is said. Tap a line to hear its translation.": ["把裝置放在說話的人附近。每句話說完不久，原文和翻譯會出現在這裡。點一行可以聽翻譯。", "Dekatkan perangkat ke orang yang berbicara. Tiap kalimat muncul di sini dengan terjemahannya sesaat setelah diucapkan. Ketuk satu baris untuk mendengar terjemahannya."],
  "Gemini off": ["Gemini 已關閉", "Gemini mati"],
  "Gemini streaming": ["Gemini 串流中", "Gemini streaming"],
  "Speaking the translation…": ["正在唸出翻譯…", "Mengucapkan terjemahan…"],
  "Speaking your reply…": ["正在唸出你的回覆…", "Mengucapkan balasan Anda…"],
  "Translations are read aloud. Earbuds work best.": ["翻譯會唸出來，建議使用耳機。", "Terjemahan dibacakan. Paling baik dengan earbud."],
  "Reading aloud is off": ["已關閉朗讀", "Pembacaan dimatikan"],
  "Nothing to copy yet": ["目前沒有內容可複製", "Belum ada yang bisa disalin"],
  "Transcript copied": ["逐字稿已複製", "Transkrip disalin"],
  "Nothing to summarise yet": ["目前沒有內容可摘要", "Belum ada yang bisa diringkas"],
  "Sharing was cancelled": ["已取消分享", "Berbagi dibatalkan"],
  "Translating the shared sound": ["正在翻譯分享的聲音", "Menerjemahkan suara yang dibagikan"],
  "Translating the shared sound and your microphone": ["正在翻譯分享的聲音和麥克風", "Menerjemahkan suara yang dibagikan dan mikrofon Anda"],
  "Translating the microphone": ["正在翻譯麥克風", "Menerjemahkan mikrofon"],
  "Translation limit reached. Still listening; translations resume shortly.": ["已達翻譯上限，仍在聆聽，稍後繼續翻譯。", "Batas terjemahan tercapai. Masih mendengarkan; terjemahan segera lanjut."],
  "Translation limit reached. Still recording; translations resume shortly.": ["已達翻譯上限，仍在錄音，稍後繼續翻譯。", "Batas terjemahan tercapai. Masih merekam; terjemahan segera lanjut."],
  "Microphone is blocked or unavailable. Allow the mic, then tap Resume.": ["麥克風被封鎖或無法使用。請允許麥克風後點「繼續」。", "Mikrofon diblokir atau tidak tersedia. Izinkan mikrofon, lalu ketuk Lanjutkan."],
  "Finish the current recording first": ["請先完成目前的錄音", "Selesaikan rekaman yang sedang berjalan dulu"],
  "Stream: Gemini translates continuously, as people speak": ["串流：Gemini 邊說邊連續翻譯", "Stream: Gemini menerjemahkan terus-menerus saat orang berbicara"],
  "Gemini off: translation runs on this device only, with no limit": ["Gemini 關閉：只在本機翻譯，沒有上限", "Gemini mati: terjemahan hanya di perangkat ini, tanpa batas"],
  "Saver: at most 6 Gemini requests a minute": ["省用：每分鐘最多 6 次 Gemini 請求", "Hemat: paling banyak 6 permintaan Gemini per menit"],
  "Balanced: at most 12 Gemini requests a minute": ["平衡：每分鐘最多 12 次 Gemini 請求", "Seimbang: paling banyak 12 permintaan Gemini per menit"],
  "Fast: up to 60 a minute, for a key with billing on": ["快速：每分鐘最多 60 次，適合已開通計費的金鑰", "Cepat: hingga 60 per menit, untuk kunci dengan penagihan aktif"],
  // Summary and saved conversations
  "Meeting summary": ["會議摘要", "Ringkasan rapat"],
  "Saved conversation": ["已儲存的對話", "Percakapan tersimpan"],
  "Transcript": ["逐字稿", "Transkrip"],
  "Writing the summary…": ["正在撰寫摘要…", "Menulis ringkasan…"],
  "Save as PDF": ["存成 PDF", "Simpan sebagai PDF"],
  "Download .md": ["下載 .md", "Unduh .md"],
  "Summary copied": ["摘要已複製", "Ringkasan disalin"],
  "Delete this conversation": ["刪除這段對話", "Hapus percakapan ini"],
  "Conversation deleted": ["對話已刪除", "Percakapan dihapus"],
  "Try again": ["再試一次", "Coba lagi"],
  "Gemini's limit is used up for the moment. Try again in a minute.": ["Gemini 額度暫時用完，請一分鐘後再試。", "Batas Gemini sedang habis. Coba lagi sebentar lagi."],
  "The conversation was long: this summary covers its most recent part.": ["對話較長：此摘要只涵蓋最近的部分。", "Percakapannya panjang: ringkasan ini mencakup bagian terbarunya."],
  // Photos and files
  "Reading image…": ["讀取圖片中…", "Membaca gambar…"],
  "No readable text was found in that image": ["圖片中找不到可辨識的文字", "Tidak ada teks terbaca di gambar itu"],
  "Reading the file…": ["讀取檔案中…", "Membaca berkas…"],
  "Translation copied": ["翻譯已複製", "Terjemahan disalin"],
  "That file type isn't supported. Use a PDF, a Word file (.docx) or a text file.": ["不支援這種檔案。請使用 PDF、Word（.docx）或文字檔。", "Jenis berkas itu tidak didukung. Gunakan PDF, berkas Word (.docx), atau berkas teks."],
  "No text was found in that file.": ["檔案中找不到文字。", "Tidak ada teks di berkas itu."],
  "The file could not be translated.": ["無法翻譯這個檔案。", "Berkas tidak dapat diterjemahkan."],
  "Translate a photo or image": ["翻譯照片或圖片", "Terjemahkan foto atau gambar"],
  "Translate a photo, screenshot or image": ["翻譯照片、截圖或圖片", "Terjemahkan foto, tangkapan layar, atau gambar"],
  "Translate a file": ["翻譯檔案", "Terjemahkan berkas"],
  "Translate a PDF, Word or text file": ["翻譯 PDF、Word 或文字檔", "Terjemahkan berkas PDF, Word, atau teks"],
  // Passcode and errors
  "Passcode": ["通行碼", "Kode akses"],
  "This translator is private. Enter the passcode to use it.": ["這個翻譯器不公開，請輸入通行碼。", "Penerjemah ini pribadi. Masukkan kode akses untuk memakainya."],
  "That passcode was not accepted. Try again.": ["通行碼不正確，請再試一次。", "Kode akses itu tidak diterima. Coba lagi."],
  "A passcode is needed to translate.": ["需要通行碼才能翻譯。", "Perlu kode akses untuk menerjemahkan."],
  "Could not reach the translation server. Check your connection.": ["無法連線到翻譯伺服器，請檢查網路。", "Tidak dapat menghubungi server terjemahan. Periksa koneksi Anda."],
  "Translation failed": ["翻譯失敗", "Terjemahan gagal"],
  "Copy unavailable": ["無法複製", "Tidak bisa menyalin"],
  "Translating...": ["翻譯中…", "Menerjemahkan..."],
  "Copied": ["已複製", "Disalin"],
  // On the device
  "On device": ["本機翻譯", "Di perangkat"],
  "Saved": ["已記住", "Tersimpan"],
  "Improve with Gemini": ["用 Gemini 改善", "Perbaiki dengan Gemini"],
  "Gemini use": ["Gemini 使用方式", "Penggunaan Gemini"],
  "Only when needed (this device translates first)": ["需要時才用（先由本機翻譯）", "Hanya bila perlu (perangkat ini menerjemahkan dulu)"],
  "Polish (Gemini improves every translation)": ["潤飾（每次都由 Gemini 改善）", "Poles (Gemini memperbaiki setiap terjemahan)"],
  "Never (everything stays on this device)": ["永不使用（全部留在本機）", "Tidak pernah (semuanya tetap di perangkat ini)"],
  "Offline packs": ["離線語言包", "Paket luring"],
  "What this device can do by itself for the two languages chosen, with no Gemini and no connection.": ["針對目前選的兩種語言，本機不靠 Gemini、不連網能做到的事。", "Yang bisa dilakukan perangkat ini sendiri untuk dua bahasa yang dipilih, tanpa Gemini dan tanpa koneksi."],
  "Ready": ["已就緒", "Siap"],
  "Not downloaded": ["尚未下載", "Belum diunduh"],
  "Download": ["下載", "Unduh"],
  "Check": ["檢查", "Periksa"],
  "Checking…": ["檢查中…", "Memeriksa…"],
  "Downloading…": ["下載中…", "Mengunduh…"],
  "Not available on this device": ["本機無法使用", "Tidak tersedia di perangkat ini"],
  "Not supported in this browser": ["此瀏覽器不支援", "Tidak didukung di browser ini"],
  "Summaries on this device": ["本機摘要", "Ringkasan di perangkat ini"],
  "Translating on this device…": ["本機翻譯中…", "Menerjemahkan di perangkat ini…"],
  "Translated on this device, without Gemini.": ["已在本機翻譯，未使用 Gemini。", "Diterjemahkan di perangkat ini, tanpa Gemini."],
  "Gemini is switched off (Settings › Gemini use).": ["Gemini 已關閉（設定 › Gemini 使用方式）。", "Gemini dimatikan (Pengaturan › Penggunaan Gemini)."],
  "Written on this device, without Gemini: shorter and simpler than a Gemini summary.": ["由本機撰寫，未使用 Gemini：比 Gemini 的摘要短而簡單。", "Ditulis di perangkat ini, tanpa Gemini: lebih pendek dan sederhana daripada ringkasan Gemini."]
};

// Messages with a changing part: [pattern, Traditional Chinese, Indonesian]
const PATTERNS = [
  [/^Listening for (.+) or (.+?)( in the shared sound| \(mic \+ shared sound\))?$/, "正在聆聽 $1 或 $2", "Mendengarkan $1 atau $2"],
  [/^Listening for (.+?)( \(AI Audio\)| in the shared sound| \(mic \+ shared sound\))?$/, "正在聆聽 $1", "Mendengarkan $1"],
  [/^Streaming into (.+)$/, "串流翻譯成 $1", "Streaming ke $1"],
  [/^Streaming (.+) ⇄ (.+)$/, "串流 $1 ⇄ $2", "Streaming $1 ⇄ $2"],
  [/^Gemini: Off$/, "Gemini：關閉", "Gemini: Mati"],
  [/^Gemini: Saver$/, "Gemini：省用", "Gemini: Hemat"],
  [/^Gemini: Balanced$/, "Gemini：平衡", "Gemini: Seimbang"],
  [/^Gemini: Fast$/, "Gemini：快速", "Gemini: Cepat"],
  [/^Gemini: Stream$/, "Gemini：串流", "Gemini: Stream"],
  [/^Gemini (\d+)\/(\d+) per min$/, "Gemini 每分鐘 $1/$2", "Gemini $1/$2 per menit"],
  [/^Two-way: On$/, "雙向：開", "Dua arah: Nyala"],
  [/^Two-way: Off$/, "雙向：關", "Dua arah: Mati"],
  [/^Predict: On$/, "預測：開", "Prediksi: Nyala"],
  [/^Predict: Off$/, "預測：關", "Prediksi: Mati"],
  [/^Speak: On$/, "朗讀：開", "Bicara: Nyala"],
  [/^Speak: Off$/, "朗讀：關", "Bicara: Mati"],
  [/^Sound: Mic$/, "聲音：麥克風", "Suara: Mik"],
  [/^Sound: Call audio$/, "聲音：通話音訊", "Suara: Audio panggilan"],
  [/^Sound: Mic \+ call$/, "聲音：麥克風＋通話", "Suara: Mik + panggilan"],
  [/^Speaker (\d+)$/, "說話者 $1", "Pembicara $1"],
  [/^(.+) · detected$/, "$1 · 已偵測", "$1 · terdeteksi"],
  [/^(\d+) terms? saved$/, "已儲存 $1 個詞", "$1 istilah tersimpan"],
  [/^Live mode is using (.+) and (.+)$/, "即時模式使用 $1 和 $2", "Mode langsung memakai $1 dan $2"],
  [/^Two-way: speak (.+) or (.+)$/, "雙向：可以說 $1 或 $2", "Dua arah: bicara $1 atau $2"],
  [/^One-way: listening for (.+) only$/, "單向：只聆聽 $1", "Satu arah: hanya mendengarkan $1"],
  [/^Translating into (.+)…$/, "正在翻譯成 $1…", "Menerjemahkan ke $1…"],
  [/^Translating part (\d+) of (\d+) into (.+)…$/, "正在翻譯第 $1/$2 部分（$3）…", "Menerjemahkan bagian $1 dari $2 ke $3…"],
  [/^Translating the PDF into (.+)… this can take up to a minute\.$/, "正在把 PDF 翻譯成 $1…最多需要一分鐘。", "Menerjemahkan PDF ke $1… bisa sampai satu menit."],
  [/^Catching up: (\d+) parts waiting.*$/, "追趕中：還有 $1 段等待翻譯", "Mengejar: $1 bagian menunggu"],
  [/^(\d+) lines? · /, "$1 行 · ", "$1 baris · "],
  [/^Translate (.+) → (.+)$/, "翻譯 $1 → $2", "Terjemahkan $1 → $2"],
  [/^Listen in (.+)$/, "聆聽 $1", "Mendengarkan $1"],
  [/^Downloading (\d+)%$/, "下載中 $1%", "Mengunduh $1%"],
  [/^Translating on this device… (\d+)%$/, "本機翻譯中… $1%", "Menerjemahkan di perangkat ini… $1%"]
];

// Text the app shows that is not its own wording: what people typed or said,
// translations, names of languages in their own script.
const CONTENT =
  "[data-noi18n], #input, #r1Text, #r2Text, #r1Note, .hist-item, .live-seg-src, .live-seg-dst, #liveNowDst, " +
  "#liveGuessText, .live-reply-list, #summaryBody, #docBody, #docTitle, #printArea, #glossaryInput, #liveTopic, " +
  "#srcName, #dstName, #r1Name, #liveLangs, .live-who-input, script, style";

let uiLang = readPref("tr_ui", "en");
if (!["en", "zh-TW", "id"].includes(uiLang)) uiLang = "en";
const original = new WeakMap(); // node -> the English the app wrote
const written = new WeakMap();  // node -> what this file put there
const ATTRS = ["placeholder", "aria-label", "title"];

function translate(text) {
  if (uiLang === "en") return text;
  const core = text.trim();
  if (!core) return text;
  const col = uiLang === "zh-TW" ? 0 : 1;
  const exact = WORDS[core];
  if (exact) return text.replace(core, exact[col]);
  for (const [pattern, zh, id] of PATTERNS) {
    if (pattern.test(core)) return text.replace(core, core.replace(pattern, col === 0 ? zh : id));
  }
  return text;
}

function isContent(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  return !el || Boolean(el.closest(CONTENT));
}

function visitText(node) {
  if (isContent(node)) return;
  const now = node.nodeValue;
  if (written.get(node) !== now) original.set(node, now); // the app wrote something new
  const source = original.get(node);
  if (source === undefined) return;
  const out = translate(source);
  if (out !== now) {
    written.set(node, out);
    node.nodeValue = out;
  } else {
    written.set(node, now);
  }
}

function visitAttrs(el) {
  if (el.matches("[data-noi18n], #glossaryInput")) return;
  for (const name of ATTRS) {
    if (!el.hasAttribute(name)) continue;
    const key = "i18n_" + name.replace("-", "_");
    const now = el.getAttribute(name);
    if (el.dataset[key + "_out"] !== now) el.dataset[key] = now;
    const out = translate(el.dataset[key]);
    if (out !== now) {
      el.dataset[key + "_out"] = out;
      el.setAttribute(name, out);
    } else {
      el.dataset[key + "_out"] = now;
    }
  }
}

function visit(root) {
  if (root.nodeType === 3) {
    visitText(root);
    return;
  }
  if (root.nodeType !== 1) return;
  visitAttrs(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3) visitText(node);
    else visitAttrs(node);
  }
}

let watching = false;
const watcher = new MutationObserver((changes) => {
  for (const change of changes) {
    if (change.type === "characterData") visitText(change.target);
    else if (change.type === "attributes") visitAttrs(change.target);
    else change.addedNodes.forEach(visit);
  }
});

function applyUiLanguage() {
  document.documentElement.lang = uiLang === "zh-TW" ? "zh-Hant" : uiLang;
  if (uiLang !== "en" && !watching) {
    watching = true;
    watcher.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS
    });
  }
  if (watching) visit(document.body); // also turns everything back when English is chosen
}

$("uiLangSelect").value = uiLang;
$("uiLangSelect").addEventListener("change", () => {
  uiLang = $("uiLangSelect").value;
  try { localStorage.setItem("tr_ui", uiLang); } catch {}
  applyUiLanguage();
});
applyUiLanguage();
