"""LLM calls through the Gemini and OpenAI SDKs, plus local Ollama."""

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
}

_openai_client = None
_gemini_client = None


def _gemini_key() -> str:
    return os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or ""


def llm_key() -> str:
    """Return a configured cloud API key (Gemini first, then OpenAI); raise if neither is set."""
    key = _gemini_key() or os.environ.get("OPENAI_API_KEY", "")
    if not key:
        raise RuntimeError("Neither GEMINI_API_KEY nor OPENAI_API_KEY is set")
    return key


def _get_openai():
    global _openai_client
    if _openai_client is None:
        key = os.environ.get("OPENAI_API_KEY", "")
        if not key:
            raise RuntimeError("OPENAI_API_KEY is not set")
        from openai import AsyncOpenAI

        _openai_client = AsyncOpenAI(api_key=key)
    return _openai_client


def _get_gemini():
    global _gemini_client
    if _gemini_client is None:
        key = _gemini_key()
        if not key:
            raise RuntimeError("GEMINI_API_KEY is not set")
        from google import genai

        _gemini_client = genai.Client(api_key=key)
    return _gemini_client


async def _openai_completion(model_name: str, system_message: str, prompt: str) -> str:
    messages = []
    if system_message:
        messages.append({"role": "system", "content": system_message})
    messages.append({"role": "user", "content": prompt})
    resp = await _get_openai().chat.completions.create(model=model_name, messages=messages)
    return resp.choices[0].message.content or ""


async def _gemini_completion(model_name: str, system_message: str, prompt: str) -> str:
    from google.genai import types

    config = types.GenerateContentConfig(system_instruction=system_message or None)
    resp = await _get_gemini().aio.models.generate_content(
        model=model_name, contents=prompt, config=config
    )
    return resp.text or ""


async def run_completion(
    provider_key: str, model_name: str, system_message: str, prompt: str, max_chars: int = 4000
) -> str:
    """One-shot completion. Returns the response text, trimmed to max_chars.

    provider_key "local" goes to the user's own Ollama (free); "openai" and "gemini"
    use their own SDKs and API keys.
    """
    if provider_key == "local":
        from lib.ollama import ollama_completion

        return await ollama_completion(model_name, system_message, prompt, max_chars)

    backend = _PROVIDER_ALIASES.get(provider_key)
    if backend is None:
        raise RuntimeError(
            f"Provider '{provider_key}' is not supported. Use 'openai', 'gemini' or 'local'."
        )

    if backend == "openai":
        text = await _openai_completion(model_name, system_message, prompt)
    else:
        text = await _gemini_completion(model_name, system_message, prompt)
    return text.strip()[:max_chars]