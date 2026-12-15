# AI Translator (Vercel version)

Visitors never enter an API key. Your one Gemini key lives on the server as an
environment variable and is used by `api/translate.js`.

## Files

- `index.html`, `styles.css`, `app.js` - the app (no key field, no key in code)
- `api/translate.js` - server function that calls Gemini with your key
- `vercel.json` - runs the function in Tokyo (`hnd1`) and gives it up to 60 seconds for audio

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
- It hears the device microphone. For an online call, play the call through
  speakers, not headphones.
- One spoken language at a time. Use **Swap languages** when the other side talks.
- Each phrase is one Gemini request. A long meeting can exceed the free tier's
  limits; when that happens the app keeps the words and translates them once the
  limit clears.

## Limits built in

- Text: 5,000 characters per request
- AI Audio recordings: about 3 MB of audio, roughly 10 minutes at the app's recording quality (Live Mic has no such limit)
- The function only answers requests coming from the site's own pages

Every visitor's translations count against your Gemini quota.
