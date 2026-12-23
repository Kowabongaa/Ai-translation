# AI Translator (Vercel version)

Visitors never enter an API key. Your one Gemini key lives on the server as an
environment variable and is used by `api/translate.js`.

## Files

- `index.html`, `styles.css`, `app.js` - the app (no key field, no key in code)
- `api/translate.js` - server function that calls Gemini with your key
- `vercel.json` - runs the function in Tokyo (`hnd1`) and gives it up to 60 seconds for audio
- `prefs.js` - theme and the language of the interface
- `manifest.webmanifest`, `sw.js`, `icons/` - make the site installable as an app and let it open offline

## Working without Gemini

Settings > Gemini use decides how much is sent to Gemini:

- **Only when needed** (default): text is translated by the browser's own translator
  when its language pack is installed (Chrome on a computer; newer Android Chrome).
  The result is tagged "On device" and "Improve with Gemini" fetches Gemini's version.
  Gemini is still used for what the device cannot do: photos, scanned PDFs, two-way
  and call audio, Stream, summaries, suggested replies.
- **Polish**: the device answers first, then Gemini's version replaces it.
- **Never**: nothing is sent to Gemini. Text, Word, text files and PDFs with real
  text are translated on the device, Live runs with Gemini off, and summaries come
  from Chrome's built-in model when the computer has it. Two-way listening, call
  audio, Stream and suggested replies are unavailable in this mode.

Also on the device:

- **Offline packs** (Profile tab): shows and downloads the translation packs for the
  chosen languages, the speech packs (so Live listens without Google's cloud speech
  service), and the summary model.
- **Translate while typing** (Profile > Appearance, on by default): with a device
  translator the result follows every pause in typing, with no request. Without one,
  Gemini is asked once typing has stopped for 0.8 s (at most 8 times a minute, and
  only for more than a word or two); the answer is remembered, so pressing Translate
  afterwards is immediate.
- **Remembered translations**: a sentence Gemini has translated is kept (the newest
  300), so repeating it costs no request. This covers the Translate button and the
  lines of Live mode.
- **Glossary** terms are also applied to on-device translations.
- PDFs are read with pdf.js (`vendor/`, Apache-2.0).
- **Two-way and call audio without Gemini**: Profile > Offline packs > "Speech model"
  downloads Whisper (base, multilingual) once: about 200 MB on a computer with
  WebGPU, about 80 MB otherwise. It comes from the Hugging Face hub and runs through
  transformers.js (loaded from jsDelivr). With Gemini off (or Gemini use: Never),
  Live's clips are then written down by that model, the language of each clip is
  picked between the two chosen languages, and the device translator translates
  them. It is a smaller model than Gemini: expect more misheard words, most of all
  in Chinese and with background noise. It needs the translation pack for the pair.
- **Photos without Gemini**: in Never mode, or when Gemini's limit is reached, the
  photo is read in the browser by Tesseract (`vendor/tesseract/`, Apache-2.0) and
  translated on the device. Each language needs a reading pack of 2 to 12 MB,
  fetched once from jsDelivr. It is less accurate than Gemini, especially on
  Chinese, handwriting and busy photos, and it has to be told the language (it uses
  the language on the left).

## Protecting your Gemini quota

The site is public, so anyone with the link uses your key. Two brakes are built in:

- **Passcode (optional).** In Vercel > Project > Settings > Environment Variables add
  `APP_PASSCODE` with a passcode of your choice, then redeploy. Visitors are asked
  for it once per device; without it nothing is translated. Remove the variable to
  open the site again.
- **Per-visitor limits.** Each visitor (by IP address) gets at most 90 requests a
  minute and 3,000 a day. Change them with `LIMIT_PER_MINUTE` and `LIMIT_PER_DAY`.
  The counters live in the server's memory, so they slow abuse down rather than
  guarantee a cap.

## Appearance

Profile tab > Appearance: a light or dark theme (or follow the device), and the app's
own language: English, Traditional Chinese or Indonesian. The translations of the
interface live in `prefs.js`.

## Photos and files

