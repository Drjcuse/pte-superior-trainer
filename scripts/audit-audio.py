# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["faster-whisper==1.2.1", "av>=15,<16", "requests>=2.31"]
# ///
"""
Listens to the committed MP3s with Whisper and flags words the synthetic voice blurred.
Run it after scripts/generate-audio.py: Piper synthesis is random, so audit the files
that will ship, not a fresh synthesis.

    uv run scripts/audit-audio.py                          # the default types, medium.en
    uv run scripts/audit-audio.py --types write-from-dictation --model small.en
    uv run scripts/audit-audio.py --ids wfd-006,rs-120     # just these items
    uv run scripts/audit-audio.py --out audit.json         # also write the full report

What is checked:
  - write-from-dictation, repeat-sentence, answer-short-question: every word of the script
    must be heard (these are scored word by word, so one blurred word matters);
  - fib-listening: every gap word; highlight-incorrect-words: every word the speaker says
    in place of the wrong on-screen word.
A difference that is only a spelling variant (colour/color) or digits for a number is
reported as harmless. Anything else is flagged: re-generate the item, or switch its voice
in content/, then audit again. Exits 1 if any item is flagged.

The Whisper model (medium.en is about 1.5 GB) downloads once from Hugging Face.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
PUBLIC = ROOT / "public"
MANIFEST = PUBLIC / "audio" / "manifest.json"

WHOLE = ["write-from-dictation", "repeat-sentence", "answer-short-question"]
KEYWORDS = ["fib-listening", "highlight-incorrect-words"]
GAP = re.compile(r"\{\{([^{}|]+)(?:\|([^{}|]+))?\}\}")


def spoken_text(text: str) -> str:
    """The script with every gap filled by what the speaker says (as content/markup.ts)."""
    return GAP.sub(lambda m: m.group(1).strip(), text)


def key_words(text: str) -> list[str]:
    return [m.group(1).strip() for m in GAP.finditer(text)]


def words(text: str) -> list[str]:
    text = text.lower().replace("’", "'").replace("-", " ")
    return re.findall(r"[a-z0-9]+(?:'[a-z]+)?", text)


VARIANTS = [("our", "or"), ("ise", "ize"), ("isation", "ization"), ("yse", "yze"), ("re", "er"), ("ll", "l"), ("ogue", "og"), ("ence", "ense")]


def harmless(expected: str, heard: str) -> bool:
    """True for a spelling variant or digits standing for a number word."""
    if any(ch.isdigit() for ch in expected + heard):
        return True
    for uk, us in VARIANTS:
        for a, b in ((expected, heard), (heard, expected)):
            if a.endswith(uk) and a[: -len(uk)] + us == b:
                return True
            if uk in a and a.replace(uk, us, 1) == b:
                return True
    return False


def compare_whole(script: str, transcript: str) -> list[dict]:
    """Script words that were not heard, with what was heard in their place."""
    ref, hyp = words(script), words(transcript)
    problems = []
    for op, i1, i2, j1, j2 in SequenceMatcher(a=ref, b=hyp, autojunk=False).get_opcodes():
        if op in ("replace", "delete"):
            heard = " ".join(hyp[j1:j2])
            for word in ref[i1:i2]:
                problems.append({"expected": word, "heard": heard or None, "harmless": bool(heard) and harmless(word, heard.replace(" ", ""))})
    return problems


def compare_keywords(keys: list[str], transcript: str) -> list[dict]:
    heard = words(transcript)
    problems = []
    for key in keys:
        target = words(key)
        found = any(heard[i : i + len(target)] == target for i in range(len(heard)))
        if not found:
            close = [w for w in heard if target and SequenceMatcher(a=target[0], b=w).ratio() > 0.75]
            problems.append({"expected": key, "heard": close[0] if close else None, "harmless": bool(close) and harmless(target[0], close[0])})
    return problems


def load_items(types: list[str]) -> list[dict]:
    items = []
    for type_ in types:
        for path in sorted((CONTENT / type_).glob("*.json")):
            items.extend(json.loads(path.read_text()))
    return sorted(items, key=lambda item: item["id"])


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--types", default=",".join(WHOLE + KEYWORDS), help="comma-separated item types")
    parser.add_argument("--ids", default="", help="comma-separated item ids (default: every item of the types)")
    parser.add_argument("--model", default="medium.en", help="Whisper model: tiny.en, base.en, small.en, medium.en")
    parser.add_argument("--out", type=Path, help="write the full report as JSON here")
    args = parser.parse_args()

    types = [t for t in args.types.split(",") if t]
    unknown = [t for t in types if t not in WHOLE + KEYWORDS]
    if unknown:
        parser.error(f"cannot audit {', '.join(unknown)}; choose from {', '.join(WHOLE + KEYWORDS)}")
    ids = {i for i in args.ids.split(",") if i}
    manifest = json.loads(MANIFEST.read_text())["items"]
    items = [item for item in load_items(types) if not ids or item["id"] in ids]
    if not items:
        print("No items to audit.")
        return 0

    from faster_whisper import WhisperModel

    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    report, flagged = [], 0
    for n, item in enumerate(items, 1):
        entry = manifest.get(item["id"])
        if not entry:
            report.append({"id": item["id"], "status": "no-audio"})
            print(f"[{n}/{len(items)}] {item['id']}: no MP3 in the manifest (run generate-audio.py)")
            flagged += 1
            continue
        segments, _ = model.transcribe(str(PUBLIC / entry["file"]), language="en", beam_size=5, condition_on_previous_text=False)
        transcript = " ".join(segment.text.strip() for segment in segments)
        text = item["audio"]["text"]
        if item["type"] in WHOLE:
            problems = compare_whole(spoken_text(text), transcript)
        else:
            problems = compare_keywords(key_words(text), transcript)
        real = [p for p in problems if not p["harmless"]]
        status = "flagged" if real else "ok"
        flagged += bool(real)
        report.append({"id": item["id"], "type": item["type"], "voice": item["audio"].get("voice"), "status": status, "transcript": transcript, "problems": problems})
        detail = "; ".join(f"{p['expected']!r} heard as {p['heard']!r}" for p in real)
        print(f"[{n}/{len(items)}] {item['id']}: {status}{(' - ' + detail) if detail else ''}")

    if args.out:
        args.out.write_text(json.dumps(report, indent=2) + "\n")
    print(f"\n{len(items) - flagged} of {len(items)} clean, {flagged} flagged.")
    return 1 if flagged else 0


if __name__ == "__main__":
    sys.exit(main())
