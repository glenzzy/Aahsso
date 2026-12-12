"""Builds the final video: places each voice clip at its scene time, ducks the music under the voice, normalises loudness.
python3 mix.py <cut> <lang>"""
import sys, json, subprocess
cut, lang = sys.argv[1], sys.argv[2]
tl = json.load(open(f'out/{cut}-{lang}-timeline.json'))
subprocess.run(['python3', 'music.py', f'out/{cut}-{lang}-timeline.json', f'out/{cut}-{lang}-music.wav'], check=True)
ins = ['-i', f'out/{cut}-{lang}-silent.mp4', '-i', f'out/{cut}-{lang}-music.wav']
fl = []
for i, s in enumerate(tl['scenes']):
    ins += ['-i', f"vo/{lang}/{s['id']}.wav"]; ms = int(s['voAt'] * 1000)
    fl.append(f"[{i + 2}:a]aresample=44100,aformat=channel_layouts=mono,adelay={ms}|{ms}[v{i}]")
k = len(tl['scenes'])
fl.append(''.join(f'[v{i}]' for i in range(k)) + f"amix=inputs={k}:normalize=0,highpass=f=90,equalizer=f=3500:t=q:w=1.2:g=3,acompressor=threshold=-20dB:ratio=3:attack=5:release=120,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,apad,atrim=0:{tl['total']:.3f},asplit[vo][sc]")
fl.append("[1:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=0.32[mu]")
fl.append("[mu][sc]sidechaincompress=threshold=0.03:ratio=6:attack=40:release=500[duck]")
fl.append(f"[vo][duck]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=9,aresample=48000[a]")
out = f'out/aahsso-{cut}-{lang}.mp4'
subprocess.run(['ffmpeg', '-v', 'error', '-y', *ins, '-filter_complex', ';'.join(fl), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], check=True)
print('wrote', out)
