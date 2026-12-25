"""Build the English Studio Sounds library with stock Python and the macOS Swift tools."""
import array
import json
import random
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

# Folder, collection, search labels, source bank and variation.
banks = [
    ('Aperture', 'move', 'Airy Motion Whoosh', 0, 0),
    ('Alloy', 'foley', 'Metallic Foley Bright', 1, 0),
    ('Beacon', 'ui', 'Digital Alert Short', 2, 0),
    ('Crater', 'hit', 'Cinematic Impact Deep', 3, 0),
    ('Slipstream', 'move', 'Motion Sweep Wide', 0, 1),
    ('Foundry', 'foley', 'Metallic Foley Dry', 1, 1),
    ('Prism', 'ui', 'Digital Chime Soft', 2, 1),
    ('Fault Line', 'hit', 'Cinematic Impact Bass', 3, 1),
    ('Copper', 'loops', 'Percussion Metallic Loop', 1, 0),
    ('Night Shift', 'loops', 'Percussion Bass Loop', 3, 1),
    ('Echo Grid', 'pulse', 'Digital Pulse Loop', 2, 0),
    ('Tidal', 'pulse', 'Motion Pulse Loop', 0, 1),
]
names = [
    'Air Sweep|Silk Reverse|Capsule Flyby|Glass Transition|Wide Orbit|Vacuum Pull|Short Whip|Deep Rush',
    'Metal Latch|Iron Gate|Key Click|Steel Bell|Tin Drop|Bronze Gong|Coin Ring|Chain Hit',
    'Soft Confirm|Radar Ping|Neon Pop|Switch On|Pixel Bounce|Signal Lost|Crystal Select|Wake Tone',
    'Sub Impact|Kick Punch|Distant Boom|Dry Knock|Bass Drop|Low Rumble|Cinematic Hit|Dust Burst',
    'Cloud Pass|Drift Reverse|Halo Sweep|Cold Front|Wind Shear|Quick Cut|High Arc|Jet Trail',
    'Vault Lock|Folding Gate|Switch Snap|Bell Strike|Loose Bolt|Gong Tail|Spinning Coin|Chain Pull',
    'Glass Tap|Sonar Call|Light Bloom|Power Up|Round Trip|Signal Fade|Menu Select|Soft Wake',
    'Core Hit|Low Punch|Tectonic Boom|Wall Knock|Dark Drop|Earth Tremor|Heavy Slam|Gravel Burst',
]
sr = 44100

def loop(src, dst, bank, j, bpm):
    with wave.open(str(src), 'rb') as sound:
        samples = array.array('h', sound.readframes(sound.getnframes()))
    rng = random.Random(bank * 200 + j)
    frames = round(sr * 480 / bpm)
    mix = [0] * (2 * frames)
    for step in range(32):
        if step % 8 and rng.random() < 0.65:
            continue
        start = round(step * frames / 32)
        level = 1 if step % 8 == 0 else rng.uniform(.18, .68)
        speed = rng.choice([1, 1, 2, 3])
        for i in range(0, len(samples), 2 * speed):
            k = 2 * ((start + i // (2 * speed)) % frames)
            mix[k] += int(level * samples[i])
            mix[k+1] += int(level * samples[i+1])
    peak = max(map(abs, mix))
    pcm = array.array('h', (round(v * 23200 / peak) for v in mix))
    with wave.open(str(dst), 'wb') as sound:
        sound.setparams((2, 2, sr, frames, 'NONE', ''))
        sound.writeframes(pcm.tobytes())

def generate(root, tmp):
    script = Path(__file__).resolve()
    subprocess.run([sys.executable, script.with_name('studio-samples.py'), tmp], check=True)
    manifest = []
    folders = sorted(tmp.iterdir())
    for n, (pack, group, tags, bank, alt) in enumerate(banks):
        folder = root / pack / ('Loops' if n >= 8 else 'One Shots')
        folder.mkdir(parents=True, exist_ok=True)
        for j, original in enumerate(names[bank].split('|')):
            src = folders[bank] / ('Variations' if alt else 'Designed') / f'{original}  0{alt+1}.wav'
            if n < 8:
                path = folder / (names[n].split('|')[j] + '.wav')
                path.write_bytes(src.read_bytes())
            else:
                bpm = [90, 96, 100, 108, 112, 120, 128, 140][j]
                path = folder / f'{pack} Loop {j+1:02d} {bpm}bpm.wav'
                loop(src, path, n, j, bpm)
            manifest.append(dict(path=path.relative_to(root).as_posix(), collection='demo-'+group, tags=tags.split()))
    (root / 'library.json').write_text(json.dumps(manifest, indent=2) + '\n')
    subprocess.run(['swift', script.with_name('studio-covers.swift'), root, *[b[0] for b in banks]], check=True)

if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        generate(Path(sys.argv[1]), Path(tmp))
