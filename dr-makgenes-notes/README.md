# Dr Makgene's Notes

A note-taking and interpreting app for doctors who consult by telehealth in South Africa.

During a **live consultation** it:

- **interprets both ways** in all 11 official spoken languages (English, Afrikaans, isiZulu, isiXhosa, Sesotho, Setswana, Sepedi, Xitsonga, Tshivenda, siSwati, isiNdebele):
  - what the **patient** says in their language appears in English for the doctor;
  - what the **doctor** says in English appears in the patient's language, read aloud in their language (the laptop's own voice, or Microsoft Azure's South African voices), and shown in large captions on a **patient screen** the doctor shares in the video call;
- **writes the clinical note itself**, in SOAP form, while you talk: presenting complaint, history, pertinent negatives, medication, allergies, vitals, assessment, ICD-10 codes, plan, follow-up, red flags and patient instructions in English and in the patient's language;
- has an **AI assistant** that has read the consultation and does the admin: corrects the note, writes sick notes, referral letters and scripts, and answers "what did the patient say about…";
- **works offline**: it opens with no internet, keeps a live note with an offline engine, interprets common phrases from an offline phrasebook, records speech to transcribe later, and catches up by itself when the connection returns.

> It supports the doctor's documentation and interpreting. It does not replace clinical judgment: review every note and every translation that matters for safety.

## On the web

The app lives at **https://dr-makgenes-notes.vercel.app** (Vercel team BSKM Tech, project `dr-makgenes-notes`). A doctor opens that address in Chrome or Edge on a laptop or phone, types their name and the access code the practice gave them on the welcome screen, and starts consulting. Nothing to install.

- **No keys for doctors.** The practice's keys are kept once on Vercel (Project → Settings → Environment Variables) and the website adds them to each request, so the AI, the South African voices and Google speech work for every doctor straight away:

  | Variable                       | What it turns on                                                                              |
  | ------------------------------ | --------------------------------------------------------------------------------------------- |
  | `ANTHROPIC_API_KEY`            | Interpreting, notes, assistant                                                                |
  | `AZURE_SPEECH_KEY`             | South African voices (Microsoft)                                                              |
  | `AZURE_SPEECH_REGION`          | The Speech resource's region (default `southafricanorth`)                                     |
  | `GOOGLE_API_KEY`               | Listening in isiXhosa, Sesotho and the other languages Chrome can't hear, and Google's voices |
  | `DMN_ADMIN_PASSWORD`           | The practice admin page (at least 12 characters)                                              |
  | `SUPABASE_URL`, `SUPABASE_KEY` | The doctor accounts database (already set; not secrets)                                       |

  After adding or changing one, redeploy (Deployments → ⋯ → Redeploy). A doctor can still enter their own key in Settings ("Use my own key"), which then takes precedence.

- **Doctors and billing.** Only doctors with an access code use the practice's keys. Open **https://dr-makgenes-notes.vercel.app/#admin** (or Settings → Practice access → Practice admin), sign in with `DMN_ADMIN_PASSWORD`, add each doctor with a monthly limit of consultations, and send them the code it shows once. The page shows each doctor's consultations this month and last month to bill from; you can raise a limit, pause a doctor or issue a new code. A consultation counts once, however long it runs; one already under way can finish after the limit is reached. The accounts database (Supabase project `dr-makgenes-notes`) holds only doctors, hashed codes and counts, never patient data. The first admin password used is the one it keeps: to change it later, the stored one must be reset in the database.
- **Data stays with each doctor.** Patients and notes are kept in each doctor's own browser. The website only passes AI and speech requests on; it stores nothing, so doctors never see each other's records. The patient's name and ID are never sent.
- **Cost.** Every doctor's use is billed to the practice's keys. The services only answer the app's own pages, but set a monthly spend limit with Anthropic, Microsoft and Google as the backstop.
- **Pre-launch.** The site is marked `noindex`, so search engines leave it out. Remove the `X-Robots-Tag` header in `vercel.json` at launch.
- **Updates.** Deploy the branch again on Vercel. Open copies update themselves the next time they are opened online.

## Using it

