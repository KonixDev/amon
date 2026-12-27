"""Voces de los guardias: Piper con dos voces de dominio publico, pasadas por pasamontanas o por radio.

Argumentos: carpeta con los modelos y archivo .wav de salida. Cada toma va en su casillero de `SLOT` segundos, primero
todas las de una voz y despues las de la otra, en el orden de `LINES`: es el que cuenta `VOICE_LINES` en
`blood/client/game/sounds.blood`."""
import os
import sys
import wave

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig

SOURCE, OUT = sys.argv[1:3]
SLOT, LEAD, LONGEST = 2.2, 0.1, 1.8
# Archivo, tono de fabrica y cuanto se acelera.
VOICES = [("es_ES-davefx-medium", 0.95, 1.02), ("es_ES-carlfm-medium", 1.04, 1.05)]
RADIO, MOUTH = True, False
# En el orden de `GuardCall`: que dice, cuanto se apura, cuanto sube el tono y si va por radio.
LINES = [
    (("¡Contacto!", "¡Ahí está!", "¡Lo tengo a la vista!"), 0.86, 1.10, RADIO),
    (("¿Escuchaste eso?", "¿Quién anda ahí?"), 0.98, 1.00, MOUTH),
    (("Lo perdí.", "No lo veo más."), 0.92, 1.02, RADIO),
    (("¡Recargo!", "¡Cubrime, estoy recargando!"), 0.86, 1.08, RADIO),
    (("¡A cubierto!", "¡Tirador!"), 0.84, 1.10, RADIO),
    (("Voy por el costado.", "Lo rodeo por atrás."), 0.90, 1.02, RADIO),
    (("¡Me dieron!", "¡Estoy herido!"), 0.88, 1.13, MOUTH),
    (("¡Hombre caído!", "¡Nos bajaron uno!"), 0.86, 1.09, RADIO),
    (("No era nada.", "Despejado."), 0.98, 0.98, RADIO),
    (("Qué frío que hace.", "Ni un alma por acá.", "Falta un rato para el relevo.", "¿Tenés fuego?"), 0.94, 0.98, MOUTH),
    (("¡Me retiro!", "¡Atrás, atrás!"), 0.85, 1.10, RADIO),
]
rng = np.random.default_rng(1251)


def say(voice, text, hurry):
    phonemes = [p for sentence in voice.phonemize(text) for p in sentence]
    # Rioplatense: la ye y la elle suenan «sh», y la ce es una ese.
    phonemes = ["ʃ" if p in ("ʝ", "ʎ", "ɟ") else "s" if p == "θ" else p for p in phonemes]
    audio = voice.phoneme_ids_to_audio(voice.phonemes_to_ids(phonemes), SynthesisConfig(length_scale=hurry, noise_scale=0.4, noise_w_scale=0.25))
    audio = np.asarray(audio[0] if isinstance(audio, tuple) else audio, np.float64).ravel()
    loud = np.flatnonzero(np.abs(audio) > 0.02 * np.abs(audio).max())
    return audio[loud[0]:loud[-1] + 1]


def resample(audio, rate):
    return np.interp(np.arange(0, len(audio) - 1, rate), np.arange(len(audio)), audio)


def band(audio, low, high, sr, slope=6):
    """Pasa banda suave, sin fase."""
    f = np.fft.rfftfreq(len(audio) + sr // 4, 1 / sr)
    shape = 1 / (1 + (low / np.maximum(f, 1)) ** slope) / (1 + (f / high) ** slope)
    return np.fft.irfft(np.fft.rfft(audio, len(audio) + sr // 4) * shape)[:len(audio)]


def level(audio, sr):
    """Empareja el volumen a lo largo de la frase, como el compresor de una radio."""
    width = int(sr * 0.03)
    power = np.sqrt(np.convolve(audio ** 2, np.ones(width) / width, "same"))
    return audio / (power + 0.18 * power.max())


def click(sr, seconds, tone):
    t = np.arange(int(sr * seconds)) / sr
    return band(rng.normal(0, 1, len(t)), 700, 3000, sr) * np.exp(-t / (seconds * 0.4)) + 0.4 * np.sin(2 * np.pi * tone * t) * np.exp(-t / 0.004)


def dress(audio, sr, radio):
    if not radio:
        # La tela en la boca se come los agudos y deja un poco de pecho.
        muffled = band(audio, 130, 3800, sr, 4)
        muffled += 0.5 * band(audio, 700, 1500, sr, 4)
        return np.tanh(1.6 * muffled / np.abs(muffled).max())
    voice = level(band(audio, 330, 3400, sr), sr)
    voice = band(np.tanh(1.7 * voice / np.abs(voice).max()), 300, 3600, sr)
    voice = np.concatenate([np.zeros(int(sr * 0.045)), voice, np.zeros(int(sr * 0.03))])
    voice += 0.016 * band(rng.normal(0, 1, len(voice)), 500, 3000, sr)
    on, off = click(sr, 0.03, 1700), click(sr, 0.075, 1100)
    voice[:len(on)] += 0.30 * on
    return np.concatenate([voice, 0.34 * off])


def fit(audio, sr):
    """Todas suenan igual de fuerte y ninguna pasa del largo."""
    audio = audio[:int(sr * LONGEST)]
    edge = int(sr * 0.006)
    audio[:edge] *= np.linspace(0, 1, edge)
    audio[-edge:] *= np.linspace(1, 0, edge)
    audio = audio * 0.20 / np.sqrt(np.mean(audio ** 2))
    return np.tanh(audio / 0.9) * 0.9


takes = []
for name, pitch, hurry in VOICES:
    voice = PiperVoice.load(os.path.join(SOURCE, f"{name}.onnx"))
    sr = voice.config.sample_rate
    for texts, rush, lift, radio in LINES:
        for text in texts:
            rate = pitch * lift
            audio = resample(say(voice, text, hurry * rush * rate), rate)
            take = fit(dress(audio, sr, radio), sr)
            print(f"{len(takes):2} {name[3:-7]} {len(take) / sr:.2f} s {text}")
            takes.append(take)
sheet = np.zeros(int(len(takes) * SLOT * sr))
for i, take in enumerate(takes):
    at = int((i * SLOT + LEAD) * sr)
    sheet[at:at + len(take)] = take
with wave.open(OUT, "wb") as out:
    out.setnchannels(1)
    out.setsampwidth(2)
    out.setframerate(sr)
    out.writeframes((np.clip(sheet, -1, 1) * 32767).astype("<i2").tobytes())
