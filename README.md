# Cuegram

A self-hosted voice AI platform modelled on Deepgram: speech-to-text, text-to-speech, voice agents and audio/text intelligence, with a marketing site, a developer console (projects, API keys, usage, team, billing) and interactive playgrounds. All speech models run locally on CPU. No GPU and no third-party speech API are needed.

## Quick start

```bash
cd ~/Documents/cuegram
npm install
npm run build        # builds the web app into dist/
npm start            # http://127.0.0.1:4000
```

Open http://127.0.0.1:4000, sign up (every new account gets $200 of credit in its first project), and use the playgrounds or create an API key.

The first request to each model downloads its weights into `.models/`, about 450 MB for the defaults. To fetch them ahead of time, run `npm run warmup`. To also get Cue Pro and the local LLM, run `npm run warmup -- --all`.

For development with hot reload, run `npm run dev`. The API runs on :4000 and Vite on :5173 (open :5173).

To check every API end to end against a running server, create a key in the console and run:

```bash
CUEGRAM_API_KEY=... npm run smoke
```

## What's inside

| Area | Cuegram | Engine |
|---|---|---|
| Speech-to-text, pre-recorded | `POST /v1/listen` (raw bytes or `{url}`; callback mode) | Whisper (tiny/base/small) via ONNX, word timestamps |
| Speech-to-text, live | `WSS /v1/listen` (interim results, endpointing, VAD events, UtteranceEnd, KeepAlive/Finalize/CloseStream) | Whisper and an energy VAD |
| Transcript features | smart_format, punctuate, diarize (beta), utterances, paragraphs, numerals, redact, keyterm, search, replace, profanity_filter, filler_words, multichannel | Custom pipeline; diarization uses WavLM x-vectors and clustering |
| Text-to-speech | `POST /v1/speak` (mp3/wav/opus/flac/aac/μ-law/A-law) and `WSS /v1/speak` (Speak/Flush/Clear/Close) | Kokoro-82M, 27 voices (`lyra-*-en`) |
| Voice agent | `WSS /v1/agent/converse`: Settings, barge-in, function calling (client- and server-side), bring-your-own LLM, latency metrics | STT, then an LLM, then TTS |
| Intelligence | summarize, topics, intents, sentiment, entities on `/v1/listen` and `POST /v1/read` | Claude (or an OpenAI-compatible endpoint); built-in analyzer when no LLM is configured |
| Platform | API keys with roles and expiry, temporary tokens (`/v1/auth/grant`), Management API (projects, keys, members, usage, requests, balances), per-plan concurrency limits, credit balance with 402 at $0 | SQLite (`node:sqlite`) |
| Console | Dashboard, API Keys, Usage (chart and logs with request details), Project & Team (invites, roles), Billing (credits, auto-reload, plans), Account, project switcher | React + Vite |
| Website | Home with a live TTS demo, Pricing (rate tables, concurrency calculator, FAQ), product pages, API docs, contact sales, login/signup | |

Full API reference: `/docs` in the running app.

## LLM configuration

The voice agent's "think" step and the intelligence features use, in order of preference:

1. **Claude.** Set `ANTHROPIC_API_KEY` in `.env`. The default model is `claude-opus-5-5`. Agents can pick Opus, Sonnet or Haiku 5.5 per session. Refusal fallbacks are enabled on Opus and Sonnet.
2. **Any OpenAI-compatible endpoint**, such as DeepSeek or Ollama. Set `OPENAI_COMPAT_BASE_URL`, `OPENAI_COMPAT_API_KEY` and `OPENAI_COMPAT_MODEL`.
3. **Local**: Qwen 2.5 0.5B running on the server. It keeps everything working offline, but its answers are much weaker.

Without a cloud LLM, intelligence features fall back to a built-in analyzer: extractive summaries, keyword topics, rule-based intents and lexicon sentiment.

Copy `.env.example` to `.env` to configure ports, storage paths, the diarization threshold and the above.

## Notes and limitations

- **Billing runs in test mode.** "Add credits" and plan upgrades record credit without charging a card. Connect a payment provider before charging real customers.
- **Per-word `confidence` is always 1.0.** The models don't produce calibrated confidences.
- **Diarization is beta.** It is reliable for distinct voices, and similar voices of the same gender can merge (tune `DIARIZE_THRESHOLD`). It isn't available on live streams.
- **Language:** recognition supports 40+ languages; TTS voices are English only.
- **Speed:** on a laptop CPU, Cue Base transcribes at about 10× real time, and TTS produces the first sentence in about 1–2 s.
- **Security:** `url`, `callback`, BYO-LLM `endpoint` and server-side function URLs are fetched by the server. It only connects to public addresses, and re-checks after DNS lookup and on every redirect. Set `ALLOW_PRIVATE_URLS=true` only for local development.
- **Login limits** are counted per client IP address, in memory. If a proxy or load balancer on another machine sits in front of Cuegram, set `TRUST_PROXY` (see `.env.example`); otherwise all visitors look like one client and share the limits.
- **Not copied:** Cuegram is an independent implementation. It uses no Deepgram code, models, branding or customer content.

## Project layout

```
server/            Express + ws API server
  routes/v1.js       public API (/v1/listen, /speak, /read, /models, /auth/grant, management)
  routes/console.js  console API (/api: auth, projects, keys, team, usage, billing)
  ws/                streaming listen, streaming speak, voice agent
  engines/           audio (ffmpeg), stt, tts, diarize, vad, llm, intelligence, postprocess
web/src/           React app (marketing site, console, playgrounds)
scripts/           dev runner, smoke test, model warmup, sample generator
data/              SQLite database (created on first run)
.models/           downloaded model weights
```
