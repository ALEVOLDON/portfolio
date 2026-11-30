#!/usr/bin/env python3
"""
Sync local Telegram media (`public/media/telegram/`) to Cloudflare R2.

Keys are uploaded under `media/telegram/...` so that with a custom R2 domain
such as `https://media.alevoldon.com` and `VITE_MEDIA_BASE_URL=https://media.alevoldon.com`,
existing `/media/telegram/...` paths in `public/data/posts.json` resolve 1:1.

Usage:
  pip install boto3
  python scripts/sync_media_r2.py --dry-run
  python scripts/sync_media_r2.py

Required environment variables (can also be placed in `.env.local` or `.env`):
  R2_ACCOUNT_ID        Cloudflare Account ID
  R2_ACCESS_KEY_ID     R2 API Token Access Key ID
  R2_SECRET_ACCESS_KEY R2 API Token Secret Access Key
  R2_BUCKET_NAME       Target R2 bucket name (e.g. alevoldon-media)
"""

from __future__ import annotations

import argparse
import mimetypes
import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
LOCAL_MEDIA_DIR = ROOT_DIR / "public" / "media" / "telegram"
KEY_PREFIX = "media/telegram"
ALLOWED_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".webp", ".gif",
    ".mp4", ".webm", ".mov",
    ".mp3", ".ogg", ".oga", ".m4a", ".wav",
}
EXPLICIT_MIME_TYPES = {
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".m4a": "audio/mp4",
    ".wav": "audio/wav",
    ".webp": "image/webp",
}
CACHE_CONTROL = "public, max-age=31536000, immutable"


def load_dotenv_files() -> None:
    for filename in (".env", ".env.local"):
        env_path = ROOT_DIR / filename
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


def get_required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        print(f"Error: missing required environment variable {name}", file=sys.stderr)
        sys.exit(1)
    return value


def list_remote_objects(s3_client, bucket: str, prefix: str) -> dict[str, int]:
    remote: dict[str, int] = {}
    paginator = s3_client.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        for obj in page.get("Contents", []):
            remote[obj["Key"]] = int(obj["Size"])
    return remote


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Telegram media to Cloudflare R2.")
    parser.add_argument("--dry-run", action="store_true", help="Show what would be uploaded without uploading.")
    parser.add_argument("--force", action="store_true", help="Re-upload files even if remote size matches.")
    args = parser.parse_args()

    load_dotenv_files()

    if not LOCAL_MEDIA_DIR.is_dir():
        print(f"Local media directory not found: {LOCAL_MEDIA_DIR}", file=sys.stderr)
        sys.exit(1)

    try:
        import boto3
        from botocore.config import Config
    except ImportError:
        print("Error: boto3 is not installed. Run: pip install boto3", file=sys.stderr)
        sys.exit(1)

    account_id = get_required_env("R2_ACCOUNT_ID")
    access_key = get_required_env("R2_ACCESS_KEY_ID")
    secret_key = get_required_env("R2_SECRET_ACCESS_KEY")
    bucket = get_required_env("R2_BUCKET_NAME")

    endpoint_url = f"https://{account_id}.r2.cloudflarestorage.com"
    s3 = boto3.client(
        "s3",
        endpoint_url=endpoint_url,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="auto",
        config=Config(signature_version="s3v4"),
    )

    local_files = sorted(
        p for p in LOCAL_MEDIA_DIR.rglob("*")
        if p.is_file() and p.suffix.lower() in ALLOWED_EXTENSIONS
    )
    print(f"Found {len(local_files)} media files in {LOCAL_MEDIA_DIR}")

    remote_objects = {} if args.force else list_remote_objects(s3, bucket, f"{KEY_PREFIX}/")
    uploaded = 0
    skipped = 0
    uploaded_bytes = 0

    for file_path in local_files:
        rel_posix = file_path.relative_to(LOCAL_MEDIA_DIR).as_posix()
        key = f"{KEY_PREFIX}/{rel_posix}"
        size = file_path.stat().st_size

        if not args.force and remote_objects.get(key) == size:
            skipped += 1
            continue

        content_type = EXPLICIT_MIME_TYPES.get(file_path.suffix.lower()) or mimetypes.guess_type(str(file_path))[0]
        content_type = content_type or "application/octet-stream"

        if args.dry_run:
            print(f"[DRY-RUN] upload {key} ({size / 1024:.1f} KB, {content_type})")
        else:
            print(f"Uploading {key} ({size / 1024:.1f} KB)...")
            s3.upload_file(
                str(file_path),
                bucket,
                key,
                ExtraArgs={
                    "ContentType": content_type,
                    "CacheControl": CACHE_CONTROL,
                },
            )

        uploaded += 1
        uploaded_bytes += size

    mode = "DRY-RUN" if args.dry_run else "DONE"
    print(
        f"[{mode}] uploaded={uploaded} ({uploaded_bytes / (1024 * 1024):.2f} MB), "
        f"skipped={skipped}"
    )


if __name__ == "__main__":
    main()