1. Open the app in **Chrome or Edge** on the laptop you consult from, and install it (the install icon in the address bar) so it opens like a normal program, even offline.
2. The welcome asks your name; **Settings** takes your practice and HPCSA numbers. Set a **PIN** to encrypt patient records on the device.
3. **New consultation** → choose _Phone call_ or _Video call_, pick the patient's language → Start.
4. Talk:
   - **Tap who is speaking**: tap _Patient_ or _Me_ (or press Alt+P / Alt+D) as you take turns; or type.
   - **Listen to the call** (Settings → Speech → Capture): your microphone is you, and the video call's sound is the patient, both at once, hands-free. Share the call's browser tab with "share tab audio" ticked. Wear headphones.
   - **Phrases** tab: tap a ready phrase to say it in the patient's language, which also works offline.
5. On a video call, click **Patient screen** and share that window in the call, so the patient reads your words in their language.
6. Watch the note fill in on the right. **Write note with AI** gives the full note; **End & finish note** finalises it. Copy it into your practice system, or print / save as PDF.
7. **Documents** and **Assistant** write sick notes, referrals and scripts. Placeholders such as `[patient name]` are filled in on your device when you print or copy.

## Before the first consultation

Run **Check** (top bar): real AI calls, the microphone, listening in each language and the read-aloud voices.

## Consulting by cellphone

Most consultations are ordinary cellphone calls, so **Phone call** is the default (change it in Settings → Speech).

1. Call the patient on your cellphone and put it **on speaker, close to the laptop**. Start the consultation in the app with _Phone call_ and the patient's cellphone number.
2. Tap **Patient** while they talk and **Me** while you talk. The patient's words appear in English for you.
3. Your words are **read aloud in the patient's language**, with the laptop's own voice or, where it has none, Microsoft Azure's South African voices (a Speech key in Settings), so the patient hears them through the call. The app ignores what the microphone picks up while it is reading aloud, so it doesn't interpret its own voice.
4. Each of your lines, and the patient instructions in the note, has **WhatsApp** and **SMS** buttons that open the message already written to the patient's number. Check it and press send. This is how the patient gets your words in writing, and the way to reach them when the laptop has no voice for their language.

Listening: Chrome's own recognition handles English, Afrikaans and isiZulu. isiXhosa, Sesotho, Setswana, Sepedi and the others are sent to Google speech-to-text when a Google key is set (Settings → Speech lists them; untick one to use the browser). If Chrome refuses a language mid-call, the app switches it to Google by itself. Google's support for each language and model varies: test each one under **Check**.

Voices: laptops have few South African voices, so the app uses Microsoft Azure AI Speech: isiZulu, Afrikaans and South African English voices, with isiXhosa, siSwati, isiNdebele and Sesotho read by the isiZulu voice (Sesotho sounds accented; free for about 500,000 characters a month; add the key under Settings → Speech). Setswana, Sepedi, Xitsonga and Tshivenda have no voice from Microsoft or Google: use WhatsApp or SMS for those, or connect Botlhale AI (optional, if they grant access), which adds Setswana, Sepedi and Tshivenda (and reads Sesotho with its Sepedi voice). The Check page lists the voice for each language and plays it.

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
- AI and speech requests pass through the website, which adds the practice's keys and keeps nothing. A doctor who enters their own key in Settings talks to the service directly; that key stays on the device, encrypted with the PIN.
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

The app is a static site plus three small functions in `api/` that hold the practice's keys (Vercel). Anywhere else, `dist/` still runs as plain static files, with each doctor's own keys. Microphone, screen sharing and the service worker need HTTPS (or localhost).

**Layout**

- `src/lib/languages.ts`: the 11 languages and their codes per engine
- `src/lib/ai.ts`: Claude interpreter, clinical note (structured output) and the assistant (tool use)
- `src/lib/localNotes.ts`: the offline note engine; `src/lib/icd10.ts`: offline ICD-10 list
- `src/lib/speech.ts`: browser recognition, utterance-by-utterance recording of the mic and the call audio
- `src/lib/cloud.ts`: Google speech-to-text / Translation, OpenAI-compatible transcription
- `src/lib/db.ts`, `src/lib/crypto.ts`: encrypted on-device storage
- `src/lib/phrasebook.ts`: offline phrases and translation memory
- `src/store.ts`: the consultation pipeline (capture → transcribe → interpret → caption → note) and offline queue
