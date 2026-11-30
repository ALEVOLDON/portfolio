#!/usr/bin/env python3
"""
Generate lively English audio versions of Telegram audio posts using Gemini 2.5 Flash TTS
(same model and voice 'Orus' as Dump-Assistant-Bot's Russian audio posts).

For each audio post in public/data/posts.json that doesn't yet have `audio_en`:
  1. Finds the companion text post published right before it (id - 1 or within 180s).
  2. Rewrites the companion post into a lively 30-55s conversational English mini-podcast
     script using Gemini 2.5 Flash.
  3. Synthesizes speech using Gemini 2.5 Flash TTS (voice: Orus).
  4. Encodes PCM to 96 kbps MP3 via ffmpeg and saves alongside the RU audio as `...-en.mp3`.
  5. Writes `audio_en` URL into public/data/posts.json.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

if sys.stdout and sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

ROOT_DIR = Path(__file__).resolve().parent.parent
POSTS_JSON = ROOT_DIR / "public" / "data" / "posts.json"
LOCAL_MEDIA_ROOT = ROOT_DIR / "public" / "media"

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
SCRIPT_MODEL = "gemini-2.5-flash"
TTS_MODEL = "gemini-2.5-flash-preview-tts"
TTS_VOICE = "Orus"

AUDIO_SCRIPT_EN_SYSTEM_PROMPT = """You are an experienced host and author of a tech & creative-coding Telegram channel.
Your task is to rewrite the given post into a short, lively, natural spoken English script for voice narration (mini-podcast format, 30-55 seconds).

