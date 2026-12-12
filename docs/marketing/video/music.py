"""Synthesises a calm, modern music bed (pads, soft plucks, light beat) plus a soft swoosh at each scene change.
python3 music.py <timeline.json> <out.wav>"""
import sys, json, wave, numpy as np
tl = json.load(open(sys.argv[1])); T = tl['total'] + 1.0; SR = 44100; n = int(T * SR)
t = np.arange(n) / SR; L = np.zeros(n); R = np.zeros(n)
BPM = 100; beat = 60 / BPM; bar = beat * 4
def hz(m): return 440 * 2 ** ((m - 69) / 12)
prog = [[48, 55, 64, 67, 71, 74], [45, 52, 60, 64, 67, 71], [41, 48, 57, 60, 64, 69], [43, 50, 59, 62, 65, 69]]  # Cmaj9 Am9 Fmaj9 G13
rng = np.random.default_rng(7)
def env(seg, a, r):
    m = len(seg); e = np.ones(m); ai = min(m, int(a * SR)); ri = min(m, int(r * SR))
    if ai: e[:ai] = np.linspace(0, 1, ai)
    if ri: e[-ri:] *= np.linspace(1, 0, ri)
    return e
nb = int(np.ceil(T / bar))
for b in range(nb):
    ch = prog[b % 4]; s = int(b * bar * SR); e = min(n, int((b + 1) * bar * SR + .6 * SR)); tt = t[s:e] - t[s]
    if e <= s: break
    pad = np.zeros(e - s)
    for k, m in enumerate(ch):
        f = hz(m)
        for det in (-0.08, 0.08):
            pad += np.sin(2 * np.pi * f * (1 + det / 100) * tt + k) * (0.5 if k else 0.8)
    pad *= env(pad, .5, .7) * .018
    L[s:e] += pad; R[s:e] += pad
    # plucked arpeggio, eighth notes
    for i in range(8):
        m = ch[[2, 3, 4, 5, 4, 3, 2, 3][i]] + 12; st = s + int(i * beat / 2 * SR); ln = int(.6 * SR); en_ = min(n, st + ln)
        if st >= n: break
        u = np.arange(en_ - st) / SR; f = hz(m)
        tone = (np.sin(2 * np.pi * f * u) + .3 * np.sin(4 * np.pi * f * u)) * np.exp(-u * 7) * .022
        pan = .5 + .35 * np.sin(i)
        L[st:en_] += tone * (1 - pan) * 1.4; R[st:en_] += tone * pan * 1.4
    # bass
    st = s; ln = min(n, s + int(bar * SR)) - s; u = np.arange(ln) / SR
    bass = np.sin(2 * np.pi * hz(ch[0] - 12) * u) * env(u, .02, .3) * .05
    L[st:st + ln] += bass; R[st:st + ln] += bass
    # kick on 1 and 3, shaker on off-beats (start after the hook)
    if b >= 1:
        for q in (0, 2):
            st = s + int(q * beat * SR); ln = min(n, st + int(.35 * SR)) - st
            if ln <= 0: continue
            u = np.arange(ln) / SR; f = 50 + 90 * np.exp(-u * 30)
            k = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-u * 12) * .11
            L[st:st + ln] += k; R[st:st + ln] += k
        for q in range(8):
            st = s + int((q + .5) * beat / 2 * SR); ln = min(n, st + int(.06 * SR)) - st
            if ln <= 0: continue
            u = np.arange(ln) / SR; h = np.diff(rng.standard_normal(ln + 1)) * np.exp(-u * 70) * (.010 if q % 2 else .006)
            L[st:st + ln] += h; R[st:st + ln] += h
# swooshes at scene changes
for sc in tl['scenes'][1:]:
    c = int(sc['start'] * SR); a = int(.45 * SR); st = max(0, c - a); ln = min(n, c + int(.25 * SR)) - st
    u = np.arange(ln) / ln; noise = np.cumsum(rng.standard_normal(ln)); noise -= np.convolve(noise, np.ones(40) / 40, 'same')
    sw = noise * np.sin(np.pi * u) ** 2 * .006
    L[st:st + ln] += sw * (1 - u); R[st:st + ln] += sw * u
# fade in/out
fi = int(.8 * SR); L[:fi] *= np.linspace(0, 1, fi); R[:fi] *= np.linspace(0, 1, fi)
fo = int(2.5 * SR); L[-fo:] *= np.linspace(1, 0, fo); R[-fo:] *= np.linspace(1, 0, fo)
x = np.stack([L, R], 1); x /= max(1e-9, np.abs(x).max()) / .8
with wave.open(sys.argv[2], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype('<i2').tobytes())
print('music', sys.argv[2], round(T, 2))
