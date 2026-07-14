"""LLM client and link-selection logic (OpenAI / Ollama compatible)."""

import json
import logging

from openai import OpenAI

from app.config import settings
from app.services.crawler import fetch_website_links

logger = logging.getLogger(__name__)

client = OpenAI(api_key=settings.openai_api_key, base_url=settings.openai_base_url)

LINK_SYSTEM_PROMPT = """You are provided with a list of links found on a webpage.
You are able to decide which of the links would be most relevant to include in a brochure
about the company, such as links to an About page, a Company page, or Careers/Jobs pages.
You should respond in JSON as in this example:
{
    "links": [
        {"type": "about page", "url": "https://full.url/goes/here/about"},
        {"type": "careers page", "url": "https://another.full.url/careers"}
    ]
}
Do not include Terms of Service, Privacy, or email links. Respond with JSON only."""

MAX_LINKS_TO_CONSIDER = 100
MAX_LINKS_TO_CRAWL = 5


def _get_links_user_prompt(url: str, links: list[str]) -> str:
    """Build the user prompt asking the LLM to pick brochure-relevant links."""
    return (
        f"Here is the list of links on the website {url} - "
        "please decide which of these are relevant web links for a brochure about the company. "
        "Respond with the full https URL in JSON format. "
        "Do not include Terms of Service, Privacy, or email links.\n\n"
        "Links (some might be relative links):\n" + "\n".join(links[:MAX_LINKS_TO_CONSIDER])
    )


def select_relevant_links(url: str, model: str | None = None) -> list[dict[str, str]]:
    """Ask the LLM which links on ``url`` are worth including in a brochure."""
    links = fetch_website_links(url)
    if not links:
        return []

    response = client.chat.completions.create(
        model=model or settings.default_model,
        messages=[
            {"role": "system", "content": LINK_SYSTEM_PROMPT},
            {"role": "user", "content": _get_links_user_prompt(url, links)},
        ],
        response_format={"type": "json_object"},
    )
    try:
        selected = json.loads(response.choices[0].message.content or "{}").get("links", [])
    except json.JSONDecodeError:
        logger.warning("LLM returned non-JSON link selection; skipping extra pages.")
        return []
    return [link for link in selected if isinstance(link, dict) and link.get("url")][
        :MAX_LINKS_TO_CRAWL
    ]
