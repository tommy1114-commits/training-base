/**
 * 核心日課｜訓練基地 - 8-Bit 掌機音效系統 (Web Audio Retro Synth)
 */
(function(root) {
  'use strict';

  class SoundManager {
    constructor() {
      this.ctx = null;
      this.soundSequence = 0;
    }

    init() {
      const AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (!this.ctx && AudioCtx) this.ctx = new AudioCtx();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    queueInteraction() {
      // Unlock audio within the browser's user gesture before deferring the beep.
      try { this.init(); } catch { return; }
      const sequence = this.soundSequence;
      setTimeout(() => {
        if (sequence === this.soundSequence) {
          this.playBeep(620, 0.045, 'triangle');
        }
      }, 0);
    }

    playBeep(freq = 440, duration = 0.08, type = 'square') {
      try {
        this.init();
        if (!this.ctx) return;
        this.soundSequence++;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);

        gain.gain.setValueAtTime(0.08, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start();
        osc.stop(this.ctx.currentTime + duration);
      } catch (err) {
        // Audio error silent catch
      }
    }

    playActionSelect() {
      this.playBeep(523.25, 0.06, 'square'); // C5
    }

    playStart() {
      this.playBeep(392, 0.08, 'triangle');
      setTimeout(() => this.playBeep(587.33, 0.12, 'square'), 80);
    }

    playPause() {
      this.playBeep(330, 0.1, 'square');
    }

    playCountdownTick() {
      this.playBeep(880, 0.04, 'square');
    }

    playVictory() {
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
      notes.forEach((freq, idx) => {
        setTimeout(() => this.playBeep(freq, 0.14, 'square'), idx * 100);
      });
    }
  }

  // Export
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SoundManager;
  }
  root.SoundManager = SoundManager;
})(typeof globalThis !== 'undefined' ? globalThis : this);