- **Camera button:** photograph or pick an image (or paste a screenshot into the
  text box). Gemini reads the text in it and translates it.
- **File button:** PDF, Word (.docx) and text files.
  - **Word files keep their format.** Every paragraph is translated and put back in
    place, so the download is a .docx with the same styles, fonts, tables, pictures,
    headers and footers. Bold or coloured parts inside a paragraph stay in roughly
    the same position, not on exactly the same words.
  - **Text files keep their lines and type:** subtitles (.srt, .vtt) keep their
    numbers and times, Markdown keeps its marks, and the download has the original
    extension.
  - **PDFs keep their pages.** Each page is redrawn with the translation written over
    the original text in the same place, size and colour, so tables, pictures and
    the layout stay (up to 40 pages). The text in the result is part of the page
    picture, so it cannot be selected or searched; fonts become the device's own
    font. A scanned PDF (no real text) comes back as text with headings and lists.
    Table rows, list items and paragraphs are told apart by their spacing, bullets
    and ruled lines. `vendor/cmaps` and `vendor/standard_fonts` (from pdf.js) are
    needed for Chinese, Japanese and Korean PDFs that do not carry their own fonts.
  - **Either direction.** A file that is already in the language on the right is
    translated into the language on the left, so with English → Chinese chosen a
    Chinese file comes back in English (when the two languages are written
    differently).
  - **Scanned pages, and pages whose text cannot be read back** (some textbooks use
    fonts with private codes), are sent to Gemini as pictures, one request a page
    (server mode `page`). Gemini returns where each piece of text is and its
    translation, and the page keeps its layout. This needs Gemini and is slower.
  - **Long PDFs** (more than 12 pages) ask which pages to translate, up to 40 at a time.
  - `samples/` has one English and one Chinese PDF to try.
  - Through Gemini a document can be up to 120,000 characters (a PDF 3 MB); on the
    device there is no limit. Results can also be copied or saved as a PDF.

## Languages

20 languages: English, Chinese (Traditional and Simplified), Japanese, Korean,
Indonesian, Malay, Thai, Vietnamese, Filipino, Hindi, Arabic, Spanish, Portuguese,
French, German, Italian, Dutch, Russian and Turkish. The source can also be
**Detect language**: type or speak anything and Gemini works out the language.

## Glossary

Profile tab > Glossary. One term per line: `term = translation` fixes how a term is
translated, a bare name is kept exactly as written. It is stored in the browser and
sent with every request, Live mode and summaries included.

## Install as an app

Profile tab > Install as an app (or the browser menu > Install app / Add to Home
screen). The app itself is saved on the device, so it opens without a connection;
translations still need the internet unless the engine is set to "on this device".

## Deploy

1. Unzip, open a terminal in this folder, and run:

   ```
   npx vercel
   ```

   Log in when asked, pick your team, and accept the defaults. This creates
   the project and a preview deployment.

2. In the Vercel dashboard open the project, then
   **Settings > Environment Variables**, and add:

   - Name: `GEMINI_API_KEY`
   - Value: your key from Google AI Studio
   - Environment: Production (and Preview if you want previews to work)

3. Publish with the key in place:

   ```
   npx vercel --prod
   ```

Without a terminal: push this folder to a GitHub repo, import it at
vercel.com/new, add the same environment variable, and redeploy.

## Optional

- `GEMINI_MODEL` - model for the Translate button and the mic. Default
  `gemini-3-flash-preview` (better quality).
- `GEMINI_LIVE_MODEL` - model for Live meeting mode. Default
  `gemini-3.1-flash-lite`, because its free allowance is much larger. Each model
  falls back to the other if it is unavailable, and the Translate button falls
  back to the live model when the main model's allowance is used up.
- `GEMINI_THINKING` - how much the model reasons before answering: `MINIMAL`
  (default, fastest), `LOW`, `MEDIUM` or `HIGH`.
- Region: change `"regions"` in `vercel.json` if most users are not in East Asia.

## Live meeting mode

Tap **Live meeting mode** on the main screen. It keeps listening and shows each
phrase with its translation a moment after it is said. No button between
sentences.

