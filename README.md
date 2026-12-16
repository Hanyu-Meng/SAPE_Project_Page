# SAPE

Audio companion to **SAPE: Perceptual Equalization for Open-Ear Speech Rendering on Smart Glasses**.

Open `index.html` in a current browser with Web Audio enabled. Keep the folder structure intact. The demo runs offline and uses the same files on a static web server. For a local HTTP preview, run `python3 -m http.server 8080 --bind 127.0.0.1` in this directory and visit [the local page](http://127.0.0.1:8080/).

## Listening

Start at low volume with the clean target. Keep the volume fixed and switch tracks while playing. Listen for how easily the talker can be followed and how natural the voice sounds. The simulated room sound is shared by all mixtures within an example.

| Control | Action |
| --- | --- |
| Space | Play or pause |
| A / B | Last alternative / SAPE |
| 1–6 | Clean target, Unprocessed, Flat-W, ASII-WF, Masking, SAPE |
| 7, 8, 9, 0 | M1, M2, M3, M4b in the MP3 set |
| Left / right | Seek by one second |
| L | Toggle looping |

A focused selector or slider uses its usual keyboard controls. Playback switches at the current position, with a 4 ms fade out and fade in to limit clicks. The player applies no per-track loudness normalization. The waveform shows a compressed peak envelope. The spectrogram uses a 256-sample Hann window and a 64-sample hop at 16 kHz, with the same brightness scale for every track.

## Examples and results

- The WAV set contains 10 examples with six tracks each. Two cases per noise range were selected after evaluation to illustrate clear differences in ESTOI.
- The MP3 set contains 10 examples with ten tracks each, including four model variants. Cases 024 and 199 appear in both sets, giving 18 distinct Test250 cases. Use one encoding at a time for comparisons.
- The files in `audio/` are per-example JavaScript wrappers around the original Base64-encoded audio bytes. Only the selected example loads. This layout supports direct local opening without a build step or a server.
- `catalog.js` provides case labels, SNR, TER, ESTOI and GLD for the original evaluation outputs. The listening study uses 672 central judgments from 16 participants across 25 scenes. Its results summarize the study as a whole.
- For the audio tracks and the listening test, Flat-W uses the per-clip global level difference (GLD) of ASII-WF. For the separate objective comparison across 5,200 mixtures, Flat-S uses the per-clip GLD of SAPE. Matching GLD does not ensure equal perceived loudness.

## Hosting and reuse

A static host can serve this directory as its document root. For GitHub Pages, select the branch and root directory containing `index.html`. All paths are relative, including when hosting under a project subpath. No external libraries, analytics or remote fonts are required. The robots directive requests exclusion from search indexing and does not restrict access.

This package contains audio examples for listening. Check the applicable rights and permissions before redistributing the recordings or republishing the site.
