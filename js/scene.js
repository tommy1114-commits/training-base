(function(root) {
  'use strict';

  class TrainingBaseScene {
    constructor(element) {
      this.element = element;
      this.clock = element.querySelector('#scene-clock-value');
      this.art = new Map(Array.from(element.querySelectorAll("[data-exercise]"), image => [image.dataset.exercise, image]));
      this.energy = element.querySelector('#scene-energy-fill');
    }

    setState({ move, mode, clockText, progressRatio }) {
      const image = this.art.get(move);
      if (image && !image.hasAttribute("src")) image.src = image.dataset.src;
      this.element.dataset.move = move;
      this.element.dataset.mode = mode;
      if (this.clock.textContent !== clockText) this.clock.textContent = clockText;
      this.energy.style.width = `${Math.max(0, Math.min(1, progressRatio)) * 100}%`;
    }
  }

  root.TrainingBaseScene = TrainingBaseScene;
})(globalThis);
