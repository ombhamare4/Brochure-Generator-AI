"""Pydantic request/response models."""

from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator


class BrochureRequest(BaseModel):
    """Payload for brochure generation endpoints."""

    company_name: str = Field(..., min_length=1, max_length=200)
    url: str = Field(..., min_length=1, max_length=2000)
    model: str | None = Field(default=None, description="Optional LLM model override.")

    @field_validator("company_name", "url", mode="before")
    @classmethod
    def strip_whitespace(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        candidate = value if "://" in value else f"https://{value}"
        parsed = urlparse(candidate)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or "." not in parsed.netloc:
            raise ValueError("Please enter a valid website URL, e.g. https://huggingface.co")
        return candidate


class BrochureResponse(BaseModel):
    """Non-streaming brochure result."""

    markdown: str
    elapsed_seconds: float
    model: str
