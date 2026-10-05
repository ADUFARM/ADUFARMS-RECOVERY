"""Vercel build step: publish the static files from the CDN.

Vercel serves everything under ``public/`` straight from its CDN (fast, no Python needed) and tells Flask apps not to use
Flask's own ``static`` folder. ADUFARMS keeps its source files in ``static/`` and links to them as ``/static/...``, so this
copies ``static/`` to ``public/static/``. Uploaded profile photos are never copied: they live in the database.

    python tools/build_public.py
"""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "static"
TARGET = ROOT / "public" / "static"

SKIP_DIRS = {SOURCE / "images" / "dashboard" / "custom"}                    # uploads
KEEP_USER_FILES = {"team.jpg"}                                              # the default avatar is part of the app


def wanted(path: Path) -> bool:
    if any(parent in SKIP_DIRS for parent in path.parents):
        return False
    if path.parent == SOURCE / "images" / "users" and path.name not in KEEP_USER_FILES:
        return False
    return path.suffix.lower() not in {".pdf"} or path.parent.name != "invoices"   # keep the build small


def main():
    if TARGET.exists():
        shutil.rmtree(TARGET)
    copied = 0
    for path in SOURCE.rglob("*"):
        if path.is_file() and wanted(path):
            destination = TARGET / path.relative_to(SOURCE)
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, destination)
            copied += 1
    print(f"build_public: copied {copied} static files to {TARGET.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