- Best in Google Chrome on a computer. There the browser turns speech into text
  instantly, and Chrome's built-in translator (the green "Instant" badge) shows a
  translation on the device while the person is still talking. It is free and has
  no limit. Gemini then replaces each finished phrase with a more natural version.
- The first time a language pair is used, Chrome downloads a language pack. Open
  Live mode once before the meeting so it is ready.
- Without the "Instant" badge, translations come from Gemini only and follow a
  second or two behind.
- In other browsers it falls back to 6-second audio clips sent to Gemini, which
  runs several seconds behind.
- **Gemini budget.** Live mode never sends more Gemini requests per minute than
  the plan on the "Gemini:" button allows: Saver 6, Balanced 12, Fast 60. Finished
  phrases are sent together, several per request. The counter next to the status
  shows what has been used in the last minute. Use Fast only with billing on.
- **Two-way** (on by default): speak either of the two languages and it
  translates into the other, with no swapping. Lines spoken in the right-hand
  language appear on the right. A browser's speech recognition can only listen for
  one language at a time, so in this mode each spoken phrase is sent to Gemini as
  audio and Gemini works out the language. That means one Gemini request per
  phrase, a delay of a few seconds, and no instant on-device drafts. Turn it off
  for one-way listening with instant drafts; it is off whenever Gemini is off.
- **Hear it.** Tap any line in the feed to have the device say its translation.
- **Main screen.** The Translate button and the AI Audio mic also work in both
  directions: type or say either language and the pair flips by itself.
- **No Gemini at all.** Tap the "Gemini:" button until it says Off. Speech is
  recognised by the browser and translated by Chrome's built-in translator on the
  device, so nothing is sent to Gemini and there is no limit. It needs Chrome on
  a computer, and it gives up the corrections, Predict and Suggest reply. The
  Translate button has the same choice under Settings > Translation engine, and
  it also switches to the on-device translator by itself when Gemini's limit is
  reached.
- **Misheard words.** Gemini corrects what the browser misheard before it
  translates; corrected lines get a dotted underline. Typing the meeting topic,
  names and special terms into the box at the top helps it guess right.
- **Suggest reply** (button): three short things you could say back, in their
  language, with pronunciation and the meaning in yours. Tap one to have the
  device say it. One Gemini request per tap. On the Fast plan suggestions also
  appear by themselves when the other person pauses.
- **Predict** (off by default): while someone is mid-sentence, Gemini guesses how
  the sentence will continue and shows it on a yellow "Guess" line. It is a guess,
  not what was said. At most one request every 3 seconds, and never more than half
  of the plan's allowance.
- **Stream** (the last choice on the "Gemini:" button): one open connection to
  Gemini's live translation model (`gemini-4-live-translate`; if Gemini refuses it,
  `gemini-3.5-live-translate-preview` stands in. `GEMINI_STREAM_MODEL` puts another
  model first). The translation appears phrase by phrase while the
  person is still talking, about half a second behind. The browser connects to
  Gemini directly with a short-lived token made by the server, so the key stays
  hidden. With two-way on, a second connection translates the other direction.
  It does not use the glossary or topic, and if it cannot connect the app goes
  back to clips by itself.
