/**
 * 核心日課｜訓練基地 - 資料模型與狀態管理 (Model & Storage Compatibility)
 */
(function(root) {
  'use strict';

  const STORAGE_KEY = 'core-habit-v1';

  const EXERCISE_NAMES = {
    plank: '棒式',
    deadbug: '死蟲式',
    stretch: '半跪姿伸展'
  };

  const SET_NAMES = {curl: '啞鈴二頭彎舉', raise: '啞鈴側平舉', squat: '徒手深蹲', pushup: '伏地挺身', glutebridge: '臀橋'};
  const SET_KINDS = {
    'sets-all': ['curl', 'raise', 'squat'],
    'sets-upper': ['curl', 'raise'],
    'sets-curl-squat': ['curl', 'squat'],
    'sets-raise-squat': ['raise', 'squat'],
    curl: ['curl'], raise: ['raise'], squat: ['squat'], glutebridge: ['glutebridge']
  };
  const isSetKind = kind => Object.hasOwn(SET_KINDS, kind);
  const ELIGIBLE_NAMES = {
    'sets-all': '上肢＋下肢',
    'sets-upper': '彎舉＋側平舉',
    'sets-curl-squat': '彎舉＋深蹲',
    'sets-raise-squat': '側平舉＋深蹲',
    curl: SET_NAMES.curl,
    raise: SET_NAMES.raise,
    squat: SET_NAMES.squat,
    glutebridge: SET_NAMES.glutebridge,
    stretch: EXERCISE_NAMES.stretch,
    both: '棒式＋死蟲式',
    plank: '只算棒式',
    deadbug: '只算死蟲式'
  };

  const CUE_PRESETS = [
    '晚餐收拾完',
    '早上刷完牙',
    '洗澡前',
    '下班回到家'
  ];

  function makeRecordId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  function formatSeconds(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec || 0));
    const mins = Math.floor(sec / 60);
    const remainder = sec % 60;
    if (mins === 0) return `${remainder} 秒`;
    if (remainder === 0) return `${mins} 分鐘`;
    return `${mins} 分 ${remainder} 秒`;
  }

  function formatClock(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec || 0));
    const mins = Math.floor(sec / 60);
    const remainder = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
  }

  function localDateKey(d = new Date()) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const date = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${date}`;
  }

  function parseDateKey(key) {
    const parts = key.split('-').map(Number);
    if (parts.length === 3) {
      return new Date(parts[0], parts[1] - 1, parts[2]);
    }
    return new Date(key);
  }

  function createDefaultState() {
    return {
      version: 2,
      cue: '晚餐收拾完',
      custom: '',
      days: {},
      totals: {
        plank: 0,
        deadbug: 0,
        stretch: 0
      },
      baseline: {
        plank: 0,
        deadbug: 0,
        stretch: 0
      },
      settings: {
        plank: 20,
        deadbug: 30,
        stretch: 20,
        rest: 60
      },
      timedSessions: [],
      sets: [],
      setDefaults: {},
      setBaseline: 0,
      lastAction: 'plank',
      wishes: [],
      activeId: null,
      history: []
    };
  }

  function normalizeMigratedData(parsed) {
    const state = createDefaultState();
    if (!parsed || typeof parsed !== 'object') return state;

    if (parsed.version === 2) {
      state.cue = typeof parsed.cue === 'string' ? parsed.cue : state.cue;
      state.custom = typeof parsed.custom === 'string' ? parsed.custom : '';
      state.days = (parsed.days && typeof parsed.days === 'object') ? parsed.days : {};
      state.totals = {
        plank: Number(parsed.totals?.plank) || 0,
        deadbug: Number(parsed.totals?.deadbug) || 0,
        stretch: Number(parsed.totals?.stretch) || 0
      };
      state.baseline = {
        plank: Number(parsed.baseline?.plank) || 0,
        deadbug: Number(parsed.baseline?.deadbug) || 0,
        stretch: Number(parsed.baseline?.stretch) || 0
      };
      state.settings = {
        plank: Math.max(1, Number(parsed.settings?.plank) || 20),
        deadbug: Math.max(1, Number(parsed.settings?.deadbug) || 30),
        stretch: Math.max(1, Number(parsed.settings?.stretch) || 20),
        rest: Number.isSafeInteger(parsed.settings?.rest) && parsed.settings.rest >= 1 && parsed.settings.rest <= 3599 ? parsed.settings.rest : 60
      };
      state.wishes = Array.isArray(parsed.wishes) ? parsed.wishes.map(w => ({
        id: String(w.id || 'wish-' + Math.random().toString(36).substring(2, 9)),
        name: String(w.name || '未命名願望'),
        target: Math.max(1, Number(w.target) || 180),
        kind: Object.hasOwn(ELIGIBLE_NAMES, w.kind) ? w.kind : 'both',
        budget: String(w.budget || ''),
        url: String(w.url || ''),
        note: String(w.note || ''),
        archived: Boolean(w.archived)
      })) : [];
      for (const exercise of Object.keys(SET_NAMES)) {
        const defaults = parsed.setDefaults?.[exercise];
        if (defaults && validSetDefaults(exercise, defaults)) state.setDefaults[exercise] = defaults;
      }
      if (Array.isArray(parsed.timedSessions)) {
        state.timedSessions = parsed.timedSessions.filter(entry => entry &&
          (Object.hasOwn(EXERCISE_NAMES, entry.exercise) || entry.exercise === 'other') &&
          Number.isSafeInteger(entry.seconds) && entry.seconds > 0 &&
          typeof entry.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.day));
      }
      const records = Array.isArray(parsed.sets) ? parsed.sets : [];
      const baseline = Math.max(0, Math.min(records.length, Math.floor(Number(parsed.setBaseline) || 0)));
      records.forEach((entry, index) => {
        if (!entry || !validSet(entry.exercise, entry.reps, entry.weight, entry.seconds) ||
            typeof entry.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.day)) return;
        state.sets.push({ exercise: entry.exercise, reps: entry.reps, weight: entry.weight, day: entry.day, ...(entry.seconds !== undefined ? {seconds: entry.seconds} : {}), ...(typeof entry.id === 'string' ? {id: entry.id} : {}) });
        if (index < baseline) state.setBaseline++;
      });
      if (Object.hasOwn(EXERCISE_NAMES, parsed.lastAction) || Object.hasOwn(SET_NAMES, parsed.lastAction)) {
        state.lastAction = parsed.lastAction;
      }
      state.activeId = parsed.activeId || (state.wishes.find(w => !w.archived)?.id ?? null);
      state.history = Array.isArray(parsed.history) ? parsed.history.map(h => ({
        id: String(h.id || ''),
        name: String(h.name || '未命名商品'),
        target: Math.max(1, Number(h.target) || 180),
        kind: Object.hasOwn(ELIGIBLE_NAMES, h.kind) ? h.kind : 'both',
        budget: String(h.budget || ''),
        url: String(h.url || ''),
        note: String(h.note || ''),
        date: h.date ? String(h.date) : null
      })) : [];
      return state;
    }

    // Version 1 (legacy single wish)
    const { cue, custom, days, plankSeconds = 0, wish } = parsed;
    state.cue = typeof cue === 'string' ? cue : state.cue;
    state.custom = typeof custom === 'string' ? custom : '';
    state.days = (days && typeof days === 'object') ? days : {};
    state.totals.plank = Number(plankSeconds) || 0;
    state.totals.deadbug = 0;

    if (wish && typeof wish === 'object') {
      const redeemed = Boolean(wish.redeemed);
      state.baseline.plank = Number(redeemed ? wish.redeemedAt : wish.startSeconds) || 0;
      const legacyWish = {
        id: 'legacy-wish',
        name: String(wish.name || '心願獎賞'),
        target: Math.max(1, Number(wish.targetSeconds) || 180),
        kind: 'plank',
        budget: '',
        url: '',
        note: '',
        archived: redeemed
      };
      state.wishes.push(legacyWish);
      if (redeemed) {
        state.history.push({
          ...legacyWish,
          date: null // Legacy had no ISO date recorded, will display '舊版未記錄日期'
        });
      } else {
        state.activeId = legacyWish.id;
      }
    }
    return state;
  }

  function isBodyweight(exercise) {
    return exercise === 'squat' || exercise === 'pushup' || exercise === 'glutebridge';
  }

  function validSet(exercise, reps, weight, seconds) {
    if (seconds !== undefined) return exercise === 'glutebridge' && reps === null && weight === null && validBridgeSeconds(seconds);
    return Object.hasOwn(SET_NAMES, exercise) && Number.isSafeInteger(reps) && reps >= 1 && reps <= 999 &&
      (isBodyweight(exercise) ? weight === null : Number.isFinite(weight) && weight > 0 && weight <= 999);
  }

  function validBridgeSeconds(seconds) {
    return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= 999;
  }

  function validSetDefaults(exercise, {reps, weight, groups, seconds}) {
    return Object.hasOwn(SET_NAMES, exercise) &&
      (seconds === undefined || exercise === 'glutebridge' && validBridgeSeconds(seconds)) &&
      Number.isSafeInteger(groups) && groups >= 1 && groups <= 999 &&
      (reps === null || Number.isSafeInteger(reps) && reps >= 1 && reps <= 999) &&
      (weight === null || !isBodyweight(exercise) && Number.isFinite(weight) && weight > 0 && weight <= 999);
  }

  class ModelStore {
    constructor(storageEngine = null) {
      this.storage = storageEngine || (typeof localStorage !== 'undefined' ? localStorage : null);
      this.pendingChanges = new Set();
      this.storageAvailable = true;
      this.state = createDefaultState();
      this.load();
    }

    load() {
      if (!this.storage) {
        this.storageAvailable = false;
        return;
      }
      try {
        const raw = this.storage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          this.state = normalizeMigratedData(parsed);
        } else {
          // Initialize fresh
          this.state = createDefaultState();
        }
        this.storageAvailable = true;
      } catch (err) {
        console.warn('Storage read failed:', err);
        this.storageAvailable = false;
        this.state = createDefaultState();
      }
    }

    save(changeCategory = '變更') {
      if (!this.storage) {
        this.storageAvailable = false;
        this.pendingChanges.add(changeCategory);
        return false;
      }
      try {
        const payload = JSON.stringify(this.state);
        this.storage.setItem(STORAGE_KEY, payload);
        this.storageAvailable = true;
        this.pendingChanges.clear();
        this.onSaved?.();
        return true;
      } catch (err) {
        console.warn('Storage write failed:', err);
        this.storageAvailable = false;
        this.pendingChanges.add(changeCategory);
        return false;
      }
    }

    getStorageWarning() {
      if (this.storageAvailable) return '';
      const items = Array.from(this.pendingChanges);
      if (!items.length) return '瀏覽器儲存空間受限或無法使用。';
      return `尚未儲存：${items.join('、')}。重新整理或關閉頁面可能遺失這些變更。`;
    }

    // Active wish helpers
    getActiveWish() {
      const active = this.state.wishes.find(w => w.id === this.state.activeId && !w.archived);
      if (active) return active;
      // Fallback to first unarchived wish if any
      const firstAvailable = this.state.wishes.find(w => !w.archived);
      if (firstAvailable) {
        this.state.activeId = firstAvailable.id;
        return firstAvailable;
      }
      return null;
    }

    // Round accumulated time for a specific wish
    getEarnedTime(wish) {
      if (!wish) return 0;
      const { totals, baseline } = this.state;
      const plankEarned = Math.max(0, (totals.plank || 0) - (baseline.plank || 0));
      const deadbugEarned = Math.max(0, (totals.deadbug || 0) - (baseline.deadbug || 0));

      if (wish.kind === 'both') {
        return plankEarned + deadbugEarned;
      } else if (wish.kind === 'plank') {
        return plankEarned;
      } else if (wish.kind === 'deadbug') {
        return deadbugEarned;
      } else if (wish.kind === 'stretch') {
        return Math.max(0, totals.stretch - baseline.stretch);
      }
      return 0;
    }

    getEarnedProgress(wish) {
      if (!wish || !isSetKind(wish.kind)) return this.getEarnedTime(wish);
      const included = SET_KINDS[wish.kind];
      return this.state.sets.slice(this.state.setBaseline).filter(set => included.includes(set.exercise)).length;
    }

    rememberAction(exercise) {
      if ((!Object.hasOwn(EXERCISE_NAMES, exercise) && !Object.hasOwn(SET_NAMES, exercise)) ||
          this.state.lastAction === exercise) return;
      this.state.lastAction = exercise;
      this.save('最近使用的動作');
    }

    updateSetDefaults(exercise, defaults) {
      if (!validSetDefaults(exercise, defaults)) return false;
      const {reps, weight, groups, seconds} = defaults;
      this.state.setDefaults[exercise] = {reps, weight, groups, ...(seconds !== undefined ? {seconds} : {})};
      this.save('記組訓練設定');
      return true;
    }

    recordSet(exercise, reps, weight = null, seconds) {
      if (!validSet(exercise, reps, weight, seconds)) return null;
      const set = {exercise, reps, weight, ...(seconds !== undefined ? {seconds} : {}), day: localDateKey(), id: globalThis.crypto?.randomUUID?.() ?? makeRecordId()};
      this.state.sets.push(set);
      this.save('訓練組數');
      return set;
    }

    deleteSet(entry) {
      const index = this.state.sets.indexOf(entry);
      if (index < 0) return false;
      this.state.sets.splice(index, 1);
      if (index < this.state.setBaseline) this.state.setBaseline--;
      this.save('刪除計組紀錄');
      return true;
    }

    deleteTimedSession(entry) {
      const {timedSessions, days, totals, baseline} = this.state;
      const index = timedSessions.indexOf(entry);
      if (index < 0) return false;

      if (Object.hasOwn(EXERCISE_NAMES, entry.exercise)) {
        const {exercise, seconds} = entry;
        const after = timedSessions.slice(index + 1).reduce((sum, session) =>
          sum + (session.exercise === exercise ? session.seconds : 0), 0);
        const currentRound = Math.max(0, totals[exercise] - baseline[exercise]);
        const inCurrentRound = Math.min(seconds, Math.max(0, currentRound - after));
        totals[exercise] = Math.max(0, totals[exercise] - seconds);
        baseline[exercise] = Math.max(0, Math.min(totals[exercise], baseline[exercise] - (seconds - inCurrentRound)));
      }

      timedSessions.splice(index, 1);
      const remaining = Math.max(0, (Number(days[entry.day]) || 0) - entry.seconds);
      if (remaining) days[entry.day] = remaining;
      else delete days[entry.day];
      this.save('刪除計時紀錄');
      return true;
    }

    getRemainingTime(wish) {
      if (!wish) return 0;
      const earned = this.getEarnedProgress(wish);
      return Math.max(0, wish.target - earned);
    }

    isUnlocked(wish) {
      if (!wish) return false;
      return this.getEarnedProgress(wish) >= wish.target;
    }

    // Recording practice sessions
    recordPractice(exerciseKey, seconds) {
      const wholeSeconds = Math.floor(seconds);
      if (!Number.isSafeInteger(wholeSeconds) || wholeSeconds < 1) return { recorded: false, seconds: 0 };

      const todayKey = localDateKey(new Date());
      // Multiple sessions on the same day accumulate total seconds
      this.state.days[todayKey] = (this.state.days[todayKey] || 0) + wholeSeconds;

      const exercise = Object.hasOwn(EXERCISE_NAMES, exerciseKey) ? exerciseKey : 'other';
      this.state.timedSessions.push({day: todayKey, exercise, seconds: wholeSeconds, id: globalThis.crypto?.randomUUID?.() ?? makeRecordId()});

      // Only plank and deadbug contribute to wish totals and action totals
      if (EXERCISE_NAMES[exerciseKey]) {
        this.state.totals[exerciseKey] = (this.state.totals[exerciseKey] || 0) + wholeSeconds;
      }

      this.save('練習紀錄');
      return {
        recorded: true,
        exercise: exerciseKey,
        exerciseName: EXERCISE_NAMES[exerciseKey] || '核心練習',
        seconds: wholeSeconds
      };
    }

    // Timer settings
    updateSettings(plankSeconds, deadbugSeconds, stretchSeconds = this.state.settings.stretch) {
      const plank = Math.max(1, Math.floor(Number(plankSeconds) || 20));
      const deadbug = Math.max(1, Math.floor(Number(deadbugSeconds) || 30));
      const stretch = Math.max(1, Math.floor(Number(stretchSeconds) || 20));
      Object.assign(this.state.settings, {plank, deadbug, stretch});
      this.save('計時設定');
    }

    updateRestSeconds(seconds) {
      if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 3599 || seconds === this.state.settings.rest) return;
      this.state.settings.rest = seconds;
      this.save('休息秒數');
    }

    // Habit cue
    updateCue(cue, custom = '') {
      this.state.cue = cue;
      this.state.custom = custom;
      this.save('日常提示');
    }

    getCueSentence() {
      const { cue, custom } = this.state;
      const trigger = cue === 'custom' ? (custom || '').trim() : cue;
      if (!trigger) return '填入你每天會做的一件事，建立習慣開關。';
      return `等我${trigger}，就做一小段訓練。`;
    }

    // Wishes management
    addWish({ name, target, kind = 'both', budget = '', url = '', note = '' }) {
      const id = 'wish-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
      const cleanTarget = Math.max(1, Math.floor(Number(target) || 180));
      const wish = {
        id,
        name: String(name || '').trim(),
        target: cleanTarget,
        kind: Object.hasOwn(ELIGIBLE_NAMES, kind) ? kind : 'both',
        budget: String(budget || '').trim(),
        url: String(url || '').trim(),
        note: String(note || '').trim(),
        archived: false
      };
      this.state.wishes.push(wish);
      if (!this.getActiveWish()) {
        this.state.activeId = wish.id;
      }
      this.save('購物願望');
      return wish;
    }

    updateWish(id, updates) {
      const wish = this.state.wishes.find(w => w.id === id);
      if (!wish) return null;
      if (typeof updates.name === 'string') wish.name = updates.name.trim();
      if (updates.target !== undefined) wish.target = Math.max(1, Math.floor(Number(updates.target) || 180));
      if (Object.hasOwn(ELIGIBLE_NAMES, updates.kind)) wish.kind = updates.kind;
      if (typeof updates.budget === 'string') wish.budget = updates.budget.trim();
      if (typeof updates.url === 'string') wish.url = updates.url.trim();
      if (typeof updates.note === 'string') wish.note = updates.note.trim();
      if (typeof updates.archived === 'boolean') wish.archived = updates.archived;
      this.save('購物願望');
      return wish;
    }

    reorderWish(index, direction) {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= this.state.wishes.length) return false;
      const temp = this.state.wishes[index];
      this.state.wishes[index] = this.state.wishes[targetIndex];
      this.state.wishes[targetIndex] = temp;
      this.save('購物願望');
      return true;
    }

    archiveWish(id) {
      const wish = this.state.wishes.find(w => w.id === id);
      if (!wish) return false;
      wish.archived = true;
      if (this.state.activeId === id) {
        const next = this.state.wishes.find(w => !w.archived);
        this.state.activeId = next ? next.id : null;
      }
      this.save('購物願望');
      return true;
    }

    restoreWish(id) {
      const wish = this.state.wishes.find(w => w.id === id);
      if (!wish) return false;
      wish.archived = false;
      if (!this.getActiveWish()) {
        this.state.activeId = wish.id;
      }
      this.save('購物願望');
      return true;
    }

    setActiveWish(id) {
      const wish = this.state.wishes.find(w => w.id === id && !w.archived);
      if (!wish) return false;
      this.state.activeId = id;
      this.save('購物願望');
      return true;
    }

    // Redemptions
    redeemWish(id) {
      const wish = this.state.wishes.find(w => w.id === id);
      if (!wish || wish.archived) return { success: false, reason: '找不到可兌換的願望' };
      if (!this.isUnlocked(wish)) return { success: false, reason: '目標尚未達成' };

      // Create snapshot with current fields
      const snapshot = {
        id: wish.id,
        name: wish.name,
        target: wish.target,
        kind: wish.kind,
        budget: wish.budget || '',
        url: wish.url || '',
        note: wish.note || '',
        date: new Date().toISOString()
      };

      this.state.history.push(snapshot);
      wish.archived = true;

      if (isSetKind(wish.kind)) {
        this.state.setBaseline = this.state.sets.length;
      } else {
        this.state.baseline = {...this.state.totals};
      }

      // Set next active wish if available
      const nextActive = this.state.wishes.find(w => !w.archived);
      this.state.activeId = nextActive ? nextActive.id : null;

      this.save('兌換願望');
      return { success: true, snapshot };
    }

    // Practice stats
    getStats(weeksBack = 0) {
      const { totals, days } = this.state;
      const setDays = new Set(this.state.sets.map(set => set.day));
      const completedDays = new Set(setDays);
      Object.keys(days).filter(key => days[key] > 0).forEach(key => completedDays.add(localDateKey(parseDateKey(key))));
      const completedDaysCount = completedDays.size;
      const plankTotal = totals.plank || 0;
      const deadbugTotal = totals.deadbug || 0;
      const stretchTotal = totals.stretch || 0;
      const combinedTotal = plankTotal + deadbugTotal + stretchTotal;

      // Last 7 days breakdown
      const now = new Date();
      const last7Days = [];
      let weekDoneCount = 0;
      for (let offset = 6; offset >= 0; offset--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset - weeksBack * 7);
        const key = localDateKey(d);
        // Also support potential legacy unpadded keys
        const legacyKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
        const seconds = (Number(days[key]) || 0) + (key !== legacyKey ? Number(days[legacyKey]) || 0 : 0);
        const done = seconds > 0 || setDays.has(key);
        if (done) weekDoneCount++;
        last7Days.push({
          date: d,
          dateKey: key,
          dayOfWeek: '日一二三四五六'[d.getDay()],
          dayOfMonth: d.getDate(),
          month: d.getMonth() + 1,
          seconds,
          done,
          isToday: weeksBack === 0 && offset === 0
        });
      }

      return {
        completedDaysCount,
        weekDoneCount,
        plankTotal,
        deadbugTotal,
        stretchTotal,
        combinedTotal,
        last7Days
      };
    }

    // JSON Export / Import
    exportJSON() {
      const payload = {
        exportedAt: new Date().toISOString(),
        appName: '核心日課｜訓練基地',
        appVersion: 2,
        data: this.state
      };
      return JSON.stringify(payload, null, 2);
    }

    validateImportData(rawJsonString) {
      try {
        const parsed = JSON.parse(rawJsonString);
        let dataToVerify = null;

        if (parsed && typeof parsed === 'object') {
          if (parsed.data && typeof parsed.data === 'object') {
            dataToVerify = parsed.data;
          } else if (parsed.version !== undefined || parsed.totals !== undefined || parsed.plankSeconds !== undefined) {
            dataToVerify = parsed;
          }
        }

        if (!dataToVerify || typeof dataToVerify !== 'object') {
          return { valid: false, error: '檔案格式不符：無法解析為有效的核心日課備份' };
        }

        // Test normalizer
        const normalized = normalizeMigratedData(dataToVerify);
        const wishCount = normalized.wishes.length;
        const historyCount = normalized.history.length;
        const daysCount = new Set([...Object.keys(normalized.days).map(key => localDateKey(parseDateKey(key))), ...normalized.sets.map(set => set.day)]).size;
        const plankTotal = normalized.totals.plank;
        const deadbugTotal = normalized.totals.deadbug;

        return {
          valid: true,
          normalized,
          summary: {
            wishCount,
            historyCount,
            daysCount,
            plankTotal,
            deadbugTotal,
            setCount: normalized.sets.length,
            combinedTotal: plankTotal + deadbugTotal + normalized.totals.stretch
          }
        };
      } catch (err) {
        return { valid: false, error: 'JSON 語法錯誤：' + (err.message || '無效的 JSON 內容') };
      }
    }

    applyImportData(normalizedData) {
      this.state = normalizedData;
      this.save('匯入資料');
      return true;
    }
  }

  // Export
  const AppModel = {
    STORAGE_KEY,
    EXERCISE_NAMES,
    ELIGIBLE_NAMES,
    SET_NAMES,
    isSetKind,
    isBodyweight,
    CUE_PRESETS,
    formatSeconds,
    formatClock,
    localDateKey,
    createDefaultState,
    normalizeMigratedData,
    ModelStore
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AppModel;
  }
  root.AppModel = AppModel;
})(typeof globalThis !== 'undefined' ? globalThis : this);
