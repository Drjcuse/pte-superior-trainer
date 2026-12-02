# Audio credits

The listening-item audio was generated offline with [Piper](https://github.com/OHF-Voice/piper1-gpl)
(GPL-3.0; run as a separate tool, not bundled with this app) using voice models from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) (MIT), revision
`670c4b326e8dfbdbbe6c14a9c5f56d4bb93dcd05`. The scripts are original content of this project.

| Slot | Piper voice | Accent | Training data and licence |
|---|---|---|---|
| uk-female | en_GB-cori-high | British | LibriVox recordings, public domain |
| uk-male | en_GB-vctk-medium, speaker p226 | British (Surrey) | CSTR VCTK Corpus, University of Edinburgh, CC BY 4.0 |
| au-male | en_GB-vctk-medium, speaker p326 | Australian (Sydney) | CSTR VCTK Corpus, University of Edinburgh, CC BY 4.0 |
| us-female | en_US-kristin-medium | American | LibriVox recordings, public domain |
| us-male | en_US-joe-medium | American | OHF-Voice/voice-datasets, CC0 |

**VCTK attribution (CC BY 4.0):** Yamagishi, J., Veaux, C. and MacDonald, K. (2019). *CSTR VCTK
Corpus: English Multi-speaker Corpus for CSTR Voice Cloning Toolkit (version 0.92)*. University of
Edinburgh, Centre for Speech Technology Research. https://doi.org/10.7488/ds/2645.
Licence: https://creativecommons.org/licenses/by/4.0/. The voices here are synthetic: a Piper model
trained on the corpus, not recordings of its speakers.

Regenerate with `uv run scripts/generate-audio.py` (needs ffmpeg).
