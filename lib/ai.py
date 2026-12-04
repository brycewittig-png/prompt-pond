"""LLM calls through the Gemini, OpenAI and Anthropic SDKs, plus local Ollama."""

import logging
import os

logger = logging.getLogger(__name__)

DEFAULT_SYSTEM = (
    "You are {name} in PromptPond, a local multi-AI hub. {persona} "
    "Answer directly and concisely. Plain text, no markdown headings."
)

# provider_key values the routers/DB may hold -> the backend that serves them.
_PROVIDER_ALIASES = {
    "openai": "openai",
    "gemini": "gemini",
    "google": "gemini",
    "anthropic": "anthropic",
    "claude": "anthropic",
}

# Env vars that unlock each backend (first one set wins).
_KEY_ENV = {
    "openai": ("OPENAI_API_KEY",),
    "gemini": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
    "anthropic": ("ANTHROPIC_API_KEY",),
}

# Human wording for a model's status, used in error messages.
_STATUS_PHRASES = {
    "needs_key": "missing its API key",
    "offline": "offline",
}

_clients: dict = {}


def _env_key(backend: str) -> str:
    for name in _KEY_ENV[backend]:
        value = os.environ.get(name, "")
        if value:
            return value
    return ""


def key_status(provider_key: str) -> str | None:
    """'ready' or 'needs_key' for API-key providers; None for providers that aren't key-based
    (local Ollama, Codex CLI, anything unknown) so the caller keeps using its own probe."""
    backend = _PROVIDER_ALIASES.get(provider_key)
    if backend is None:
        return None
    return "ready" if _env_key(backend) else "needs_key"


def status_phrase(model_doc: dict) -> str:
    """Readable status for a model doc, e.g. 'missing its API key' or 'offline'."""
    status = model_doc.get("status")
    return _STATUS_PHRASES.get(status, str(status))


def llm_key() -> str:
    """Return any configured cloud API key; raise if none is set."""
    for backend in _KEY_ENV:
        key = _env_key(backend)
        if key:
            return key
    raise RuntimeError("No API key set (GEMINI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY)")


def _require_key(backend: str) -> str:
    key = _env_key(backend)
    if not key:
        raise RuntimeError(f"{_KEY_ENV[backend][0]} is not set")
    return key


def _get_client(backend: str):
    client = _clients.get(backend)
    if client is None:
        key = _require_key(backend)
        if backend == "openai":
            from openai import AsyncOpenAI

            client = AsyncOpenAI(api_key=key)
        elif backend == "gemini":
            from google import genai

            client = genai.Client(api_key=key)
        else:
            from anthropic import AsyncAnthropic

            client = AsyncAnthropic(api_key=key)
        _clients[backend] = client
    return client


async def _openai_completion(model_name: str, system_message: str, prompt: str) -> str:
    messages = []
    if system_message:
        messages.append({"role": "system", "content": system_message})
    messages.append({"role": "user", "content": prompt})
    resp = await _get_client("openai").chat.completions.create(model=model_name, messages=messages)
    return resp.choices[0].message.content or ""


async def _gemini_completion(model_name: str, system_message: str, prompt: str) -> str:
    from google.genai import types

    config = types.GenerateContentConfig(system_instruction=system_message or None)
    resp = await _get_client("gemini").aio.models.generate_content(
        model=model_name, contents=prompt, config=config
    )
    return resp.text or ""


async def _anthropic_completion(model_name: str, system_message: str, prompt: str) -> str:
    kwargs = {"system": system_message} if system_message else {}
    resp = await _get_client("anthropic").messages.create(
        model=model_name,
        max_tokens=2048,
        messages=[{"role": "user", "content": prompt}],
        **kwargs,
    )
    return "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")


_COMPLETERS = {
    "openai": _openai_completion,
    "gemini": _gemini_completion,
    "anthropic": _anthropic_completion,
}


async def run_completion(
    provider_key: str, model_name: str, system_message: str, prompt: str, max_chars: int = 4000
) -> str:
    """One-shot completion. Returns the response text, trimmed to max_chars.

    provider_key "local" goes to the user's own Ollama (free); "gemini", "openai" and
    "anthropic" use their own SDKs and API keys.
    """
    if provider_key == "local":
        from lib.ollama import ollama_completion

        return await ollama_completion(model_name, system_message, prompt, max_chars)

    backend = _PROVIDER_ALIASES.get(provider_key)
    if backend is None:
        raise RuntimeError(
            f"Provider '{provider_key}' is not supported here. Use 'gemini', 'openai', 'anthropic' or 'local'."
        )
    text = await _COMPLETERS[backend](model_name, system_message, prompt)
    return text.strip()[:max_chars]
