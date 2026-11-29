const PENTATONIC_RATIOS = [1, 1.2, 1.3333, 1.5, 1.8, 2.0, 2.4];

class AudioService {
    constructor() {
        this.ctx = null;
        // Modes: 'silent', 'ui', 'immersive'
        try {
            this.mode = localStorage.getItem('audioMode') || 'silent';
        } catch {
            this.mode = 'silent';
        }
        this.theme = 'cyber';

        // Web Audio nodes
        this.ambientDrone = null;
        this.masterGain = null;
        this.masterCompressor = null;
        this.delayInput = null;
        this.delayNode = null;
        this.delayFeedback = null;
        this.reverbSend = null;
        this.initialized = false;

        // Debounce timestamps for hover/graph sounds
        this.lastTickTime = 0;
        this.lastSpatialTime = 0;
        this.isMobileDevice = false;

        // Generative ambient timers & progression state
        this.chordTimer = null;
        this.shimmerTimer = null;
        this.chordStep = 0;
        this.lastShimmerIndex = -1;

        // Synth parameters (default values, modifiable via Eurorack panel)
        this.synthParams = {
            vcoTune: 55.0,        // 50Hz to 150Hz
            vcoInterval: 1.5,     // 1.0 to 2.0 (1.5 = perfect fifth)
            vcfCutoff: 240.0,     // 80Hz to 600Hz
            vcfReso: 1.4,         // 0.5 to 7.0 (Q-factor)
            lfoRate: 0.06,        // 0.01Hz to 1.5Hz
            lfoDepth: 85.0,       // 10Hz to 300Hz
            delayTime: 0.34,      // 0.0s to 1.0s
            delayFeedback: 0.42   // 0.0 to 0.85
        };

        this.isSynthTweaked = false;

        // Listeners
        this.resumeListener = this.resumeContext.bind(this);
        this.visibilityListener = this.handleVisibilityChange.bind(this);
    }

    // Generate a warm, dark procedural stereo impulse response (0 KB external assets)
    createReverbImpulse(duration = 2.4, decay = 2.8) {
        const sampleRate = this.ctx.sampleRate;
        const length = Math.floor(sampleRate * duration);
        const impulse = this.ctx.createBuffer(2, length, sampleRate);

        for (let channel = 0; channel < 2; channel++) {
            const data = impulse.getChannelData(channel);
            let lastOut = 0;
            for (let i = 0; i < length; i++) {
                const progress = i / length;
                // Gentle fade-in over first 15ms to avoid pre-ringing click, exponential tail
                const attack = Math.min(1, i / (sampleRate * 0.015));
                const env = attack * Math.pow(1 - progress, decay);
                const white = Math.random() * 2 - 1;
                // Simple 1-pole lowpass damping for warm plate/hall tail
                lastOut = lastOut * 0.65 + white * 0.35;
                data[i] = lastOut * env * 0.55;
            }
        }
        return impulse;
    }

    // Initialize context on first user interaction
    init() {
        if (this.initialized) return;

        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) {
            return;
        }

