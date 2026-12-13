# Dr Makgene's Notes

A note-taking and interpreting app for doctors who consult by telehealth in South Africa.

During a **live consultation** it:

- **interprets both ways** in all 11 official spoken languages (English, Afrikaans, isiZulu, isiXhosa, Sesotho, Setswana, Sepedi, Xitsonga, Tshivenda, siSwati, isiNdebele):
  - what the **patient** says in their language appears in English for the doctor;
  - what the **doctor** says in English appears in the patient's language, read aloud where the device has a voice, and shown in large captions on a **patient screen** the doctor shares in the video call;
- **writes the clinical note itself**, in SOAP form, while you talk: presenting complaint, history, pertinent negatives, medication, allergies, vitals, assessment, ICD-10 codes, plan, follow-up, red flags and patient instructions in English and in the patient's language;
- has an **AI assistant** that has read the consultation and does the admin: corrects the note, writes sick notes, referral letters and scripts, and answers "what did the patient say about…";
- **works offline**: it opens with no internet, keeps a live note with an offline engine, interprets common phrases from an offline phrasebook, records speech to transcribe later, and catches up by itself when the connection returns.

> It supports the doctor's documentation and interpreting. It does not replace clinical judgment: review every note and every translation that matters for safety.

## Using it

1. Open the app in **Chrome or Edge** on the laptop you consult from, and install it (the install icon in the address bar) so it opens like a normal program, even offline.
2. **Settings** → enter your name, practice number and HPCSA number, and your **Anthropic API key** (create one at console.anthropic.com → API keys). Set a **PIN** to encrypt patient records on the device.
3. **New consultation** → pick the patient's language → Start.
4. Talk:
   - **Tap who is speaking**: tap _Patient_ or _Me_ (or press Alt+P / Alt+D) as you take turns; or type.
   - **Listen to the call** (Settings → Speech → Capture): your microphone is you, and the video call's sound is the patient, both at once, hands-free. Share the call's browser tab with "share tab audio" ticked. Wear headphones.
   - **Phrases** tab: tap a ready phrase to say it in the patient's language, which also works offline.
5. Click **Patient screen** and share that window in the call, so the patient reads your words in their language.
6. Watch the note fill in on the right. **Write note with AI** gives the full note; **End & finish note** finalises it. Copy it into your practice system, or print / save as PDF.
7. **Documents** and **Assistant** write sick notes, referrals and scripts. Placeholders such as `[patient name]` are filled in on your device when you print or copy.

## Speech engines

| Engine                                       | Languages                                                    | Offline                                                       | Notes                                                    |
| -------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------- |
| **Browser** (default)                        | Good for English, Afrikaans, isiZulu; others vary by browser | No (offline it records for later if a cloud engine is set up) | Free, live words as you speak                            |
| **Google Cloud speech-to-text**              | South African languages                                      | Records offline, transcribes when back online                 | Needed to "listen to the call". One Google Cloud API key |
| **Transcription server** (OpenAI-compatible) | Whatever model you run                                       | Yes, if the server is on the practice network                 | e.g. a Whisper or SA-language model on a practice PC     |
| **Typing only**                              | All                                                          | Yes                                                           |                                                          |

Each engine names languages its own way. The codes are in Settings → Speech → "Show language codes", where you can change them if a provider renames one. South African Sign Language (official since 2023) is not supported: it has no speech to transcribe.

## Privacy (POPIA)

- Everything is stored **only on the device** (IndexedDB). With a PIN, every record is encrypted with AES-256-GCM under a key derived from the PIN (PBKDF2, 310 000 rounds), and the app locks when idle.
- The patient's **name, ID number and folder number are never sent** to any AI or speech service. The AI sees the conversation and age, sex and language only. The app fills identifiers into documents locally.
- Text goes from the device straight to the services you set up (Anthropic; Google if enabled), with your own keys. There is no server of ours in between.
- Your API keys are stored only on the device (encrypted with the PIN). Anyone using this browser profile can use them, so use the PIN and your own device profile.
- **Back up** (Settings → Your data) exports a plain JSON file: keep it encrypted. Losing the PIN means losing the data; that is the point of the encryption.

## Offline, precisely

| With no internet                    | What happens                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Opening the app                     | Works (service worker cache), after it has been opened once online                                                           |
| Doctor → patient, phrasebook phrase | Interpreted instantly. Starter phrases show "not yet checked" until a first-language speaker confirms them in the Phrasebook |
| Doctor → patient, anything else     | Queued; the closest offline phrase is offered                                                                                |
| Patient → doctor                    | Queued for interpretation; kept word for word in the note                                                                    |
| Speech                              | Recorded on the device and transcribed later (cloud engine), or live via a LAN transcription server                          |
| The note                            | Built live by the offline engine; the AI note replaces it when you are back online                                           |
| Corrections and online translations | Remembered, so the same sentence works offline next time                                                                     |

## Development

```bash
bun install          # or npm install
bun run dev          # http://localhost:5173
bun run test         # unit tests (offline note engine)
bun run build        # type-check and build to dist/ (with the offline service worker)
bun run test:e2e     # end-to-end in Chromium, with the Claude API mocked
```

The app is static files: host `dist/` on any HTTPS host (GitHub Pages, Netlify, Cloudflare Pages, an internal server). Microphone, screen sharing and the service worker need HTTPS (or localhost).

**Layout**

- `src/lib/languages.ts`: the 11 languages and their codes per engine
- `src/lib/ai.ts`: Claude interpreter, clinical note (structured output) and the assistant (tool use)
- `src/lib/localNotes.ts`: the offline note engine; `src/lib/icd10.ts`: offline ICD-10 list
- `src/lib/speech.ts`: browser recognition, utterance-by-utterance recording of the mic and the call audio
- `src/lib/cloud.ts`: Google speech-to-text / Translation, OpenAI-compatible transcription
- `src/lib/db.ts`, `src/lib/crypto.ts`: encrypted on-device storage
- `src/lib/phrasebook.ts`: offline phrases and translation memory
- `src/store.ts`: the consultation pipeline (capture → transcribe → interpret → caption → note) and offline queue
