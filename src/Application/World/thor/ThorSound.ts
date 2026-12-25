import UIEventBus from '../../UI/EventBus';
import type { Sound } from './ThorOs';
import type { Tone } from './WasmGame';

// the thor's speaker: the shell's short sounds and the games' four channels,
// all made here, no files. the context is made on the first press, browsers
// keep one made earlier silent. the site's mute button counts here too

type Note = {
    from: number;
    to?: number;
    // seconds
    at?: number;
    length: number;
    gain: number;
    shape?: OscillatorType;
};

const SOUNDS: Record<Sound, Note[]> = {
    tick: [{ from: 1500, to: 1150, length: 0.03, gain: 0.05 }],
    toggle: [
        { from: 780, length: 0.05, gain: 0.07 },
        { from: 1170, at: 0.045, length: 0.07, gain: 0.07 },
    ],
    back: [{ from: 660, to: 390, length: 0.1, gain: 0.08 }],
    denied: [
        { from: 220, length: 0.07, gain: 0.08, shape: 'triangle' },
        { from: 185, at: 0.08, length: 0.1, gain: 0.08, shape: 'triangle' },
    ],
    launch: [
        { from: 523, length: 0.16, gain: 0.07 },
        { from: 784, at: 0.06, length: 0.18, gain: 0.07 },
        { from: 1046, at: 0.12, length: 0.32, gain: 0.08 },
    ],
    // the noise does most of it, see play()
    swoosh: [{ from: 340, to: 620, length: 0.16, gain: 0.03 }],
};
const SITE_MUTE_KEY = 'yassinverse:muted';
const NOISE_SECONDS = 1;
const GAME_GAIN = 0.14;
const NOISE_CHANNEL = 3;
const SHAPES: OscillatorType[] = ['square', 'square', 'triangle'];

const siteMuted = () => {
    try {
        return window.localStorage.getItem(SITE_MUTE_KEY) === '1';
    } catch {
        return false;
    }
};

export default class ThorSound {
    private context: AudioContext | null = null;
    private out: GainNode | null = null;
    private noise: AudioBuffer | null = null;
    private muted = siteMuted();
    private level = 0.7;

    constructor() {
        UIEventBus.on('muteToggle', (muted: boolean) => {
            this.muted = Boolean(muted);
            this.applyLevel();
        });
    }

    // call it from a press: that is what lets the browser play anything
    unlock() {
        if (!this.context) {
            const Context =
                window.AudioContext ||
                (
                    window as unknown as {
                        webkitAudioContext?: typeof AudioContext;
                    }
                ).webkitAudioContext;
            if (!Context) return;
            this.context = new Context();
            this.out = this.context.createGain();
            this.out.connect(this.context.destination);
            this.applyLevel();
        }
        if (this.context.state !== 'running')
            void this.context.resume().catch(() => undefined);
    }

    // nobody is using it: the context stops taking cpu time
    sleep() {
        if (this.context?.state === 'running')
            void this.context.suspend().catch(() => undefined);
    }

    setLevel(level: number) {
        if (level === this.level) return;
        this.level = level;
        this.applyLevel();
    }

    play(name: Sound) {
        if (!this.ready()) return;
        for (const note of SOUNDS[name]) this.note(note);
        if (name === 'swoosh') this.hiss(0.16, 0.06, 900, 2600);
    }

    // one of the games' sounds, in the four WASM-4 channels
    tone({ from, to, sustain, release, volume, channel }: Tone) {
        if (!this.ready()) return;
        const length = Math.max(0.02, sustain + release);
        const gain = volume * GAME_GAIN;
        if (channel === NOISE_CHANNEL) this.hiss(length, gain, from, to);
        else
            this.note({
                from,
                to,
                length,
                gain: channel === 2 ? gain * 1.6 : gain,
                shape: SHAPES[channel],
            });
    }

    private ready() {
        return (
            this.context?.state === 'running' && !this.muted && this.level > 0
        );
    }

    private applyLevel() {
        if (this.context && this.out)
            this.out.gain.setTargetAtTime(
                this.muted ? 0 : this.level,
                this.context.currentTime,
                0.01,
            );
    }

    // a level that starts and ends at nothing, so it doesn't click
    private envelope(at: number, length: number, gain: number) {
        const level = (this.context as AudioContext).createGain();
        level.gain.setValueAtTime(0, at);
        level.gain.linearRampToValueAtTime(gain, at + 0.004);
        level.gain.setValueAtTime(gain, at + length * 0.4);
        level.gain.linearRampToValueAtTime(0, at + length);
        level.connect(this.out as GainNode);
        return level;
    }

    private note({ from, to = from, at = 0, length, gain, shape }: Note) {
        const context = this.context as AudioContext;
        const start = context.currentTime + at;
        const oscillator = context.createOscillator();
        oscillator.type = shape || 'sine';
        oscillator.frequency.setValueAtTime(Math.max(20, from), start);
        oscillator.frequency.linearRampToValueAtTime(
            Math.max(20, to),
            start + length,
        );
        oscillator.connect(this.envelope(start, length, gain));
        oscillator.start(start);
        oscillator.stop(start + length + 0.02);
    }

    private hiss(length: number, gain: number, from: number, to: number) {
        const context = this.context as AudioContext;
        const start = context.currentTime;
        const source = context.createBufferSource();
        source.buffer = this.noise ||= this.makeNoise(context);
        source.loop = true;
        const filter = context.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 0.8;
        filter.frequency.setValueAtTime(Math.max(60, from), start);
        filter.frequency.linearRampToValueAtTime(
            Math.max(60, to),
            start + length,
        );
        source.connect(filter);
        filter.connect(this.envelope(start, length, gain));
        source.start(start, Math.random() * 0.5);
        source.stop(start + length + 0.02);
    }

    private makeNoise(context: AudioContext) {
        const buffer = context.createBuffer(
            1,
            context.sampleRate * NOISE_SECONDS,
            context.sampleRate,
        );
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++)
            samples[i] = Math.random() * 2 - 1;
        return buffer;
    }
}
