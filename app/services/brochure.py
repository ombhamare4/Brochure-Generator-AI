"""Brochure generation pipeline: crawl relevant pages, then write the brochure."""

import logging
from collections.abc import Iterator
from typing import Callable

from app.config import settings
from app.services.crawler import fetch_website_contents
from app.services.llm import client, select_relevant_links

logger = logging.getLogger(__name__)

BROCHURE_SYSTEM_PROMPT = """You are an assistant that analyzes the contents of several
relevant pages from a company website and creates a short, engaging brochure about the
company for prospective customers, investors and recruits. Respond in markdown without
code fences. Include details of company culture, customers and careers/jobs if you have
the information."""

MAX_CONTEXT_CHARS = 20_000

ProgressCallback = Callable[[str], None]


def fetch_page_and_all_relevant_links(
    company_name: str,
    url: str,
    model: str | None = None,
    on_progress: ProgressCallback | None = None,
) -> str:
    """Fetch the landing page plus all LLM-selected relevant pages as one text blob."""

    def report(message: str) -> None:
        if on_progress:
            on_progress(message)

    report("Landing Page")
    contents = "Landing page:\n" + fetch_website_contents(url)

    report("Selecting relevant links")
    relevant_links = select_relevant_links(url, model=model)
    logger.info("Selected %d relevant links for %s", len(relevant_links), company_name)

    for link in relevant_links:
        link_type = link.get("type", "page")
        report(link_type.title())
        contents += f"\n\n{link_type}:\n" + fetch_website_contents(link["url"])

    return contents[:MAX_CONTEXT_CHARS]


def get_brochure_user_prompt(
    company_name: str,
    url: str,
    model: str | None = None,
    on_progress: ProgressCallback | None = None,
) -> str:
    """Build the user prompt containing the crawled website content."""
    contents = fetch_page_and_all_relevant_links(
        company_name, url, model=model, on_progress=on_progress
    )
    return (
        f"You are looking at a company called: {company_name}\n"
        "Here are the contents of its landing page and other relevant pages; "
        "use this information to build a short brochure of the company in markdown.\n\n"
        + contents
    )


def _brochure_messages(
    company_name: str,
    url: str,
    model: str | None,
    on_progress: ProgressCallback | None,
) -> list[dict[str, str]]:
    return [
        {"role": "system", "content": BROCHURE_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": get_brochure_user_prompt(
                company_name, url, model=model, on_progress=on_progress
            ),
        },
    ]


def create_brochure(
    company_name: str,
    url: str,
    model: str | None = None,
    on_progress: ProgressCallback | None = None,
) -> str:
    """Generate the full brochure markdown in one shot."""
    messages = _brochure_messages(company_name, url, model, on_progress)
    if on_progress:
        on_progress("Creating Brochure")
    response = client.chat.completions.create(
        model=model or settings.default_model,
        messages=messages,
    )
    return response.choices[0].message.content or ""


def stream_brochure(
    company_name: str,
    url: str,
    model: str | None = None,
    on_progress: ProgressCallback | None = None,
) -> Iterator[str]:
    """Yield the brochure markdown incrementally as the LLM streams it."""
    messages = _brochure_messages(company_name, url, model, on_progress)
    if on_progress:
        on_progress("Creating Brochure")
    stream = client.chat.completions.create(
        model=model or settings.default_model,
        messages=messages,
        stream=True,
    )
    for chunk in stream:
        if chunk.choices and chunk.choices[0].delta.content:
            yield chunk.choices[0].delta.content
