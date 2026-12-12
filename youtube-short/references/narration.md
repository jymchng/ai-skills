# Narration, transcript and subtitles

Synthesise the narration locally, align it to the script, and produce cues that fit the audio.

## TTS chain

One consistent voice for the whole video. Try, in order: **Kokoro**, then **Piper**, then
**espeak-ng**. Install a missing local dependency rather than switching to a paid API — the
pipeline is meant to run offline.

Settings that matter:

- A sane speaking rate: fast enough for 140–180 words in 65–90 seconds, slow enough to follow.
- No clipping: normalise so the loudest sample does not touch full scale.
- No unintended silence at the head or tail; trim it, or the video starts after the picture.

Output `narration/narration.wav` (PCM, mono, 22.05 or 24 kHz is plenty).

## Alignment

Align the real audio to the script with faster-whisper or the available local aligner, then
write:

| Artifact | Contents |
| - | - |
| `narration/transcript.txt` | The words actually spoken, in order |
| `subtitles/subtitles.srt` | Cues with `HH:MM:SS,mmm --> HH:MM:SS,mmm` timing |
| `subtitles/subtitles.ass` | The same cues with styling for burn-in |

Rules:

- Cues never exceed the audio duration.
- Each cue is one to two lines; cover the speech, do not paraphrase it.
- Sentence-case, no trailing punctuation on every line, and no cue split mid-phrase.
- The transcript is the alignment's output, not a copy of the script: if the TTS said something
  different, the transcript records what it said.

## The gate

```bash
python3 <skill>/scripts/ys.py gate narration
```

It checks the WAV is longer than its header, lasts at least 60 s, the transcript is non-empty,
the SRT has cues, and the last cue does not end more than a second after the audio does.

## Failure modes

- Subtitle cues written from the *intended* timing rather than the rendered audio: they drift.
- A second voice appearing mid-video because the first engine failed silently.
- A WAV that is a header and no samples, which passes a size check and plays nothing.
- Burned-in subtitles that cover the diagram. Keep subtitles in the `subtitle` layer, inside the
  safe area, and check a frame.
