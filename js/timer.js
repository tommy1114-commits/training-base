/**
 * 核心日課｜訓練基地 - 高精度計時器與多階段動作執行器 (High-precision Timer & Routine Runner)
 */
(function(root) {
  'use strict';

  const MOVEMENT_DETAILS = {
    plank: {
      name: '前臂棒式',
      cue: '手肘在肩膀下方、維持自然呼吸，可選雙膝著地的姿勢。'
    },
    deadbug: {
      name: '死蟲式',
      cue: '仰躺、屈膝抬腿、慢慢交替伸出對側手腳及收回。腰部開始拱起時縮小動作幅度，依自己的速度換邊。'
    },
    glutebridge: {
      name: '臀橋',
      cue: '仰躺屈膝、雙腳踩穩，抬起臀部再慢慢放下，倒數期間依自己的速度練習。'
    },
    'stretch-left': {
      name: '左膝跪地',
      cue: '左膝墊在地上，右腳在前。上身直立，骨盆輕輕後傾，再小幅向前移。'
    },
    'stretch-right': {
      name: '右膝跪地',
      cue: '換右膝墊地、左腳在前，維持自然呼吸與舒適的伸展幅度。'
    },
    brace: {
      name: '仰躺收腹',
      cue: '仰躺屈膝，雙腳踩地。輕輕收緊腹部，保持呼吸，再慢慢放鬆。'
    },
    bridge: {
      name: '臀橋',
      cue: '雙腳踩地，輕收腹，慢慢抬起臀部，再控制速度放下。'
    },
    rest: {
      name: '休息',
      cue: '把身體放鬆，調節呼吸節奏。'
    }
  };

  const BUILTIN_ROUTINES = {
    'routine-120': [
      ['brace', 30],
      ['rest', 15],
      ['bridge', 30],
      ['rest', 15],
      ['brace', 30]
    ],
    'routine-30': [
      ['brace', 30]
    ]
  };

  class PracticeTimer {
    constructor(callbacks = {}) {
      this.callbacks = callbacks;
      // callbacks: onTick, onComplete, onStateChange

      this.mode = 'ready'; // 'ready', 'running', 'paused', 'done'
      this.plan = 'plank'; // 'plank', 'deadbug', 'routine-120', 'routine-30'
      this.totalDuration = 20;
      this.routine = [['plank', 20]];
      this.elapsed = 0;
      this.startedAt = null;
      this.timerId = null;
      this.hasRecorded = false;
    }

    setPlan(planKey, settings = { plank: 20, deadbug: 30 }) {
      if (this.mode === 'running' || this.mode === 'paused') {
        // In-progress session cannot change plan until reset
        return false;
      }
      this.plan = planKey;
      if (planKey === 'rest') {
        this.totalDuration = Math.max(1, Math.floor(settings.rest || 60));
        this.routine = [['rest', this.totalDuration]];
      } else if (planKey === 'plank') {
        this.totalDuration = Math.max(1, Math.floor(settings.plank || 20));
        this.routine = [['plank', this.totalDuration]];
      } else if (planKey === 'deadbug') {
        this.totalDuration = Math.max(1, Math.floor(settings.deadbug || 30));
        this.routine = [['deadbug', this.totalDuration]];
      } else if (planKey === 'glutebridge') {
        this.totalDuration = settings.glutebridge ?? 30;
        this.routine = [['glutebridge', this.totalDuration]];
      } else if (planKey === 'stretch') {
        const seconds = Math.max(1, Math.floor(settings.stretch || 20));
        this.routine = [['stretch-left', seconds], ['stretch-right', seconds]];
        this.totalDuration = seconds * 2;
      } else if (BUILTIN_ROUTINES[planKey]) {
        this.routine = BUILTIN_ROUTINES[planKey].map(step => [...step]);
        this.totalDuration = this.routine.reduce((sum, step) => sum + step[1], 0);
      } else {
        this.totalDuration = 20;
        this.routine = [['plank', 20]];
      }

      this.reset();
      return true;
    }

    start() {
      if (this.mode === 'running') return;
      if (this.mode === 'done') {
        this.reset();
      }

      this.mode = 'running';
      this.startedAt = performance.now() - (this.elapsed * 1000);
      this.hasRecorded = false;

      if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.mode);

      clearInterval(this.timerId);
      this.timerId = setInterval(() => this.tick(), 100);
      if (this.timerId && typeof this.timerId.unref === 'function') {
        this.timerId.unref();
      }
      this.tick();
    }

    pause() {
      if (this.mode !== 'running') return;
      this.tick();
      if (this.mode !== 'running') return;
      clearInterval(this.timerId);
      this.timerId = null;
      this.mode = 'paused';
      if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.mode);
    }

    resume() {
      if (this.mode !== 'paused') return;
      this.start();
    }

    reset() {
      clearInterval(this.timerId);
      this.timerId = null;
      this.mode = 'ready';
      this.elapsed = 0;
      this.startedAt = null;
      this.hasRecorded = false;
      if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.mode);
      if (this.callbacks.onTick) this.callbacks.onTick(this.getInfo());
    }

    finishEarly() {
      if (this.mode === 'ready' || this.mode === 'done') return null;
      this.tick();
      clearInterval(this.timerId);
      this.timerId = null;

      const wholeSeconds = Math.floor(this.elapsed);
      const isRoutine = Boolean(BUILTIN_ROUTINES[this.plan]);
      const moveKey = isRoutine ? 'brace' : this.plan;

      let recordedInfo = null;
      if (!this.hasRecorded && wholeSeconds >= 1) {
        this.hasRecorded = true;
        recordedInfo = {
          plan: this.plan,
          moveKey,
          seconds: wholeSeconds,
          completedFull: false
        };
        if (this.callbacks.onComplete) {
          this.callbacks.onComplete(recordedInfo);
        }
      }

      this.mode = 'ready';
      this.elapsed = 0;
      this.startedAt = null;
      if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.mode);
      if (this.callbacks.onTick) this.callbacks.onTick(this.getInfo());

      return recordedInfo;
    }

    tick() {
      if (this.mode !== 'running') return;

      const now = performance.now();
      this.elapsed = Math.min(this.totalDuration, (now - this.startedAt) / 1000);

      const info = this.getInfo();
      if (this.callbacks.onTick) this.callbacks.onTick(info);

      if (this.elapsed >= this.totalDuration) {
        clearInterval(this.timerId);
        this.timerId = null;
        this.mode = 'done';

        if (!this.hasRecorded) {
          this.hasRecorded = true;
          const isRoutine = Boolean(BUILTIN_ROUTINES[this.plan]);
          const moveKey = isRoutine ? 'brace' : this.plan;
          const recordedSeconds = Math.floor(this.totalDuration);

          if (this.callbacks.onComplete) {
            this.callbacks.onComplete({
              plan: this.plan,
              moveKey,
              seconds: recordedSeconds,
              completedFull: true
            });
          }
        }

        if (this.callbacks.onStateChange) this.callbacks.onStateChange(this.mode);
      }
    }

    getInfo() {
      // Calculate current segment in routine
      let remainingElapsed = this.elapsed;
      let segIndex = 0;
      while (segIndex < this.routine.length - 1 && remainingElapsed >= this.routine[segIndex][1]) {
        remainingElapsed -= this.routine[segIndex][1];
        segIndex++;
      }

      const [currentMoveKey, segTotalSeconds] = this.routine[segIndex];
      const segRemaining = Math.max(0, Math.ceil(this.mode === 'ready' ? segTotalSeconds : (segTotalSeconds - remainingElapsed)));
      const totalRemaining = Math.max(0, Math.ceil(this.mode === 'ready' ? this.totalDuration : (this.totalDuration - this.elapsed)));
      const moveDetails = MOVEMENT_DETAILS[currentMoveKey] || { name: '練習', cue: '' };

      const nextSegment = this.routine[segIndex + 1];
      const nextMoveName = nextSegment ? (MOVEMENT_DETAILS[nextSegment[0]]?.name || '') : '';

      return {
        mode: this.mode,
        plan: this.plan,
        currentMoveKey,
        currentMoveName: moveDetails.name,
        currentMoveCue: moveDetails.cue,
        segIndex: segIndex + 1,
        totalSegments: this.routine.length,
        segRemaining,
        totalRemaining,
        elapsed: this.elapsed,
        totalDuration: this.totalDuration,
        progressRatio: this.totalDuration > 0 ? (this.elapsed / this.totalDuration) : 0,
        nextMoveName
      };
    }
  }

  // Export
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      PracticeTimer,
      MOVEMENT_DETAILS,
      BUILTIN_ROUTINES
    };
  }
  root.PracticeTimer = PracticeTimer;
  root.MOVEMENT_DETAILS = MOVEMENT_DETAILS;
  root.BUILTIN_ROUTINES = BUILTIN_ROUTINES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
