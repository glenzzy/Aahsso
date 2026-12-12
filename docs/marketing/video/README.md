# Aahsso ad videos

This folder renders the Aahsso ad from [../aahsso-ad-script.md](../aahsso-ad-script.md). Each run makes four MP4 files (1920×1080, 30 fps) in `out/`:

| File | Length | Language |
| --- | --- | --- |
| `aahsso-main-en.mp4` | about 72s | English |
| `aahsso-main-fr.mp4` | about 78s | French |
| `aahsso-short-en.mp4` | about 37s | English |
| `aahsso-short-fr.mp4` | about 42s | French |

Everything runs on this machine. The voice-over uses [Piper](https://github.com/OHF-Voice/piper1-gpl), an offline neural speech engine, so no script text is sent to an outside service.

## How it works

- `lines.json` holds the voice-over lines for each scene and the scenes in each cut. `say` is the text sent to the speech engine, spelled for pronunciation. For example, "Ahso" makes the engine say "Aahsso" the right way.
- `tts.py` makes one voice clip per scene in `vo/<lang>/`.
- `scenes.html` holds the animated scenes. It uses the real app screenshots from `server/public/` and the brand colours and fonts. Open it in a browser with `?lang=fr` for French.
- `render.js` sets each scene's length to fit its voice line, renders the page frame by frame in headless Chromium, and encodes the frames with ffmpeg.
- `music.py` synthesises a light music bed with soft swooshes between scenes.
- `mix.py` places the voice clips, ducks the music under the voice, sets the loudness to -14 LUFS and writes the final MP4.

## Rebuild

```bash
cd docs/marketing/video
python3 -m venv .venv && .venv/bin/pip install piper-tts && npm install
.venv/bin/python -m piper.download_voices --data-dir voices en_US-lessac-high fr_FR-siwis-medium
.venv/bin/python tts.py                    # after changing any line in lines.json
./build.sh main en                         # also: main fr, short en, short fr
node render.js en main preview pos:mid     # quick still of one scene, saved to out/preview/
```

`render.js` launches Chromium from `/snap/bin/chromium`. Change `executablePath` in `render.js` if Chromium is installed somewhere else.

## Changing things

- **Wording:** for the voice, edit `lines.json`, then rerun `tts.py` and `build.sh`. For on-screen text, edit the matching scene in `scenes.html`. Each string has an English and a French version: `L('English', 'Français')`.
- **A professional voice:** record each line as its own clip, save it as `vo/<lang>/<scene>.wav`, and rerun `build.sh`. Scene lengths adjust to the new clips.
- **WhatsApp:** the script says never to show or mention it. The Home screenshots show a WhatsApp-style icon, which is covered in the video. On the Reports screen, the area with the "Copy for WhatsApp" button is cropped out.