- **Speak:** reads each translated line aloud (in Stream, with Gemini's own voice).
  Earbuds work best; with a loudspeaker the app ignores its own voice.
- **Float captions** (desktop Chrome and Edge): a small always-on-top window with
  the latest lines, to keep over a call or a video.
- **Saved conversations:** every Live session is saved on the device as it goes
  (History tab > Live conversations, the newest 15). Open one to read it,
  summarise it, export it or delete it.
- **Sound** (desktop Chrome and Edge): Mic, Call audio, or Mic + call. Call audio
  asks you to share a browser tab (tick "Also share tab audio") and translates the
  sound of that tab directly, so headphones are fine. On Windows a whole screen can
  be shared with system audio; on a Mac only tabs carry sound. Needs Gemini.
  On phones the button is hidden: play the call through the speaker instead.
- **Summary** (button): Gemini writes minutes of the conversation so far (overview,
  key points, decisions, action items, open questions) in either language. Save as
  PDF (through the browser's print dialog), download as Markdown, or copy. The PDF
  and the Markdown file include the full two-language transcript.
- **Speakers.** When sound goes to Gemini as clips (two-way mode, call audio, or
  AI Audio), voices are told apart by their pitch and each line gets a name chip
  once a second voice is heard. Tap a chip to rename that speaker. Voices of
  similar pitch are not told apart. With Mic + call, your own lines are marked You.
- **Keeping up.** Recording never waits for Gemini. Speech is cut at pauses into
  clips sized for the plan (Fast: up to 4 s, Balanced: up to 7 s, Saver: up to
  12 s), clips wait in line when Gemini is slow, and lines always appear in the
  order they were said. For non-stop speech such as a video, Fast follows closest.
- With two-way off, one spoken language at a time. Use **Swap languages** when the
  other side talks.
- Each phrase is one Gemini request. A long meeting can exceed the free tier's
  limits; when that happens the app keeps the words and translates them once the
  limit clears.

## Limits built in

- Text: 5,000 characters per request
- Summary: the most recent 38,000 characters of a conversation
- AI Audio recordings: about 3 MB of audio, roughly 10 minutes at the app's recording quality (Live Mic has no such limit)
- The function only answers requests coming from the site's own pages

Every visitor's translations count against your Gemini quota.

## A line of models, each with its own allowance

Google gives every model its own free allowance. In December 2026 the free tier
allowed the main model (`gemini-3-flash-preview`) 5 requests a minute and 20 a
day, each Flash Lite model 15 a minute and 500 a day, and the Gemma models 30 a
minute and 14,400 a day. So one model alone runs out quickly.

The server therefore asks a line of models: `GEMINI_MODEL`, then
`GEMINI_LIVE_MODEL`, then the models in `GEMINI_BACKUPS` (default
`gemini-3.5-flash-lite`, then four larger Flash models, `gemini-3.8-flash`,
`gemini-3.7-flash`, `gemini-3.6-flash` and `gemini-3.5-flash`, with about 20
requests a day each, then `gemma-4-31b-it`). When a model refuses (allowance
used up), is missing, rejects the request or is overloaded, the next one
answers, and that model is left out for a while (a minute for a per-minute
limit, until the daily reset for a daily one). All the models together get at
most 55 seconds for one request. Live phrases start with the lighter models. Gemma models are used
for text only, without JSON mode or a thinking level. Mode `models` lists the
models the key can use.

For a short request (a sentence, a few live phrases), a backup model that is
still silent after 2.5 seconds does not hold up the answer: the next model is
asked as well and whichever answers first is used. The silent one is asked after
the others for the next three minutes. The main model is not raced like this,
because its answer is the better one; when it is slow, the app shows a quick
draft instead. Gemma stays the last resort.

## Slow answers, and double-checking

Gemini's response time changes a lot from minute to minute (measured on one
evening: 1 to 5 s for the main model, and the lighter model at times unavailable).

- **Quick draft.** The Translate button always asks the main model for the full
  answer. If that has not arrived after 1.2 s, the lighter model is asked for a
  quick draft (`"fast": true`), which is shown with the tag "Draft…" until the
  full answer replaces it. If the full answer fails, the draft is kept.
- **Either model can stand in.** A server error (overloaded, unavailable) from
  one model moves the request on to the other, in every mode.
- **Double-check translations** (Profile, off by default). After an answer is
  shown, mode `check` has the main model compare it with the source detail by
  detail (names, numbers, times, negations, who does what) and pass it or return
  a correction; the tag then reads "Gemini · checked" or "Gemini · corrected".
  It costs one more request for each translation, which matters on the free
  tier. It lowers the chance of an error of meaning; it cannot rule one out.

## Measuring the double-check

`/check-eval.html` runs 30 test sentences through the server: each is translated
and then checked, the way the "Double-check translations" switch does it. It
shows every translation, what the check changed and why, and which model
answered, and it copies the results as JSON. It sends about 60 requests to
Gemini and takes about 5 minutes. The page is not linked from the app; delete
the file when it is no longer needed.
