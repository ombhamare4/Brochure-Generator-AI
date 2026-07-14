"""Website fetching and scraping utilities."""

import logging
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from app.config import settings

logger = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
    )
}

IRRELEVANT_TAGS = ("script", "style", "img", "input", "nav", "footer", "form")
MAX_PAGE_CHARS = 8_000


def _get_soup(url: str) -> BeautifulSoup:
    """Download a page and return its parsed soup."""
    response = requests.get(url, headers=HEADERS, timeout=settings.request_timeout_seconds)
    response.raise_for_status()
    return BeautifulSoup(response.content, "html.parser")


def fetch_website_links(url: str) -> list[str]:
    """Return all absolute links found on the page at ``url``."""
    soup = _get_soup(url)
    links: list[str] = []
    for anchor in soup.find_all("a", href=True):
        href = anchor["href"].strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        links.append(urljoin(url, href))
    # De-duplicate while preserving order.
    return list(dict.fromkeys(links))


def fetch_website_contents(url: str) -> str:
    """Return the title and readable text content of the page at ``url``."""
    try:
        soup = _get_soup(url)
    except requests.RequestException as exc:
        logger.warning("Failed to fetch %s: %s", url, exc)
        return ""

    title = soup.title.string.strip() if soup.title and soup.title.string else "No title found"
    if soup.body:
        for tag in soup.body(IRRELEVANT_TAGS):
            tag.decompose()
        text = soup.body.get_text(separator="\n", strip=True)
    else:
        text = ""
    return f"Webpage Title: {title}\nWebpage Contents:\n{text[:MAX_PAGE_CHARS]}\n\n"
