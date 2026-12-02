# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["piper-tts==1.8.0", "numpy>=1.26"]
# ///
"""
Turns every audio script in content/ into an MP3 with Piper, and writes the manifest the
app reads (public/audio/manifest.json). Items whose script and voice settings have not
changed since the last run are skipped, so it can be run in batches.

    uv run scripts/generate-audio.py                       # every item with audio
    uv run scripts/generate-audio.py --types repeat-sentence,write-from-dictation
    uv run scripts/generate-audio.py --calibrate           # speaking rate per voice

Needs ffmpeg with libmp3lame on PATH. Voice models (about 60-115 MB each) are downloaded
once from a pinned revision of huggingface.co/rhasspy/piper-voices into ~/.cache/pte-trainer-piper
and checked against their SHA-256. Output: 48 kbps mono MP3, 22.05 kHz.

Piper itself (github.com/OHF-Voice/piper1-gpl, GPL-3.0) is run as a separate tool, not
bundled; the voice licences are listed in VOICES and in public/audio/CREDITS.md.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

import numpy as np
from piper import PiperVoice, SynthesisConfig

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
OUT = ROOT / "public" / "audio"
MANIFEST = OUT / "manifest.json"
CACHE = Path.home() / ".cache" / "pte-trainer-piper"
REVISION = "670c4b326e8dfbdbbe6c14a9c5f56d4bb93dcd05"
RATE = 22050
BITRATE = "48k"
SENTENCE_GAP = 0.30  # seconds between sentences
TURN_GAP = 0.65  # seconds between speakers in a discussion

# Voice slot -> Piper voice. length_scale brings each voice to about 150 words per minute
# (the rate the content's duration limits assume); measured with --calibrate.
VOICES: dict[str, dict] = {
    "uk-female": {
        "model": "en/en_GB/cori/high/en_GB-cori-high",
        "sha256": "470b4dd634c98f8a4850d7626ffc3dfc90774628eeef6605a6dd8f88f30a5903",
        "speaker": None,
        "length_scale": 1.05,
        "accent": "British (southern English)",
        "licence": "Public domain (dataset: LibriVox recordings)",
    },
    "uk-male": {
        "model": "en/en_GB/vctk/medium/en_GB-vctk-medium",
        "sha256": "fc3d92d266b1a6c03af2a38215e0eee430ca7fb360f641d7c3dcb17c7670c0f3",
        "speaker": "p226",
        "length_scale": 1.06,
        "accent": "British (English, Surrey)",
        "licence": "CC BY 4.0 (dataset: CSTR VCTK Corpus, University of Edinburgh)",
    },
    "au-male": {
        "model": "en/en_GB/vctk/medium/en_GB-vctk-medium",
        "sha256": "fc3d92d266b1a6c03af2a38215e0eee430ca7fb360f641d7c3dcb17c7670c0f3",
        "speaker": "p326",
        "length_scale": 1.22,
        "accent": "Australian (Sydney)",
        "licence": "CC BY 4.0 (dataset: CSTR VCTK Corpus, University of Edinburgh)",
    },
    "us-female": {
        "model": "en/en_US/kristin/medium/en_US-kristin-medium",
        "sha256": "5849957f929cbf720c258f8458692d6103fff2f0e3d3b19c8259474bb06a18d4",
        "speaker": None,
        "length_scale": 0.98,
        "accent": "American",
        "licence": "Public domain (dataset: LibriVox recordings)",
    },
    "us-male": {
        "model": "en/en_US/joe/medium/en_US-joe-medium",
        "sha256": "abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2",
        "speaker": None,
        "length_scale": 1.06,
        "accent": "American",
        "licence": "CC0 (dataset: OHF-Voice/voice-datasets)",
    },
}

GAP = re.compile(r"\{\{([^{}|]+)(?:\|([^{}|]+))?\}\}")


def spoken_text(text: str) -> str:
    """Same as spokenText() in src/content/markup.ts: every gap filled by its answer."""
    return GAP.sub(lambda m: m.group(1).strip(), text)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def fetch(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(url) as response, tmp.open("wb") as f:
        while block := response.read(1 << 20):
            f.write(block)
    tmp.rename(dest)


_loaded: dict[str, PiperVoice] = {}


def load(slot: str) -> tuple[PiperVoice, SynthesisConfig]:
    spec = VOICES[slot]
    name = spec["model"].rsplit("/", 1)[1]
    onnx, config = CACHE / f"{name}.onnx", CACHE / f"{name}.onnx.json"
    base = f"https://huggingface.co/rhasspy/piper-voices/resolve/{REVISION}/{spec['model']}"
    for path, suffix in ((onnx, ".onnx"), (config, ".onnx.json")):
        if not path.exists():
            print(f"downloading {name}{suffix}", file=sys.stderr)
            fetch(base + suffix, path)
    if spec["sha256"] and sha256(onnx) != spec["sha256"]:
        sys.exit(f"{onnx} does not match its pinned SHA-256; delete it and run again.")
    voice = _loaded.get(name) or PiperVoice.load(str(onnx), config_path=str(config))
    _loaded[name] = voice
    speaker = voice.config.speaker_id_map[spec["speaker"]] if spec["speaker"] else None
    return voice, SynthesisConfig(speaker_id=speaker, length_scale=spec["length_scale"])


def synthesize(slot: str, text: str, speed: float) -> np.ndarray:
    """Float PCM at RATE: one sentence at a time, with a short pause between sentences."""
    voice, config = load(slot)
    config = SynthesisConfig(speaker_id=config.speaker_id, length_scale=config.length_scale / speed)
    pieces: list[np.ndarray] = []
    for chunk in voice.synthesize(text, syn_config=config):
        audio = chunk.audio_float_array.astype(np.float32)
        if chunk.sample_rate != RATE:
            positions = np.arange(0, len(audio), chunk.sample_rate / RATE)
            audio = np.interp(positions, np.arange(len(audio)), audio).astype(np.float32)
        if pieces:
            pieces.append(np.zeros(int(SENTENCE_GAP * RATE), np.float32))
        pieces.append(audio)
    return np.concatenate(pieces) if pieces else np.zeros(0, np.float32)


def item_turns(item: dict) -> list[tuple[str, str]] | None:
    audio = item.get("audio")
    if not audio:
        return None
    if "turns" in audio:
        return [(t["voice"], t["text"]) for t in audio["turns"]]
    return [(audio["voice"], spoken_text(audio["text"]))]


def item_key(item: dict) -> str:
    """Changes whenever anything that affects the sound changes."""
    turns = item_turns(item)
    voices = {slot: VOICES[slot] for slot, _ in turns}
    settings = [REVISION, RATE, BITRATE, SENTENCE_GAP, TURN_GAP, item["audio"]["speed"]]
    return hashlib.sha256(json.dumps([turns, voices, settings], sort_keys=True).encode()).hexdigest()[:16]


def encode(pcm: np.ndarray, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = (np.clip(pcm, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-",
         "-codec:a", "libmp3lame", "-b:a", BITRATE, "-ac", "1", "-map_metadata", "-1", str(dest)],
        input=data,
        check=True,
    )


def all_items() -> list[dict]:
    items = []
    for path in sorted(CONTENT.glob("*/*.json")):
        items.extend(json.loads(path.read_text()))
    return sorted((i for i in items if "audio" in i), key=lambda i: i["id"])


def calibrate() -> None:
    """Words per minute of each voice at length_scale 1, over a sample of real scripts."""
    sample = [i for i in all_items() if i["type"] in ("repeat-sentence", "retell-lecture")][::12]
    for slot, spec in VOICES.items():
        words = seconds = 0.0
        for item in sample:
            text = " ".join(t for _, t in item_turns(item))
            original = spec["length_scale"]
            spec["length_scale"] = 1.0
            pcm = synthesize(slot, text, 1.0)
            spec["length_scale"] = original
            words += len(text.split())
            seconds += len(pcm) / RATE
        wpm = words / seconds * 60
        print(f"{slot:10} {wpm:5.1f} wpm at length_scale 1 -> length_scale {wpm / 150:.3f} for 150 wpm")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--types", help="comma-separated item types (default: all with audio)")
    parser.add_argument("--calibrate", action="store_true")
    args = parser.parse_args()
    if args.calibrate:
        return calibrate()

    manifest = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {"items": {}}
    wanted = set(args.types.split(",")) if args.types else None
    made = skipped = 0
    for item in all_items():
        if wanted and item["type"] not in wanted:
            continue
        key = item_key(item)
        file = f"audio/{item['type']}/{item['id']}.mp3"
        entry = manifest["items"].get(item["id"])
        if entry and entry["key"] == key and (ROOT / "public" / file).exists():
            skipped += 1
            continue
        parts: list[np.ndarray] = []
        for slot, text in item_turns(item):
            if parts:
                parts.append(np.zeros(int(TURN_GAP * RATE), np.float32))
            parts.append(synthesize(slot, text, item["audio"]["speed"]))
        pcm = np.concatenate(parts)
        encode(pcm, ROOT / "public" / file)
        manifest["items"][item["id"]] = {"file": file, "seconds": round(len(pcm) / RATE, 2), "key": key}
        made += 1
        if made % 25 == 0:
            print(f"  {made} made", file=sys.stderr)

    known = {i["id"] for i in all_items()}
    manifest["items"] = {k: v for k, v in sorted(manifest["items"].items()) if k in known}
    manifest["voices"] = {slot: {k: v for k, v in spec.items() if k != "sha256"} | {"revision": REVISION} for slot, spec in VOICES.items()}
    manifest["format"] = {"codec": "mp3", "bitrate": BITRATE, "channels": 1, "sampleRate": RATE}
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps({"format": manifest["format"], "voices": manifest["voices"], "items": manifest["items"]}, indent=1) + "\n")
    print(f"{made} made, {skipped} unchanged, {len(manifest['items'])} in the manifest")


if __name__ == "__main__":
    main()