        try {
            this.isMobileDevice =
                /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ||
                Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

            // Use 'playback' latencyHint for a larger audio buffer that prevents crackles on Android/mobile
            try {
                this.ctx = new AudioContextClass({ latencyHint: 'playback' });
            } catch {
                this.ctx = new AudioContextClass();
            }
            const now = this.ctx.currentTime;

            // Master bus: masterGain -> subsonic HPF (45Hz) -> soft studio limiter -> destination
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.setValueAtTime(
                this.mode === 'silent' || document.hidden ? 0.0001 : 1.0,
                now
            );

            const masterHighpass = this.ctx.createBiquadFilter();
            masterHighpass.type = 'highpass';
            masterHighpass.frequency.setValueAtTime(this.isMobileDevice ? 55 : 40, now);

            this.masterCompressor = this.ctx.createDynamicsCompressor();
            this.masterCompressor.threshold.setValueAtTime(-12, now);
            this.masterCompressor.knee.setValueAtTime(14, now);
            this.masterCompressor.ratio.setValueAtTime(6, now);
            this.masterCompressor.attack.setValueAtTime(0.005, now);
            this.masterCompressor.release.setValueAtTime(0.16, now);

            this.masterGain.connect(masterHighpass);
            masterHighpass.connect(this.masterCompressor);
            this.masterCompressor.connect(this.ctx.destination);

            // Spatial Reverb bus:
            // - Mobile: ultra-lightweight dual-tap stereo diffusion network (zero FFT overhead, no underruns)
            // - Desktop: procedural stereo ConvolverNode (1.7s lush plate/hall)
            this.reverbSend = this.ctx.createGain();
            this.reverbSend.gain.setValueAtTime(1.0, now);

            if (this.isMobileDevice) {
                const diffDelayL = this.ctx.createDelay(0.2);
                const diffDelayR = this.ctx.createDelay(0.2);
                diffDelayL.delayTime.setValueAtTime(0.037, now);
                diffDelayR.delayTime.setValueAtTime(0.061, now);

                const diffFbL = this.ctx.createGain();
                const diffFbR = this.ctx.createGain();
                diffFbL.gain.setValueAtTime(0.38, now);
                diffFbR.gain.setValueAtTime(0.38, now);

                const diffFilter = this.ctx.createBiquadFilter();
                diffFilter.type = 'lowpass';
                diffFilter.frequency.setValueAtTime(1800, now);

                const diffWet = this.ctx.createGain();
                diffWet.gain.setValueAtTime(0.24, now);

                this.reverbSend.connect(diffFilter);
                diffFilter.connect(diffDelayL);
                diffFilter.connect(diffDelayR);

                // Cross-coupled feedback for smooth stereo bloom
                diffDelayL.connect(diffFbL);
                diffFbL.connect(diffDelayR);
                diffDelayR.connect(diffFbR);
                diffFbR.connect(diffDelayL);

                diffDelayL.connect(diffWet);
                diffDelayR.connect(diffWet);
                diffWet.connect(this.masterGain);
            } else {
                const convolver = this.ctx.createConvolver();
                convolver.buffer = this.createReverbImpulse(1.7, 2.8);

                const reverbTone = this.ctx.createBiquadFilter();
                reverbTone.type = 'lowpass';
                reverbTone.frequency.setValueAtTime(2400, now);

                const reverbWet = this.ctx.createGain();
                reverbWet.gain.setValueAtTime(0.26, now);

                this.reverbSend.connect(convolver);
                convolver.connect(reverbTone);
                reverbTone.connect(reverbWet);
                reverbWet.connect(this.masterGain);
            }

            // Analog Tape-style Delay loop (filtered feedback so repeats darken naturally)
            this.delayInput = this.ctx.createGain();
            this.delayInput.gain.setValueAtTime(0.45, now);

            this.delayNode = this.ctx.createDelay(1.0);
            this.delayFeedback = this.ctx.createGain();

            const delayLowpass = this.ctx.createBiquadFilter();
            delayLowpass.type = 'lowpass';
            delayLowpass.frequency.setValueAtTime(1850, now);

            const delayHighpass = this.ctx.createBiquadFilter();
            delayHighpass.type = 'highpass';
            delayHighpass.frequency.setValueAtTime(120, now);

            const delayWet = this.ctx.createGain();
            delayWet.gain.setValueAtTime(0.4, now);

            this.delayInput.connect(this.delayNode);
            this.delayNode.connect(delayLowpass);
            delayLowpass.connect(delayHighpass);
            delayHighpass.connect(this.delayFeedback);
            this.delayFeedback.connect(this.delayNode);

            delayHighpass.connect(delayWet);
            delayWet.connect(this.masterGain);
            delayWet.connect(this.reverbSend);

            this.initialized = true;

            if (!this.isSynthTweaked) {
                this.loadThemeDefaults();
            } else {
                this.updateSynthAudio();
            }

            if (this.mode === 'immersive') {
                this.startAmbientDrone();
            }
        } catch (e) {
            console.error('AudioService: Failed to initialize audio context', e);
        }
    }

    handleVisibilityChange() {
        if (!this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);

        if (document.hidden) {
            this.masterGain.gain.setTargetAtTime(0.0001, now, 0.12);
        } else if (this.mode !== 'silent') {
            if (this.ctx.state === 'suspended') {
                this.ctx.resume().catch(() => {});
            }
            this.masterGain.gain.setTargetAtTime(1.0, now, 0.2);
        }
    }

    // Called on body clicks/touches/keypresses to resume context if suspended
    resumeContext() {
        if (!this.initialized) {
            this.init();
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume().then(() => {
                this.removeUnlockListeners();
            }).catch(() => {});
        } else if (this.ctx && this.ctx.state === 'running') {
            this.removeUnlockListeners();
        }
    }

    removeUnlockListeners() {
        window.removeEventListener('click', this.resumeListener);
        window.removeEventListener('touchstart', this.resumeListener);
        window.removeEventListener('keydown', this.resumeListener);
    }

    setupInteractionListeners() {
        window.addEventListener('click', this.resumeListener, { passive: true });
        window.addEventListener('touchstart', this.resumeListener, { passive: true });
        window.addEventListener('keydown', this.resumeListener, { passive: true });
        document.addEventListener('visibilitychange', this.visibilityListener);
    }

    cleanupInteractionListeners() {
        this.removeUnlockListeners();
        document.removeEventListener('visibilitychange', this.visibilityListener);
    }

    setMode(newMode) {
        if (this.mode === newMode) return;

        this.mode = newMode;
        try {
            localStorage.setItem('audioMode', newMode);
        } catch {
            /* ignore */
        }

        window.dispatchEvent(new CustomEvent('audioModeChanged', { detail: newMode }));

        if (newMode === 'silent') {
            if (this.masterGain && this.ctx) {
                this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
                this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.1);
            }
            setTimeout(() => {
                if (this.mode === 'silent') {
                    this.stopAmbientDrone();
                }
            }, 300);
        } else {
            if (!this.initialized) {
                this.init();
            }

            if (this.ctx) {
                if (this.ctx.state === 'suspended') {
                    this.ctx.resume().catch(() => {});
                }

                if (this.masterGain && !document.hidden) {
                    this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
                    this.masterGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.12);
                }
            }

            if (newMode === 'immersive') {
                this.startAmbientDrone();
            } else {
                this.stopAmbientDrone();
            }
        }
    }

    setTheme(newTheme) {
        if (this.theme === newTheme) return;
        this.theme = newTheme;

        if (!this.isSynthTweaked) {
            this.loadThemeDefaults();
        }
    }

    loadThemeDefaults() {
        const params = this.getThemeParams();
        this.synthParams.vcoTune = params.freq1;
        this.synthParams.vcoInterval = params.freq2 / params.freq1;
        this.synthParams.vcfCutoff = params.filterBase;
        this.synthParams.vcfReso = params.filterQ;
        this.synthParams.lfoRate = params.lfoRate;
        this.synthParams.lfoDepth = params.filterDepth;
        this.synthParams.delayTime = 0.34;
        this.synthParams.delayFeedback = 0.42;

        this.updateSynthAudio();
        window.dispatchEvent(new CustomEvent('synthParamsUpdated'));
    }

    // Dynamic setters for the modular rack knobs
    setVcoTune(val) {
        this.synthParams.vcoTune = parseFloat(val);
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }
    setVcoInterval(val) {
        this.synthParams.vcoInterval = parseFloat(val);
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }
    setVcfCutoff(val) {
        this.synthParams.vcfCutoff = parseFloat(val);
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }
    setVcfReso(val) {
        this.synthParams.vcfReso = parseFloat(val);
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }
    setLfoRate(val) {
        this.synthParams.lfoRate = parseFloat(val);
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }
    setLfoDepth(val) {
        this.synthParams.lfoDepth = parseFloat(val);
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }
    setDelayTime(val) {
        this.synthParams.delayTime = Math.min(1.0, Math.max(0.01, parseFloat(val)));
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }
    setDelayFeedback(val) {
        this.synthParams.delayFeedback = Math.min(0.85, Math.max(0, parseFloat(val)));
        this.isSynthTweaked = true;
        this.updateSynthAudio();
    }

    resetSynth() {
        this.isSynthTweaked = false;
        this.loadThemeDefaults();
    }

    // Update live Web Audio nodes with the modified synth parameters
    updateSynthAudio() {
        if (!this.ctx) return;

        const now = this.ctx.currentTime;

        if (this.delayNode) {
            const safeTime = Math.min(1.0, Math.max(0.01, this.synthParams.delayTime));
            this.delayNode.delayTime.setTargetAtTime(safeTime, now, 0.12);
        }
        if (this.delayFeedback) {
            const safeFb = Math.min(0.85, Math.max(0, this.synthParams.delayFeedback));
            this.delayFeedback.gain.setTargetAtTime(safeFb, now, 0.1);
        }

        if (this.ambientDrone) {
            const drone = this.ambientDrone;
            const root = this.synthParams.vcoTune;
            const interval = this.synthParams.vcoInterval;

            drone.oscSub.frequency.setTargetAtTime(root, now, 0.15);
            drone.osc1.frequency.setTargetAtTime(root * 2, now, 0.15);
            drone.osc2.frequency.setTargetAtTime(root * interval * 2, now, 0.15);

            drone.lfo.frequency.setTargetAtTime(this.synthParams.lfoRate, now, 0.1);

            const cutoff = Math.max(60, this.synthParams.vcfCutoff);
            const safeDepth = Math.min(this.synthParams.lfoDepth, cutoff * 0.75);
            drone.filter.Q.setTargetAtTime(this.synthParams.vcfReso, now, 0.1);
            drone.filter.frequency.setTargetAtTime(cutoff, now, 0.1);
            drone.lfoGain.gain.setTargetAtTime(safeDepth, now, 0.1);
        }
    }

    // Rich Stereo Analog Pad Drone synthesis
    startAmbientDrone() {
        if (!this.ctx || this.ambientDrone) return;

        const now = this.ctx.currentTime;

        // 3 oscillators: warm sine sub + stereo detuned triangle & soft sawtooth for rich filter sweeps
        const oscSub = this.ctx.createOscillator();
        oscSub.type = 'sine';

        const osc1 = this.ctx.createOscillator();
        osc1.type = 'triangle';
        osc1.detune.setValueAtTime(-6, now);

        const osc2 = this.ctx.createOscillator();
        osc2.type = 'sawtooth';
        osc2.detune.setValueAtTime(6, now);

        const subGain = this.ctx.createGain();
        subGain.gain.setValueAtTime(0.55, now);

        const osc1Gain = this.ctx.createGain();
        osc1Gain.gain.setValueAtTime(0.32, now);

        const osc2Gain = this.ctx.createGain();
        osc2Gain.gain.setValueAtTime(0.16, now);

        const pan1 = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
        const pan2 = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
        if (pan1) pan1.pan.setValueAtTime(-0.38, now);
        if (pan2) pan2.pan.setValueAtTime(0.38, now);

        // LFO for organic filter breathing
        const lfo = this.ctx.createOscillator();
        lfo.type = 'sine';
        const lfoGain = this.ctx.createGain();

        // Warm resonant lowpass filter
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';

        const droneGain = this.ctx.createGain();
        droneGain.gain.setValueAtTime(0.0001, now);

        oscSub.connect(subGain);
        subGain.connect(filter);

        osc1.connect(osc1Gain);
        if (pan1) {
            osc1Gain.connect(pan1);
            pan1.connect(filter);
        } else {
            osc1Gain.connect(filter);
        }

        osc2.connect(osc2Gain);
        if (pan2) {
            osc2Gain.connect(pan2);
            pan2.connect(filter);
        } else {
            osc2Gain.connect(filter);
        }

        filter.connect(droneGain);
        droneGain.connect(this.masterGain);
        if (this.delayInput) {
            droneGain.connect(this.delayInput);
        }
        if (this.reverbSend) {
            droneGain.connect(this.reverbSend);
        }

        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);

        this.ambientDrone = {
            oscSub,
            osc1,
            osc2,
            subGain,
            osc1Gain,
            osc2Gain,
            pan1,
            pan2,
            lfo,
            lfoGain,
            filter,
            droneGain
        };

        this.updateSynthAudio();

        oscSub.start(now);
        osc1.start(now);
        osc2.start(now);
        lfo.start(now);

        // Smooth fade-in to subtle ambient level (slightly gentler on mobile speakers)
        droneGain.gain.cancelScheduledValues(now);
        droneGain.gain.setTargetAtTime(this.isMobileDevice ? 0.075 : 0.095, now, 1.8);

        // Start generative chord drift + sparse ambient shimmer notes
        this.startGenerativeAmbient();
    }

    startGenerativeAmbient() {
        this.stopGenerativeAmbient();
        this.chordStep = 0;

        const scheduleNextChord = () => {
            const delayMs = 11000 + Math.random() * 6000; // 11–17s organic drift
            this.chordTimer = setTimeout(() => {
                if (!this.ambientDrone || !this.ctx || this.mode !== 'immersive') return;
                if (!document.hidden && !this.isSynthTweaked) {
                    const params = this.getThemeParams();
                    const progression = params.chordProgression;
                    this.chordStep = (this.chordStep + 1) % progression.length;
                    const [rootMul, upperMul] = progression[this.chordStep];
                    const now = this.ctx.currentTime;
                    const base = params.freq1;

                    this.ambientDrone.oscSub.frequency.setTargetAtTime(base * rootMul, now, 2.4);
                    this.ambientDrone.osc1.frequency.setTargetAtTime(base * rootMul * 2, now, 2.4);
                    this.ambientDrone.osc2.frequency.setTargetAtTime(base * upperMul * 2, now, 2.6);
                }
                scheduleNextChord();
            }, delayMs);
        };

        const scheduleNextShimmer = () => {
            const delayMs = 3400 + Math.random() * 4200; // 3.4–7.6s sparse melodic droplets
            this.shimmerTimer = setTimeout(() => {
                if (!this.ambientDrone || !this.ctx || this.mode !== 'immersive') return;
                if (!document.hidden && this.ctx.state === 'running') {
                    this.playAmbientShimmerNote();
                }
                scheduleNextShimmer();
            }, delayMs);
        };

        scheduleNextChord();
        scheduleNextShimmer();
    }

    stopGenerativeAmbient() {
        if (this.chordTimer) {
            clearTimeout(this.chordTimer);
            this.chordTimer = null;
        }
        if (this.shimmerTimer) {
            clearTimeout(this.shimmerTimer);
            this.shimmerTimer = null;
        }
    }

    playAmbientShimmerNote() {
        if (!this.ctx || !this.masterGain) return;

        const now = this.ctx.currentTime;
        const params = this.getThemeParams();
        const scale = params.scaleRatios || PENTATONIC_RATIOS;

        // Avoid repeating the exact same note twice in a row
        let idx = Math.floor(Math.random() * scale.length);
        if (idx === this.lastShimmerIndex) {
            idx = (idx + 1 + Math.floor(Math.random() * (scale.length - 1))) % scale.length;
        }
        this.lastShimmerIndex = idx;

        const octave = Math.random() > 0.65 ? 2.0 : 1.0;
        const freq = params.scaleRoot * scale[idx] * octave;
        const duration = 2.4 + Math.random() * 1.8;
        const panPos = (Math.random() * 1.3) - 0.65;

        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;

        osc.type = Math.random() > 0.5 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.996, now + duration);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(Math.min(2200, freq * 3.2), now);

        // Soft pad-like attack (90ms) and long atmospheric decay
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.038, now + 0.09);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(filter);
        filter.connect(gain);

        if (panner) {
            panner.pan.setValueAtTime(panPos, now);
            gain.connect(panner);
            panner.connect(this.masterGain);
            if (this.delayInput) panner.connect(this.delayInput);
            if (this.reverbSend) panner.connect(this.reverbSend);
        } else {
            gain.connect(this.masterGain);
            if (this.delayInput) gain.connect(this.delayInput);
            if (this.reverbSend) gain.connect(this.reverbSend);
        }

        osc.onended = () => {
            osc.disconnect();
            filter.disconnect();
            gain.disconnect();
            panner?.disconnect();
        };

        osc.start(now);
        osc.stop(now + duration + 0.05);
    }

    stopAmbientDrone() {
        this.stopGenerativeAmbient();
        if (!this.ambientDrone || !this.ctx) return;

        const drone = this.ambientDrone;
        const now = this.ctx.currentTime;

        drone.droneGain.gain.cancelScheduledValues(now);
        drone.droneGain.gain.setTargetAtTime(0.0001, now, 0.1);

        const stopNodes = drone;
        setTimeout(() => {
            try {
                stopNodes.oscSub.stop();
                stopNodes.osc1.stop();
                stopNodes.osc2.stop();
                stopNodes.lfo.stop();

                stopNodes.oscSub.disconnect();
                stopNodes.osc1.disconnect();
                stopNodes.osc2.disconnect();
                stopNodes.subGain.disconnect();
                stopNodes.osc1Gain.disconnect();
                stopNodes.osc2Gain.disconnect();
                stopNodes.pan1?.disconnect();
                stopNodes.pan2?.disconnect();
                stopNodes.lfo.disconnect();
                stopNodes.lfoGain.disconnect();
                stopNodes.filter.disconnect();
                stopNodes.droneGain.disconnect();
            } catch {
                // Safe check if stopped already
            }
        }, 250);

        this.ambientDrone = null;
    }

    getThemeParams() {
        switch (this.theme) {
            case 'solar':
                return {
                    freq1: 65.41,   // C2
                    freq2: 98.00,   // G2
                    scaleRoot: 261.63, // C4 major pentatonic
                    scaleRatios: [1, 1.125, 1.25, 1.5, 1.6667, 2.0, 2.25],
                    chordProgression: [[1, 1.5], [1.125, 1.6667], [1.3333, 2.0], [1, 1.25]],
                    lfoRate: 0.05,
                    filterBase: 280,
                    filterDepth: 95,
                    filterQ: 1.5,
                    tickFreqStart: 620,
                    tickFreqEnd: 240,
                    tickDecay: 0.065
                };
            case 'emerald':
                return {
                    freq1: 58.27,   // A#1
                    freq2: 87.31,   // F2
                    scaleRoot: 233.08, // A#3 dorian/pentatonic
                    scaleRatios: [1, 1.125, 1.2, 1.5, 1.6667, 2.0, 2.4],
                    chordProgression: [[1, 1.5], [1.2, 1.8], [1.3333, 2.0], [1, 1.6667]],
                    lfoRate: 0.07,
                    filterBase: 250,
                    filterDepth: 85,
                    filterQ: 1.3,
                    tickFreqStart: 880,
                    tickFreqEnd: 440,
                    tickDecay: 0.045
                };
            case 'void':
                return {
                    freq1: 48.99,   // G1
                    freq2: 73.42,   // D2
                    scaleRoot: 196.00, // G3 deep minor
                    scaleRatios: [1, 1.2, 1.3333, 1.5, 1.8, 2.0, 2.4],
                    chordProgression: [[1, 1.5], [1, 1.3333], [0.8889, 1.3333], [1, 1.2]],
                    lfoRate: 0.03,
                    filterBase: 170,
                    filterDepth: 55,
                    filterQ: 1.1,
                    tickFreqStart: 1050,
                    tickFreqEnd: 680,
                    tickDecay: 0.035
                };
            case 'cyber':
            default:
                return {
                    freq1: 55.00,   // A1
                    freq2: 82.41,   // E2
                    scaleRoot: 220.00, // A3 minor pentatonic
                    scaleRatios: [1, 1.2, 1.3333, 1.5, 1.8, 2.0, 2.4],
                    chordProgression: [[1, 1.5], [0.8, 1.2], [1.2, 1.8], [0.8889, 1.3333]],
                    lfoRate: 0.06,
                    filterBase: 240,
                    filterDepth: 85,
                    filterQ: 1.4,
                    tickFreqStart: 780,
                    tickFreqEnd: 320,
                    tickDecay: 0.05
                };
        }
    }

    // Play soft, click-free hover tick for UI elements
    playTick() {
        if (this.mode === 'silent' || document.hidden) return;
        if (!this.initialized || !this.ctx) return;

        const nowMs = performance.now();
        if (nowMs - this.lastTickTime < 35) return;
        this.lastTickTime = nowMs;

        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }

        const now = this.ctx.currentTime;
        const params = this.getThemeParams();

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(params.tickFreqStart, now);
        osc.frequency.exponentialRampToValueAtTime(params.tickFreqEnd, now + params.tickDecay);

        // Soft 3ms attack to eliminate digital click transient
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.075, now + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + params.tickDecay);

        osc.connect(gain);
        gain.connect(this.masterGain);
        if (this.delayInput) {
            gain.connect(this.delayInput);
        }
        if (this.reverbSend) {
            gain.connect(this.reverbSend);
        }

        osc.onended = () => {
            osc.disconnect();
            gain.disconnect();
        };

        osc.start(now);
        osc.stop(now + params.tickDecay + 0.01);
    }

    // Play sample-accurate double-pulse tactile click feedback
    playClick() {
        if (this.mode === 'silent' || document.hidden) return;
        if (!this.initialized || !this.ctx) return;

        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }

        const now = this.ctx.currentTime;
        const params = this.getThemeParams();

        const triggerPulse = (startTime, startFreq, endFreq, peakGain, duration) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(startFreq, startTime);
            osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);

            gain.gain.setValueAtTime(0.0001, startTime);
            gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.003);
            gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

            osc.connect(gain);
            gain.connect(this.masterGain);
            if (this.delayInput) {
                gain.connect(this.delayInput);
            }
            if (this.reverbSend) {
                gain.connect(this.reverbSend);
            }

            osc.onended = () => {
                osc.disconnect();
                gain.disconnect();
            };

            osc.start(startTime);
            osc.stop(startTime + duration + 0.01);
        };

        triggerPulse(now, params.tickFreqStart * 0.78, params.tickFreqEnd * 0.48, 0.14, 0.075);
        triggerPulse(now + 0.036, params.tickFreqStart * 0.58, params.tickFreqEnd * 0.38, 0.065, 0.055);
    }

    // Spatial Graph hover: pentatonic harmonic scale mapped to horizontal screen position
    playSpatialNode(nodeType, xRatio) {
        if (this.mode === 'silent' || document.hidden) return;
        if (!this.initialized || !this.ctx) return;

        const nowMs = performance.now();
        if (nowMs - this.lastSpatialTime < 55) return;
        this.lastSpatialTime = nowMs;

        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }

        const now = this.ctx.currentTime;
        const params = this.getThemeParams();
        const clampedPan = Math.min(Math.max(xRatio, -1.0), 1.0);

        // Map horizontal position [-1, 1] onto the theme's 7-note pentatonic scale
        const scale = params.scaleRatios || PENTATONIC_RATIOS;
        const normX = (clampedPan + 1) * 0.5;
        const noteIndex = Math.min(
            scale.length - 1,
            Math.max(0, Math.floor(normX * scale.length))
        );
        const ratio = scale[noteIndex];

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;

        let freq;
        let duration;
        let peakGain;

        if (nodeType === 'tag') {
            osc.type = 'triangle';
            freq = params.scaleRoot * ratio * 2.0; // Crystal chime octave up
            duration = 0.34;
            peakGain = 0.07;
        } else {
            osc.type = 'sine';
            freq = params.scaleRoot * ratio; // Warm pentatonic bell
            duration = 0.48;
            peakGain = 0.12;
        }

        osc.frequency.setValueAtTime(freq, now);
        // Subtle organic micro-drift instead of harsh pitch drop
        osc.frequency.exponentialRampToValueAtTime(freq * 0.992, now + duration);

        // Smooth 6ms attack + lush exponential tail
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peakGain, now + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(gain);
        if (panner) {
            panner.pan.setValueAtTime(clampedPan * 0.85, now);
            gain.connect(panner);
            panner.connect(this.masterGain);
            if (this.delayInput) panner.connect(this.delayInput);
            if (this.reverbSend) panner.connect(this.reverbSend);
        } else {
            gain.connect(this.masterGain);
            if (this.delayInput) gain.connect(this.delayInput);
            if (this.reverbSend) gain.connect(this.reverbSend);
        }

        osc.onended = () => {
            osc.disconnect();
            gain.disconnect();
            panner?.disconnect();
        };

        osc.start(now);
        osc.stop(now + duration + 0.015);
    }
}

const audioServiceInstance = new AudioService();
export default audioServiceInstance;
