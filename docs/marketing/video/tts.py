"""Generate one voice-over clip per scene and language with Piper (runs locally). Writes vo/<lang>/<id>.wav and vo/durations.json."""
import json, wave, os, sys, warnings
warnings.filterwarnings('ignore')
from piper import PiperVoice, SynthesisConfig
L = json.load(open('lines.json'))
VOICES = {'en': ('voices/en_US-lessac-high.onnx', 0.98), 'fr': ('voices/fr_FR-siwis-medium.onnx', 0.97)}
out = {}
for lang, (model, ls) in VOICES.items():
    v = PiperVoice.load(model); os.makedirs(f'vo/{lang}', exist_ok=True); out[lang] = {}
    cfg = SynthesisConfig(length_scale=ls, noise_scale=0.6, noise_w_scale=0.75)
    for s in L['scenes']:
        p = f"vo/{lang}/{s['id']}.wav"
        with wave.open(p, 'wb') as w: v.synthesize_wav(s[lang]['say'], w, syn_config=cfg)
        with wave.open(p) as w: d = w.getnframes() / w.getframerate()
        out[lang][s['id']] = round(d, 3); print(lang, s['id'], round(d, 2), 'slot', s['slot'])
json.dump(out, open('vo/durations.json', 'w'), indent=1)