Rules:
- Write in natural, vivid, conversational English — as if you are calmly and enthusiastically sharing this update with a friend.
- No Markdown formatting, asterisks, hashes, emojis, URLs, hashtags, or code blocks.
- Do not spell out filenames, terminal commands, or technical identifiers character by character — explain what they do in plain spoken English.
- Use short sentences and natural pauses (periods, em-dashes, commas) — avoid stiff corporate phrasing.
- Do not open with generic greetings like "Hey everyone, welcome back!". Jump straight into the story.
- Target length: 350-750 characters (roughly 30-55 seconds of speech).
- Return ONLY the ready-to-read spoken script, with no stage directions in brackets and no extra commentary."""

EN_TTS_STYLE_INSTRUCTION = (
    "Read this text aloud in English as naturally and lively as an experienced tech channel host "
    "in a short audio podcast: calm confident pace, vivid natural intonations and pauses, "
    "no robotic announcer tone."
)

AUDIO_LINK_RE = re.compile(
    r"[-*]\s+\[(?:audio|voice)\]\((https?://[^)\s]+|/media/[^)\s]+)\)",
    re.IGNORECASE,
)


def load_env_candidates() -> None:
    candidates = [
        ROOT_DIR / ".env",
        ROOT_DIR / ".env.local",
        Path(r"D:\_CODE_2026_\dump assistant bot\.env"),
    ]
    for env_path in candidates:
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


def extract_ru_audio_url(post: dict) -> str | None:
    content = str(post.get("content") or "")
    match = AUDIO_LINK_RE.search(content)
    return match.group(1).strip() if match else None


def derive_en_audio_paths(ru_url: str) -> tuple[str, Path] | None:
    """Return (public_en_url, local_en_path) from a RU audio URL."""
    rel_match = re.search(r"/media/(.+)$", ru_url)
    if not rel_match:
        return None
    rel_path = rel_match.group(1)
    if rel_path.lower().endswith("-en.mp3"):
        return None
    base, ext = os.path.splitext(rel_path)
    en_rel = f"{base}-en.mp3"
    en_url = re.sub(r"/media/.+$", f"/media/{en_rel}", ru_url)
    en_local_path = LOCAL_MEDIA_ROOT / Path(en_rel)
    return en_url, en_local_path


def parse_iso_ts(value: str) -> float | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except Exception:
        return None


def strip_meta_sections(content: str) -> str:
    text = str(content or "")
    m = re.search(r"\n##\s+(Media|Links|Tags)\b", text, re.IGNORECASE)
    if m:
        text = text[: m.start()]
    return text.strip()


def find_companion_post(audio_post: dict, posts_by_id: dict[int, dict], all_posts: list[dict]) -> dict | None:
    """Find the text post immediately preceding this audio post."""
    post_id = audio_post.get("id")
    if isinstance(post_id, int):
        for delta in (1, 2):
            cand = posts_by_id.get(post_id - delta)
            if cand and not extract_ru_audio_url(cand):
                body = strip_meta_sections(cand.get("content_en") or cand.get("content") or "")
                if len(body) >= 40:
                    return cand

    audio_ts = parse_iso_ts(audio_post.get("date", ""))
    if audio_ts is None:
        return None

    best = None
    best_diff = 180.0
    for cand in all_posts:
        if cand is audio_post or extract_ru_audio_url(cand):
            continue
        cand_ts = parse_iso_ts(cand.get("date", ""))
        if cand_ts is None:
            continue
        diff = audio_ts - cand_ts
        if 0 <= diff <= best_diff:
            body = strip_meta_sections(cand.get("content_en") or cand.get("content") or "")
            if len(body) >= 40:
                best = cand
                best_diff = diff
    return best


def gemini_request(endpoint: str, api_key: str, payload: dict, timeout: int = 90) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=data,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")[:400]
        raise RuntimeError(f"Gemini API HTTP {e.code}: {err_body}") from e


def build_english_script(api_key: str, source_text: str) -> str:
    endpoint = f"{GEMINI_BASE_URL}/models/{SCRIPT_MODEL}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": AUDIO_SCRIPT_EN_SYSTEM_PROMPT}]},
        "contents": [
            {
                "role": "user",
                "parts": [{"text": f"<post_to_narrate>\n{source_text}\n</post_to_narrate>"}],
            }
        ],
        "generationConfig": {"temperature": 0.7},
    }
    resp = gemini_request(endpoint, api_key, payload, timeout=60)
    parts = resp.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise RuntimeError("Gemini script model returned empty text.")
    return text


def encode_pcm_to_mp3(pcm_bytes: bytes, sample_rate: int = 24000) -> bytes:
    proc = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel", "error",
            "-f", "s16le",
            "-ar", str(sample_rate),
            "-ac", "1",
            "-i", "pipe:0",
            "-c:a", "libmp3lame",
            "-b:a", "96k",
            "-f", "mp3",
            "pipe:1",
        ],
        input=pcm_bytes,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg failed ({proc.returncode}): {proc.stderr.decode('utf-8', errors='replace')}")
    return proc.stdout


def synthesize_english_mp3(api_key: str, script: str, voice: str = TTS_VOICE) -> bytes:
    endpoint = f"{GEMINI_BASE_URL}/models/{TTS_MODEL}:generateContent"
    prompt = f"{EN_TTS_STYLE_INSTRUCTION}\n\n{script}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice}
                }
            },
        },
    }
    resp = gemini_request(endpoint, api_key, payload, timeout=90)
    parts = resp.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    audio_part = next((p for p in parts if p.get("inlineData", {}).get("data")), None)
    if not audio_part:
        raise RuntimeError("Gemini TTS did not return inlineData audio.")

    inline = audio_part["inlineData"]
    raw_mime = str(inline.get("mimeType") or "audio/L16;codec=pcm;rate=24000")
    raw_bytes = base64.b64decode(inline["data"])
    if len(raw_bytes) < 1000:
        raise RuntimeError("Gemini TTS returned unexpectedly small audio buffer.")

    if "mpeg" in raw_mime or "mp3" in raw_mime:
        return raw_bytes

    rate_match = re.search(r"rate=(\d+)", raw_mime, re.IGNORECASE)
    sample_rate = int(rate_match.group(1)) if rate_match else 24000
    return encode_pcm_to_mp3(raw_bytes, sample_rate)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate English TTS audio for Telegram audio posts.")
    parser.add_argument("--force", action="store_true", help="Regenerate even if audio_en already exists.")
    parser.add_argument("--dry-run", action="store_true", help="Show which audio posts would be generated.")
    parser.add_argument("--voice", type=str, default=TTS_VOICE, help=f"Gemini TTS voice (default: {TTS_VOICE})")
    args = parser.parse_args()

    load_env_candidates()
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key and not args.dry_run:
        print("Error: GEMINI_API_KEY not found in environment or .env files.", file=sys.stderr)
        sys.exit(1)

    if not POSTS_JSON.is_file():
        print(f"Error: {POSTS_JSON} not found.", file=sys.stderr)
        sys.exit(1)

    data = json.loads(POSTS_JSON.read_text(encoding="utf-8"))
    posts: list[dict] = data.get("posts", [])
    posts_by_id = {p["id"]: p for p in posts if isinstance(p.get("id"), int)}

    generated = 0
    skipped = 0

    for post in posts:
        ru_url = extract_ru_audio_url(post)
        if not ru_url:
            continue

        derived = derive_en_audio_paths(ru_url)
        if not derived:
            continue
        en_url, en_local_path = derived

        if not args.force and post.get("audio_en") and en_local_path.is_file():
            skipped += 1
            continue

        companion = find_companion_post(post, posts_by_id, posts)
        if not companion:
            print(f"[SKIP] Audio post #{post.get('id')}: no companion text post found.")
            skipped += 1
            continue

        source_text = strip_meta_sections(companion.get("content_en") or companion.get("content") or "")
        if not source_text:
            print(f"[SKIP] Audio post #{post.get('id')}: companion post #{companion.get('id')} has empty body.")
            skipped += 1
            continue

        if args.dry_run:
            print(f"[DRY-RUN] Post #{post.get('id')} <- companion #{companion.get('id')} -> {en_local_path.name}")
            generated += 1
            continue

        print(f"[TTS] Post #{post.get('id')} (from #{companion.get('id')}): rewriting script...", flush=True)
        script = build_english_script(api_key, source_text)
        print(f"      Script ready ({len(script)} chars). Synthesizing Gemini TTS ({args.voice})...", flush=True)
        mp3_bytes = synthesize_english_mp3(api_key, script, voice=args.voice)

        en_local_path.parent.mkdir(parents=True, exist_ok=True)
        en_local_path.write_bytes(mp3_bytes)
        post["audio_en"] = en_url
        generated += 1
        print(f"      Saved {en_local_path.name} ({len(mp3_bytes) / 1024:.1f} KB)", flush=True)

        # Save after each post so progress is preserved
        POSTS_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        time.sleep(1.0)

    print(f"[DONE] generated={generated}, skipped={skipped}")


if __name__ == "__main__":
    main()
