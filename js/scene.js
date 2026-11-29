(function(root) {
  'use strict';

  function spriteBounds(pixels, width, height) {
    let left = width, right = 0, top = height, bottom = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3] < 96) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    return {left, top, width: right - left + 1, height: bottom - top + 1};
  }

  function breathFrame(context, original, level) {
    const frame = context.createImageData(original.width, original.height);
    frame.data.set(original.data);
    // Re-shade interior suit panels only; preserve every outline and contact pixel.
    for (let y = 0; y < frame.height; y++) {
      for (let x = 0; x < frame.width; x++) {
        const i = (y * frame.width + x) * 4;
        const red = original.data[i];
        const torso = Math.max(0, 1 - ((x - 323) / 111) ** 2 - ((y - 139) / 61) ** 2);
        const visor = Math.max(0, 1 - ((x - 531) / 39) ** 2 - ((y - 104) / 26) ** 2);
        if (original.data[i + 3] < 250 || red < 30) continue;
        const lift = Math.round(level * ((red > 105 ? torso * 20 : 0) + visor * 10) / 3) * 3;
        frame.data[i] += lift;
        frame.data[i + 1] += lift;
        frame.data[i + 2] += Math.round(lift / 2);
      }
    }
    return frame;
  }

  class TrainingBaseScene {
    constructor(element) {
      this.element = element;
      this.clock = element.ownerDocument.getElementById('scene-clock-value');
      this.art = new Map(Array.from(element.querySelectorAll('[data-exercise]'), image => [image.dataset.exercise, image]));
      this.energy = element.ownerDocument.getElementById('scene-energy-fill');
      this.success = element.querySelector('#scene-success');
      this.canvas = element.querySelector('#plank-sprite');
      this.context = this.canvas.getContext('2d');
      this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
      this.phase = 0;
      this.preparePlank().catch(() => {
        // Keep the original illustrated pose if the layered artwork cannot load.
      });
    }

    async preparePlank() {
      if (!this.context) return;
      const sprite = new Image();
      sprite.src = './assets/base-planksprite.png';
      await Promise.all([sprite.decode(), this.element.querySelector('#plank-room').decode()]);

      const source = document.createElement('canvas');
      source.width = sprite.naturalWidth;
      source.height = sprite.naturalHeight;
      const reader = source.getContext('2d', {willReadFrequently: true});
      const {width, height} = source;
      reader.drawImage(sprite, 0, 0);
      const bounds = spriteBounds(reader.getImageData(0, 0, width, height).data, width, height);
      if (bounds.width < 1 || bounds.height < 1 || (bounds.width === width && bounds.height === height)) return;
      const {width: frameWidth, height: frameHeight} = this.canvas;
      this.context.imageSmoothingEnabled = false;
      const scale = Math.min(frameWidth / bounds.width, frameHeight / bounds.height);
      const spriteWidth = Math.round(bounds.width * scale);
      const spriteHeight = Math.round(bounds.height * scale);
      this.context.drawImage(sprite, bounds.left, bounds.top, bounds.width, bounds.height,
        Math.floor((frameWidth - spriteWidth) / 2), frameHeight - spriteHeight, spriteWidth, spriteHeight);

      const original = this.context.getImageData(0, 0, frameWidth, frameHeight);
      this.frames = [original, ...[.35, .72, 1].map(level => breathFrame(this.context, original, level))];
      this.element.dataset.plankReady = 'true';
      this.drawPlankFrame();
      setInterval(() => {
        if (document.hidden || this.element.dataset.move !== 'plank' ||
            this.element.dataset.mode === 'paused' || this.reduceMotion.matches) return;
        this.phase = (this.phase + 1) % 6;
        this.drawPlankFrame();
      }, 510);
      this.reduceMotion.addEventListener?.('change', () => this.drawPlankFrame());
    }

    drawPlankFrame() {
      if (!this.frames) return;
      const index = this.reduceMotion.matches ? 0 : Math.min(this.phase, 6 - this.phase);
      this.context.putImageData(this.frames[index], 0, 0);
      this.canvas.dataset.frame = String(index);
    }

    flash() {
      if (this.reduceMotion.matches || !this.success.animate) return;
      this.success.getAnimations().forEach(animation => animation.cancel());
      this.success.animate([
        {opacity: 0},
        {opacity: .72, offset: .24},
        {opacity: 0}
      ], {duration: 650, easing: 'ease-out'});
    }

    setState({ move, mode, clockText, progressRatio }) {
      if (move === 'stretch-left' || move === 'stretch-right') move = 'stretch';
      const image = this.art.get(move);
      if (image && !image.hasAttribute('src')) image.src = image.dataset.src;
      this.element.dataset.move = move;
      this.element.dataset.mode = mode;
      if (mode === 'done' && this.phase !== 0) {
        this.phase = 0;
        this.drawPlankFrame();
      }
      if (this.clock.textContent !== clockText) this.clock.textContent = clockText;
      this.energy.style.width = `${Math.max(0, Math.min(1, progressRatio)) * 100}%`;
    }
  }

  root.TrainingBaseScene = TrainingBaseScene;
})(globalThis);
