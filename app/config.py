"""Application configuration loaded from environment variables."""

import os
from dataclasses import dataclass, field

from dotenv import load_dotenv

load_dotenv()


def _default_models() -> list[str]:
    raw = os.getenv("AVAILABLE_MODELS", "")
    if raw.strip():
        return [m.strip() for m in raw.split(",") if m.strip()]
    return ["gpt-4o-mini", "llama3.2"]


@dataclass(frozen=True)
class Settings:
    """Runtime settings for the brochure generator."""

    # If OPENAI_API_KEY is unset we fall back to a local Ollama server,
    # which exposes an OpenAI-compatible API at /v1.
    openai_api_key: str = os.getenv("OPENAI_API_KEY", "ollama")
    openai_base_url: str | None = os.getenv(
        "OPENAI_BASE_URL",
        None if os.getenv("OPENAI_API_KEY") else "http://localhost:11434/v1",
    )
    default_model: str = os.getenv("DEFAULT_MODEL", _default_models()[0])
    available_models: list[str] = field(default_factory=_default_models)
    request_timeout_seconds: int = int(os.getenv("REQUEST_TIMEOUT_SECONDS", "20"))
    cors_origins: list[str] = field(
        default_factory=lambda: [
            o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()
        ]
    )
    log_level: str = os.getenv("LOG_LEVEL", "INFO")


settings = Settings()
