/**
 * 核心日課｜訓練基地 - 8-Bit 掌機音效系統 (Web Audio Retro Synth)
 * 預設靜音 (Muted by default)，使用者可主動點擊音效按鈕開啟。
 */
(function(root) {
  'use strict';

  class SoundManager {
    constructor() {
      this.enabled = false;
      this.ctx = null;
    }

    init() {
      if (!this.ctx && typeof AudioContext !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    }

    toggle() {
      this.enabled = !this.enabled;
      if (this.enabled) {
        this.init();
        this.playBeep(440, 0.08, 'square');
      }
      return this.enabled;
    }

    playBeep(freq = 440, duration = 0.08, type = 'square') {
      if (!this.enabled) return;
      try {
        this.init();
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
      if (!this.enabled) return;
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
      if (!this.enabled) return;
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
