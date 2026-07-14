# BrochureHub

Give it a company name and a website URL, and it writes a marketing brochure for you.

Under the hood it scrapes the landing page, asks an LLM which of the site's links are
actually worth reading (About, Careers, Products... not the privacy policy), scrapes
those too, and then streams a markdown brochure back to the browser token by token.

Works with OpenAI or a local Ollama model — anything that speaks the OpenAI chat API.

![Home](screenshots/home_dark.png)

## Features

- Live streaming output, so you can watch the brochure being written
- Progress chips while it crawls (landing page → link selection → each sub-page → writing)
- History sidebar backed by IndexedDB — every brochure you generate is saved locally,
  searchable, grouped by date, and can be reopened without regenerating
- Pick the model from a dropdown (configurable via env)
- Copy to clipboard, download as `.md` or standalone `.html`
- Dark/light theme, Ctrl+Enter to generate, remembers your last inputs

| Generating | Result |
|---|---|
| ![Generating](screenshots/generating_response.png) | ![Result](screenshots/response_1.png) |

There's a light theme too, if that's your thing:

![Light theme](screenshots/home_light.png)

## Running it

Python 3.12+ recommended.

```bash
python -m venv .venv
.venv\Scripts\activate          # or source .venv/bin/activate on mac/linux
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Then open http://127.0.0.1:8000.

### Picking an LLM

Configuration goes in a `.env` file (see `.env.example`). Two common setups:

**Local with Ollama** (the default — no key needed):

```env
DEFAULT_MODEL=llama3.2
AVAILABLE_MODELS=llama3.2,deepseek-r1:1.5b
```

Make sure `ollama serve` is running and you've pulled the models you list.

**OpenAI:**

```env
OPENAI_API_KEY=sk-...
DEFAULT_MODEL=gpt-4o-mini
AVAILABLE_MODELS=gpt-4o-mini,gpt-4o
```

Other knobs: `OPENAI_BASE_URL`, `CORS_ORIGINS`, `LOG_LEVEL`, `REQUEST_TIMEOUT_SECONDS`.

## How it's put together

```
app/
├── main.py            app setup, CORS, static files, serves the page
├── config.py          settings from env
├── models.py          request/response schemas + URL validation
├── routers/
│   └── brochure.py    the two API endpoints
├── services/
│   ├── crawler.py     requests + BeautifulSoup scraping
│   ├── llm.py         OpenAI-compatible client, link selection
│   └── brochure.py    the actual pipeline + prompts
├── templates/
│   └── index.html
└── static/
    ├── css/style.css
    └── js/app.js      vanilla JS, no framework
```

The frontend is deliberately plain — Tailwind (CDN), marked.js for markdown,
highlight.js for code blocks, Heroicons inlined as an SVG sprite. No build step.

## API

Two endpoints, same request body:

```json
{ "company_name": "Hugging Face", "url": "https://huggingface.co", "model": "gpt-4o-mini" }
```

`POST /api/brochure` — blocks until done, returns everything at once:

```json
{ "markdown": "...", "elapsed_seconds": 12.3, "model": "gpt-4o-mini" }
```

`POST /api/brochure/stream` — what the UI uses. Streams newline-delimited JSON,
one event per line:

```
{"type": "status", "data": "Landing Page"}
{"type": "chunk",  "data": "# Hugging Face\n"}
{"type": "done",   "data": "14.2"}
```

`status` events drive the progress chips, `chunk` events append to the brochure.
On failure you get `{"type": "error", "data": "..."}` with a readable message.

The generation pipeline runs in a worker thread and pushes events through a queue,
which is how crawl progress and LLM tokens end up interleaved in a single response.

## Notes / gotchas

- Small local models (1–3B) are hit or miss at the link-selection step since it
  requires strict JSON output. If it picks zero links, the brochure still gets
  generated from the landing page alone.
- Sites that render everything client-side (heavy JS, no SSR) won't scrape well —
  the crawler only sees the initial HTML.
- Page content is capped (8k chars per page, 20k total) to keep prompts within
  context limits for small models. Bump the constants in `services/crawler.py`
  and `services/brochure.py` if you're on a model with a big context window.
