/**
 * 核心日課｜訓練基地 - 主應用程式控制器 (App Controller)
 */
(function() {
  'use strict';

  // DOM Helpers
  const $ = id => document.getElementById(id);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  // Initialize Core Services
  const store = new AppModel.ModelStore();
  const sound = new SoundManager();

  const scene = new TrainingBaseScene($('base-scene'));

  let activePlan = 'plank';
  let sessionSets = 0;
  const sessionSetIds = new Set();
  let setFeedbackTimeout;
  let editingWishId = null;
  let confirmDialogCallback = null;

  // Capture interactions before specific handlers choose a more descriptive sound.
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const control = event.target.closest('button, summary, a[href], select, input[type="file"], input[type="checkbox"], input[type="radio"]');
    if (control && !control.matches(':disabled, [aria-disabled="true"]')) {
      sound.queueInteraction();
    }
  }, true);
  document.addEventListener('submit', () => sound.queueInteraction(), true);
  document.addEventListener('change', event => {
    if (event.target.matches('select, input:not([type="checkbox"]):not([type="radio"]), textarea')) {
      sound.queueInteraction();
    }
  }, true);

  // Initialize Practice Timer
  const timer = new PracticeTimer({
    onTick: handleTimerTick,
    onStateChange: handleTimerStateChange,
    onComplete: handlePracticeComplete
  });

  // Apply default plan
  timer.setPlan(activePlan, store.state.settings);

  /* ==========================================================================
     UI Renderers
     ========================================================================== */

  function renderStorageWarning() {
    const banner = $('storage-warning');
    if (!store.storageAvailable) {
      banner.hidden = false;
      banner.textContent = store.getStorageWarning();
    } else {
      banner.hidden = true;
      banner.textContent = '';
    }
  }

  function renderHabitCue() {
    $('cue-display').textContent = store.getCueSentence();
  }

  function formatWishAmount(wish, amount) {
    return AppModel.isSetKind(wish.kind) ? `${amount} 組` : AppModel.formatSeconds(amount);
  }

  function wishTrainingTitle(wish) {
    return AppModel.EXERCISE_NAMES[wish.kind] || AppModel.ELIGIBLE_NAMES[wish.kind] || AppModel.ELIGIBLE_NAMES.both;
  }

  function renderRewardPanel() {
    const wish = store.getActiveWish();
    renderHomeWishes(wish);
    const wishNameEl = $('reward-wish-name');
    const clockEl = $('reward-clock');
    const trainingTitleEl = $('reward-training-title');
    wishNameEl.hidden = !wish;
    clockEl.hidden = !wish;
    const detailEl = $('reward-detail-text');
    const linkEl = $('reward-product-link');
    const redeemBtn = $('btn-redeem');

    if (!wish) {
      trainingTitleEl.textContent = '尚未設定購物願望';
      wishNameEl.textContent = '';
      clockEl.textContent = '0:00 / 0:00';
      detailEl.textContent = '點擊右上選單 ≡ 到「願望清單」新增想買的東西。';
      linkEl.hidden = true;
      redeemBtn.hidden = true;
      updateSegmentedBar(0, 100);
      updateBatteries(0);
      return;
    }

    const earned = store.getEarnedProgress(wish);
    const target = wish.target;
    const remaining = Math.max(0, target - earned);
    const isUnlocked = earned >= target;

    trainingTitleEl.textContent = wishTrainingTitle(wish);
    wishNameEl.textContent = `達標獎賞：${wish.name}`;
    clockEl.textContent = AppModel.isSetKind(wish.kind)
      ? `${earned} / ${target} 組`
      : `${AppModel.formatClock(earned)} / ${AppModel.formatClock(target)}`;

    if (isUnlocked) {
      detailEl.textContent = `已累積 ${formatWishAmount(wish, earned)} · 🎉 目標已解鎖！`;
      detailEl.style.color = 'var(--yellow-400)';
      redeemBtn.hidden = false;
      redeemBtn.dataset.wishId = wish.id;
    } else {
      detailEl.textContent = `已累積 ${formatWishAmount(wish, earned)} · 還差 ${formatWishAmount(wish, remaining)}解鎖`;
      detailEl.style.color = 'var(--purple-200)';
      redeemBtn.hidden = true;
      redeemBtn.removeAttribute('data-wish-id');
    }

    if (wish.url && /^https?:\/\//i.test(wish.url)) {
      linkEl.hidden = false;
      linkEl.href = wish.url;
    } else {
      linkEl.hidden = true;
    }

    const ratio = Math.min(1, target > 0 ? (earned / target) : 0);
    updateSegmentedBar(earned, target);
    updateBatteries(ratio);
  }

  function renderHomeWishes(active) {
    const list = $('home-wishes');
    const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.wishId : null;
    const buttons = store.state.wishes.filter(wish => !wish.archived && wish.id !== active?.id).map(wish => {
      const earned = store.getEarnedProgress(wish);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'home-wish';
      button.dataset.wishId = wish.id;

      const title = document.createElement('strong');
      title.textContent = wishTrainingTitle(wish);
      const name = document.createElement('span');
      name.className = 'reward-subtitle';
      name.textContent = `達標獎賞：${wish.name}`;
      const progress = document.createElement('span');
      progress.className = 'reward-accumulation';
      progress.textContent = earned >= wish.target
        ? '已解鎖'
        : `${formatWishAmount(wish, earned)} / ${formatWishAmount(wish, wish.target)}`;
      button.append(title, progress, name);
      button.addEventListener('click', () => {
        store.setActiveWish(wish.id);
        renderRewardPanel();
        renderWishesTab();
        renderStorageWarning();
        $('reward-training-title').focus({preventScroll: true});
      });
      return button;
    });
    list.replaceChildren(...buttons);
    list.hidden = buttons.length === 0;
    if (focusedId) buttons.find(button => button.dataset.wishId === focusedId)?.focus({preventScroll: true});
  }

  function updateSegmentedBar(current, target) {
    const track = $('segmented-bar');
    const segments = Array.from(track.querySelectorAll('.progress-segment'));
    const totalSegments = segments.length;
    const ratio = Math.min(1, target > 0 ? (current / target) : 0);
    const activeCount = Math.round(ratio * totalSegments);

    track.setAttribute('aria-valuenow', Math.round(ratio * 100));

    segments.forEach((seg, idx) => {
      seg.classList.toggle('filled', idx < activeCount);
    });
  }

  function updateBatteries(ratio) {
    const b1 = $('bat-1');
    const b2 = $('bat-2');
    const b3 = $('bat-3');
    if (!b1 || !b2 || !b3) return;

    b1.style.height = `${Math.min(100, Math.max(10, ratio >= 0.33 ? 100 : ratio * 300))}%`;
    b2.style.height = `${Math.min(100, Math.max(10, ratio >= 0.66 ? 100 : (ratio > 0.33 ? (ratio - 0.33) * 300 : 0)))}%`;
    b3.style.height = `${Math.min(100, Math.max(10, ratio >= 1.0 ? 100 : (ratio > 0.66 ? (ratio - 0.66) * 300 : 0)))}%`;
  }

  function renderPlayerControls() {
    const setName = AppModel.SET_NAMES[activePlan];
    const timedSet = activePlan === 'glutebridge';
    const isSet = Boolean(setName) && !timedSet;
    $('main-start').hidden = isSet;
    $('set-form').hidden = !isSet;
    $('scene-hud-label').hidden = !isSet && !timedSet;
    $('scene-hud-label').textContent = timedSet ? `本次 ${sessionSets} / ${store.state.setDefaults.glutebridge?.groups ?? 3} 組` : '本次完成';
    $('scene-energy-fill').parentElement.hidden = isSet;

    if (isSet) {
      $('btn-finish-early').hidden = true;
      $('telemetry-phase').textContent = setName;
      $('telemetry-hint').textContent = '做完一組後，填入實際次數並記錄。';
      scene.setState({move: activePlan, mode: 'ready', clockText: `${sessionSets} / ${store.state.setDefaults[activePlan]?.groups ?? 3} 組`, progressRatio: 0});
      return;
    }
    const info = timer.getInfo();
    const startBtn = $('main-start');
    const finishBtn = $('btn-finish-early');
    const startLabel = $('start-label');
    finishBtn.textContent = timedSet ? '取消本組' : '結束並記錄';

    // Update Primary Start Button
    startBtn.className = `btn-primary mode-${info.mode}`;
    if (info.mode === 'ready') {
      startLabel.textContent = '開始練習';
      startBtn.querySelector('span[aria-hidden="true"]').textContent = '▶';
      finishBtn.hidden = true;
    } else if (info.mode === 'running') {
      startLabel.textContent = '暫停';
      startBtn.querySelector('span[aria-hidden="true"]').textContent = '⏸';
      finishBtn.hidden = false;
    } else if (info.mode === 'paused') {
      startLabel.textContent = '繼續練習';
      startBtn.querySelector('span[aria-hidden="true"]').textContent = '▶';
      finishBtn.hidden = false;
    } else if (info.mode === 'done') {
      startLabel.textContent = '再練一次';
      startBtn.querySelector('span[aria-hidden="true"]').textContent = '↺';
      finishBtn.hidden = true;
    }

    // Telemetry text
    const phaseEl = $('telemetry-phase');
    const hintEl = $('telemetry-hint');

    if (info.mode === 'ready') {
      phaseEl.textContent = info.totalSegments > 1 ? `準備（共 ${info.totalSegments} 段）` : '準備開始';
      hintEl.textContent = info.currentMoveCue;
    } else if (info.mode === 'done') {
      phaseEl.textContent = '練習完成！';
      hintEl.textContent = '做完這一小步，就可以收起墊子了。';
    } else {
      phaseEl.textContent = info.totalSegments > 1 ? `第 ${info.segIndex} / ${info.totalSegments} 段：${info.currentMoveName}` : info.currentMoveName;
      hintEl.textContent = info.nextMoveName ? `接下來：${info.nextMoveName} · ${info.currentMoveCue}` : info.currentMoveCue;
    }

    if (timedSet) {
      if (info.mode === 'ready') startLabel.textContent = '開始一組';
      if (info.mode === 'done') startLabel.textContent = '開始下一組';
    }

    // Disable Action Cards while running or paused
    const inProgress = info.mode === 'running' || info.mode === 'paused';
    $$('[data-plan], [data-category]').forEach(btn => {
      btn.disabled = inProgress;
    });

    // Update scene state
    scene.setState({
      move: info.currentMoveKey,
      mode: info.mode,
      clockText: AppModel.formatClock(info.segRemaining),
      progressRatio: info.progressRatio
    });
  }

  function handleTimerTick(info) {
    renderPlayerControls();
  }

  function handleTimerStateChange(mode) {
    if (mode === 'running') {
      sound.playStart();
    } else if (mode === 'paused') {
      sound.playPause();
    } else if (mode === 'done') {
      sound.playVictory();
    }
    renderPlayerControls();
  }

  function handlePracticeComplete({ plan, moveKey, seconds, completedFull }) {
    if (plan === 'glutebridge') {
      if (completedFull) showRecordedSet(store.recordSet(plan, null, null, seconds), AppModel.formatSeconds(seconds));
      return;
    }
    scene.flash();
    const result = store.recordPractice(plan, seconds);
    renderStorageWarning();
    renderRewardPanel();
    renderPracticeLog();

    // Show feedback toast
    const feedback = $('practice-feedback');
    feedback.hidden = false;

    const actionText = AppModel.EXERCISE_NAMES[plan] || (plan.startsWith('routine') ? '入門核心練習' : '核心練習');
    feedback.textContent = `${actionText} +${seconds} 秒，已記入今天！`;

    setTimeout(() => {
      feedback.hidden = true;
    }, 4500);
  }

  /* ==========================================================================
     Drawer Tabs & Section Renderers
     ========================================================================== */

  function renderCueTab() {
    const select = $('select-cue');
    const customWrap = $('cue-custom-wrap');
    const customInput = $('input-custom-cue');
    const preview = $('cue-preview');

    const isPreset = AppModel.CUE_PRESETS.includes(store.state.cue);
    select.value = isPreset ? store.state.cue : 'custom';
    customWrap.hidden = isPreset;
    customInput.value = store.state.custom || (isPreset ? '' : store.state.cue);
    preview.textContent = store.getCueSentence();
  }

  function fillSetDefaultsForm() {
    const exercise = $('set-default-exercise').value;
    const defaults = store.state.setDefaults[exercise];
    const bodyweight = AppModel.isBodyweight(exercise);
    $('set-default-weight-field').hidden = bodyweight;
    $('set-default-weight').disabled = bodyweight;
    $('set-default-weight').value = defaults?.weight ?? '';
    const timedSet = exercise === 'glutebridge';
    $('set-default-reps-field').hidden = timedSet;
    $('set-default-reps').disabled = timedSet;
    $('set-default-reps').value = defaults?.reps ?? '';
    $('set-default-seconds-field').hidden = !timedSet;
    $('set-default-seconds').disabled = !timedSet;
    $('set-default-seconds').value = defaults?.seconds ?? 30;
    $('set-default-groups').value = defaults?.groups ?? 3;
    $('set-default-status').textContent = '';
  }

  function fillSetPractice(exercise) {
    const previous = store.state.sets.findLast(set => set.exercise === exercise);
    const defaults = store.state.setDefaults[exercise];
    const bodyweight = AppModel.isBodyweight(exercise);
    $('set-weight-field').hidden = bodyweight;
    $('set-weight').disabled = bodyweight;
    $('set-weight').value = defaults?.weight ?? previous?.weight ?? '';
    $('set-reps').value = defaults?.reps ?? previous?.reps ?? '';
  }

  $('set-default-exercise').addEventListener('change', fillSetDefaultsForm);
  $('form-set-defaults').addEventListener('submit', event => {
    event.preventDefault();
    const exercise = $('set-default-exercise').value;
    const defaults = {
      weight: AppModel.isBodyweight(exercise) || !$('set-default-weight').value ? null : $('set-default-weight').valueAsNumber,
      reps: !$('set-default-reps').disabled && $('set-default-reps').value ? $('set-default-reps').valueAsNumber : null,
      ...(exercise === 'glutebridge' ? {seconds: $('set-default-seconds').valueAsNumber} : {}),
      groups: $('set-default-groups').valueAsNumber
    };
    if (!store.updateSetDefaults(exercise, defaults)) return;
    if (activePlan === exercise) {
      if (exercise === 'glutebridge') configureBridgeTimer();
      else fillSetPractice(exercise);
      renderPlayerControls();
    }
    renderStorageWarning();
    $('set-default-status').textContent = $('storage-warning').hidden ? '記組設定已儲存。' : '目前無法寫入瀏覽器紀錄。';
  });

  function renderTimerTab() {
    fillSetDefaultsForm();
    const { plank, deadbug, stretch } = store.state.settings;
    $('timer-stretch-sec').value = stretch;
    $('timer-plank-min').value = Math.floor(plank / 60);
    $('timer-plank-sec').value = plank % 60;
    $('timer-deadbug-min').value = Math.floor(deadbug / 60);
    $('timer-deadbug-sec').value = deadbug % 60;
  }

  function renderWishesTab() {
    const listContainer = $('wishes-list');
    listContainer.innerHTML = '';

    if (!store.state.wishes.length) {
      listContainer.innerHTML = '<div style="text-align: center; color: var(--purple-200); padding: 14px;">清單目前是空的，快新增一個願望吧！</div>';
      return;
    }

    store.state.wishes.forEach((wish, idx) => {
      const card = document.createElement('article');
      const isActiveHome = wish.id === store.state.activeId && !wish.archived;
      const earned = store.getEarnedProgress(wish);
      const remaining = Math.max(0, wish.target - earned);
      const isUnlocked = earned >= wish.target;

      card.className = `wish-card ${isActiveHome ? 'active-home' : ''} ${wish.archived ? 'archived' : ''}`;

      const stateBadge = wish.archived
        ? '<span class="wish-card-badge">已封存</span>'
        : (isActiveHome ? '<span class="wish-card-badge badge-active">首頁顯示中</span>' : (isUnlocked ? '<span class="wish-card-badge" style="background-color: var(--yellow-400); color: var(--navy-800);">已解鎖</span>' : ''));

      card.innerHTML = `
        <div class="wish-card-title-row">
          <div class="wish-card-name">${escapeHtml(wish.name)}</div>
          <div>${stateBadge}</div>
        </div>
        <div class="wish-card-meta">
          ${AppModel.ELIGIBLE_NAMES[wish.kind] || '棒式＋死蟲式'} · 目標 ${formatWishAmount(wish, wish.target)} · 已累積 ${formatWishAmount(wish, earned)}
          ${remaining > 0 ? `· 還差 ${formatWishAmount(wish, remaining)}` : ''}
          ${wish.budget ? `· 預算 ${escapeHtml(wish.budget)}` : ''}
        </div>
        ${wish.note ? `<div style="font-size: 12px; color: var(--purple-200);">備註：${escapeHtml(wish.note)}</div>` : ''}
        <div class="wish-card-actions">
          ${!wish.archived && !isActiveHome ? `<button type="button" class="btn-tiny" data-action="set-home" data-id="${escapeHtml(wish.id)}">設為首頁</button>` : ''}
          <button type="button" class="btn-tiny" data-action="edit" data-id="${escapeHtml(wish.id)}">編輯</button>
          <button type="button" class="btn-tiny" data-action="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>▲ 上移</button>
          <button type="button" class="btn-tiny" data-action="down" data-idx="${idx}" ${idx === store.state.wishes.length - 1 ? 'disabled' : ''}>▼ 下移</button>
          <button type="button" class="btn-tiny" data-action="${wish.archived ? 'restore' : 'archive'}" data-id="${escapeHtml(wish.id)}">${wish.archived ? '還原' : '封存'}</button>
          ${/^https?:\/\//i.test(wish.url) ? `<a href="${escapeHtml(wish.url)}" target="_blank" rel="noopener noreferrer" class="btn-tiny" style="text-decoration: none;">查看連結</a>` : ''}
        </div>
      `;

      listContainer.appendChild(card);
    });
  }

  let selectedLogDay = null;
  let logWeeksBack = 0;

  function renderPracticeLog() {
    const stats = store.getStats();
    $('stat-days').textContent = `${stats.completedDaysCount} 天`;
    $('stat-week').textContent = `${stats.weekDoneCount} 天`;
    $('stat-combined').textContent = AppModel.formatSeconds(stats.combinedTotal);
    $('stat-sets').textContent = `${store.state.sets.length} 組`;
    $('timed-log-totals').textContent = `棒式 ${AppModel.formatSeconds(stats.plankTotal)} · 死蟲式 ${AppModel.formatSeconds(stats.deadbugTotal)} · 伸展 ${AppModel.formatSeconds(stats.stretchTotal)}`;

    const totals = {curl: 0, raise: 0, squat: 0, pushup: 0, glutebridge: 0};
    for (const set of store.state.sets) totals[set.exercise]++;
    $('set-log-totals').textContent = `彎舉 ${totals.curl} 組 · 側平舉 ${totals.raise} 組 · 深蹲 ${totals.squat} 組 · 伏地挺身 ${totals.pushup} 組 · 臀橋 ${totals.glutebridge} 組`;

    const today = stats.last7Days.at(-1);
    const selected = selectedLogDay ? getLogDay(selectedLogDay) : today;
    $('log-date').max = today.dateKey;
    selectedLogDay = selected.dateKey;
    const week = logWeeksBack ? store.getStats(logWeeksBack).last7Days : stats.last7Days;
    const first = week[0];
    const last = week.at(-1);
    $('log-week-range').textContent = `${first.month}/${first.dayOfMonth} – ${last.month}/${last.dayOfMonth}`;
    $('log-newer').disabled = logWeeksBack === 0;
    const buttons = week.map(day => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `day-cell ${day.isToday ? 'is-today' : ''} ${day.done ? 'done' : ''}`;
      cell.innerHTML = `<span class="day-weekday">${day.dayOfWeek}</span><span class="day-check">${day.dayOfMonth}</span><span aria-hidden="true">${day.done ? '✓' : '·'}</span>`;
      cell.setAttribute('aria-label', `${day.month}月${day.dayOfMonth}日，${day.done ? '已練習' : '未練習'}`);
      cell.setAttribute('aria-pressed', String(day.dateKey === selectedLogDay));
      cell.addEventListener('click', () => {
        selectedLogDay = day.dateKey;
        buttons.forEach(button => button.setAttribute('aria-pressed', String(button === cell)));
        renderDayLog(day);
      });
      return cell;
    });
    $('days-strip').replaceChildren(...buttons);
    renderDayLog(selected);
  }

  function getLogDay(dateKey) {
    const [, month, dayOfMonth] = dateKey.split('-').map(Number);
    const legacyKey = `${dateKey.slice(0, 4)}-${month}-${dayOfMonth}`;
    const days = store.state.days;
    const seconds = (Number(days[dateKey]) || 0) + (dateKey !== legacyKey ? Number(days[legacyKey]) || 0 : 0);
    return {dateKey, month, dayOfMonth, seconds};
  }

  function browseLogWeeks(direction) {
    const next = Math.max(0, logWeeksBack + direction);
    if (next === logWeeksBack) return;
    logWeeksBack = next;
    selectedLogDay = store.getStats(next).last7Days.at(-1).dateKey;
    renderPracticeLog();
  }

  $('log-older').addEventListener('click', () => browseLogWeeks(1));
  $('log-newer').addEventListener('click', () => browseLogWeeks(-1));
  let calendarTouch;
  $('days-strip').addEventListener('touchstart', event => {
    calendarTouch = event.touches.length === 1 ? event.touches[0] : null;
  }, {passive: true});
  $('days-strip').addEventListener('touchcancel', () => { calendarTouch = null; });
  $('days-strip').addEventListener('touchend', event => {
    if (!calendarTouch) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - calendarTouch.clientX;
    const dy = touch.clientY - calendarTouch.clientY;
    calendarTouch = null;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    event.preventDefault();
    browseLogWeeks(dx > 0 ? 1 : -1);
  });

  $('log-date').addEventListener('change', event => {
    if (!event.target.value || !event.target.validity.valid) return;
    selectedLogDay = event.target.value;
    const today = store.getStats().last7Days.at(-1).dateKey;
    logWeeksBack = Math.floor((Date.parse(today) - Date.parse(selectedLogDay)) / 604800000);
    renderPracticeLog();
  });

  function renderDayLog(day) {
    $('log-date').value = day.dateKey;
    $('day-log-title').textContent = `${day.month} 月 ${day.dayOfMonth} 日練習明細`;
    const sessions = store.state.timedSessions.filter(entry => entry.day === day.dateKey);
    const timedRows = sessions.map(entry => ({
      label: `${AppModel.EXERCISE_NAMES[entry.exercise] || '核心練習'} · ${AppModel.formatSeconds(entry.seconds)}`,
      remove: () => store.deleteTimedSession(entry)
    }));
    const recorded = sessions.reduce((sum, entry) => sum + entry.seconds, 0);
    if (day.seconds > recorded) {
      timedRows.unshift({label: `舊紀錄 · ${AppModel.formatSeconds(day.seconds - recorded)}（未記錄動作）`});
    }
    const setRows = store.state.sets.filter(set => set.day === day.dateKey).map(set => ({
      label: `${AppModel.SET_NAMES[set.exercise]} · ${set.seconds ? AppModel.formatSeconds(set.seconds) : `${set.reps} 下`}${set.weight === null ? '' : ` · 單手 ${set.weight} kg`}`,
      remove: () => {
        if (!store.deleteSet(set)) return false;
        if (sessionSetIds.delete(set.id)) {
          sessionSets--;
          renderPlayerControls();
        }
        return true;
      }
    }));
    for (const [id, rows] of [['day-timed', timedRows], ['day-sets', setRows]]) {
      const items = (rows.length ? rows : [{label:'當天沒有紀錄'}]).map(({label, remove}) => {
        const item = document.createElement('li');
        const text = document.createElement('span');
        text.textContent = label;
        item.append(text);
        if (remove) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'delete-practice';
          button.textContent = '刪除';
          button.setAttribute('aria-label', `刪除 ${label}`);
          button.addEventListener('click', () => {
            showConfirmDialog('刪除練習紀錄', `確定刪除「${label}」？累計與願望進度會重新計算。`, () => {
              if (!remove()) {
                $('day-log-status').textContent = '這筆記錄已變更，請重新選擇。';
                return;
              }
              renderStorageWarning();
              renderPracticeLog();
              renderRewardPanel();
              renderWishesTab();
              $('day-log-status').textContent = store.storageAvailable ? '已刪除練習紀錄。' : '本機無法保存這次刪除。';
              $('day-log-title').focus();
            });
          });
          item.append(button);
        }
        return item;
      });
      $(id).replaceChildren(...items);
    }
  }

  function renderHistoryTab() {
    const container = $('history-list');
    container.innerHTML = '';

    if (!store.state.history.length) {
      container.innerHTML = '<div style="text-align: center; color: var(--purple-200); padding: 16px;">尚無兌換紀錄。達成目標後即可點擊「標記已兌換」留下光榮紀錄！</div>';
      return;
    }

    // Newest redemptions first
    const reversed = [...store.state.history].reverse();
    reversed.forEach(item => {
      const div = document.createElement('div');
      div.className = 'history-item';
      const dateStr = item.date ? new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.date)) : '舊版未記錄日期';

      div.innerHTML = `
        <div class="history-name">🎁 ${escapeHtml(item.name)}</div>
        <div class="history-details">
          目標：${formatWishAmount(item, item.target)} · 計入動作：${AppModel.ELIGIBLE_NAMES[item.kind] || '棒式＋死蟲式'}
          ${item.budget ? `· 預算：${escapeHtml(item.budget)}` : ''}
        </div>
        <div style="font-size: 11px; color: var(--yellow-400);">兌換時間：${dateStr}</div>
      `;
      container.appendChild(div);
    });
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ==========================================================================
     Event Listeners & User Interactions
     ========================================================================== */

  // Sound Toggle Button
  const music = $('background-music');
  const musicButton = $('btn-music');

  function renderMusicState() {
    const playing = !music.paused;
    musicButton.setAttribute('aria-pressed', String(playing));
    musicButton.classList.toggle('active', playing);
    document.querySelector('.scene-stage').classList.toggle('music-playing', playing);
  }

  let waitingForMusicGesture = true;

  async function playBackgroundMusic(automatic = false) {
    $('music-status').textContent = '';
    try {
      await music.play();
      waitingForMusicGesture = false;
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (automatic && error.name === 'NotAllowedError') return;
      waitingForMusicGesture = false;
      $('music-status').textContent = '目前無法播放背景音樂。';
    }
    renderMusicState();
  }

  music.addEventListener('play', renderMusicState);
  music.addEventListener('pause', renderMusicState);
  musicButton.addEventListener('click', () => {
    waitingForMusicGesture = false;
    if (music.paused) playBackgroundMusic();
    else music.pause();
  });

  document.addEventListener('click', event => {
    if (!waitingForMusicGesture || !event.isTrusted || musicButton.contains(event.target)) return;
    waitingForMusicGesture = false;
    if (music.paused) playBackgroundMusic();
  }, true);
  playBackgroundMusic(true);

  function configureBridgeTimer() {
    timer.setPlan('glutebridge', {glutebridge: store.state.setDefaults.glutebridge?.seconds});
  }

  function showExerciseCategory(category) {
    $$('[data-category]').forEach(button => button.setAttribute('aria-pressed', button.dataset.category === category));
    $$('[data-exercise-group]').forEach(group => { group.hidden = group.dataset.exerciseGroup !== category; });
  }

  $$('[data-category]').forEach(button => {
    button.addEventListener('click', () => showExerciseCategory(button.dataset.category));
  });

  // Action Cards Switching
  function switchActionPlan(planKey, playSound = false) {
    if (timer.mode === 'running' || timer.mode === 'paused') return;
    activePlan = planKey;
    sessionSets = 0;
    sessionSetIds.clear();
    store.rememberAction(planKey);
    renderStorageWarning();
    $('selected-exercise').textContent = AppModel.SET_NAMES[planKey] || AppModel.EXERCISE_NAMES[planKey];

    $$('.action-card').forEach(btn => {
      const match = btn.dataset.plan === planKey;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-pressed', match);
    });


    const selectedGroup = $$('.action-card').find(button => button.dataset.plan === planKey)?.closest('[data-exercise-group]');
    if (selectedGroup) showExerciseCategory(selectedGroup.dataset.exerciseGroup);

    if (planKey === 'glutebridge') {
      configureBridgeTimer();
    } else if (AppModel.SET_NAMES[planKey]) {
      fillSetPractice(planKey);
    } else {
      timer.setPlan(planKey, store.state.settings);
    }
    if (playSound) sound.playActionSelect();
    renderPlayerControls();
  }

  $$('.action-card').forEach(button => {
    button.addEventListener('click', () => {
      if (timer.mode === 'running' || timer.mode === 'paused') return;
      switchActionPlan(button.dataset.plan, true);
    });
  });

  $('set-form').addEventListener('submit', event => {
    event.preventDefault();
    const reps = $('set-reps').valueAsNumber;
    const weight = AppModel.isBodyweight(activePlan) ? null : $('set-weight').valueAsNumber;
    if (activePlan === 'glutebridge') return;
    if (showRecordedSet(store.recordSet(activePlan, reps, weight), `${reps} 下`)) sound.playVictory();
  });

  function showRecordedSet(set, detail) {
    if (!set) return false;
    sessionSets++;
    sessionSetIds.add(set.id);
    scene.flash();
    renderStorageWarning();
    renderPlayerControls();
    renderPracticeLog();
    renderRewardPanel();
    renderWishesTab();
    const feedback = $('practice-feedback');
    feedback.hidden = false;
    feedback.textContent = `${AppModel.SET_NAMES[set.exercise]} +1 組 · ${detail}`;
    clearTimeout(setFeedbackTimeout);
    setFeedbackTimeout = setTimeout(() => { feedback.hidden = true; }, 4500);
    return true;
  }


  // Primary Start / Pause / Resume Button
  $('main-start').addEventListener('click', () => {
    if (timer.mode === 'ready' || timer.mode === 'done') {
      if (activePlan === 'glutebridge') configureBridgeTimer();
      timer.start();
    } else if (timer.mode === 'running') {
      timer.pause();
    } else if (timer.mode === 'paused') {
      timer.resume();
    }
  });

  // Early Finish Button
  $('btn-finish-early').addEventListener('click', () => {
    const res = timer.finishEarly();
    if (!res || activePlan === 'glutebridge') {
      const feedback = $('practice-feedback');
      feedback.hidden = false;
      feedback.textContent = activePlan === 'glutebridge' ? '已取消本組。' : '本次未滿 1 秒，未列入打卡。';
      setTimeout(() => { feedback.hidden = true; }, 3000);
    }
    renderPlayerControls();
  });

  // Redeem Button & Modal Confirmation
  $('btn-redeem').addEventListener('click', () => {
    const wishId = $('btn-redeem').dataset.wishId;
    const wish = store.state.wishes.find(item => item.id === wishId);
    if (!wish) return;

    showConfirmDialog(
      '確認兌換心願',
      AppModel.isSetKind(wish.kind)
        ? '兌換後，組數願望會從下一輪重新累積。核心時間進度會保留。確定標記已兌換？'
        : '兌換後，核心時間願望會從下一輪重新累積。組數進度會保留。確定標記已兌換？',
      () => {
        const result = store.redeemWish(wishId);
        if (result.success) {
          sound.playVictory();
          renderStorageWarning();
          renderRewardPanel();
          renderWishesTab();
          renderHistoryTab();
          const feedback = $('practice-feedback');
          feedback.hidden = false;
          feedback.textContent = `🎉 已成功兌換「${result.snapshot.name}」！下一輪練習開始！`;
          setTimeout(() => { feedback.hidden = true; }, 5000);
        }
      }
    );
  });

  // Drawer Opening & Closing
  function openDrawer(tabId = 'tab-cue') {
    document.documentElement.classList.add('drawer-open');
    $('main-drawer').classList.add('open');
    $('main-drawer').setAttribute('aria-hidden', 'false');
    $('btn-menu').setAttribute('aria-expanded', 'true');
    switchDrawerTab(tabId);
  }

  function closeDrawer() {
    document.documentElement.classList.remove('drawer-open');
    $('main-drawer').classList.remove('open');
    $('main-drawer').setAttribute('aria-hidden', 'true');
    $('btn-menu').setAttribute('aria-expanded', 'false');
    $('btn-menu').focus();
  }

  $('btn-menu').addEventListener('click', () => openDrawer());
  $('btn-close-drawer').addEventListener('click', closeDrawer);
  $('main-drawer').addEventListener('click', e => {
    if (e.target === $('main-drawer')) {
      sound.queueInteraction();
      closeDrawer();
    }
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('main-drawer').classList.contains('open')) {
      sound.queueInteraction();
      closeDrawer();
    }
  });

  // Drawer Tabs Switching
  function switchDrawerTab(tabId) {
    document.querySelector('.drawer-body').scrollTop = 0;
    $$('.tab-btn').forEach(btn => {
      const active = btn.getAttribute('aria-controls') === tabId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active);
    });

    $$('.tab-content').forEach(section => {
      const active = section.id === tabId;
      section.classList.toggle('active', active);
    });

    if (tabId === 'tab-cue') renderCueTab();
    else if (tabId === 'tab-timer') renderTimerTab();
    else if (tabId === 'tab-wishes') renderWishesTab();
    else if (tabId === 'tab-history') renderHistoryTab();
  }

  $$('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      switchDrawerTab(btn.getAttribute('aria-controls'));
    });
  });

  // Habit Cue Form
  $('select-cue').addEventListener('change', () => {
    const isCustom = $('select-cue').value === 'custom';
    $('cue-custom-wrap').hidden = !isCustom;
    if (isCustom) $('input-custom-cue').focus();
    updateCuePreview();
  });

  $('input-custom-cue').addEventListener('input', updateCuePreview);

  function updateCuePreview() {
    const val = $('select-cue').value;
    const custom = $('input-custom-cue').value.trim();
    const trigger = val === 'custom' ? custom : val;
    $('cue-preview').textContent = trigger ? `等我${trigger}，就做一小段核心練習。` : '填入你每天會做的一件事。';
  }

  $('form-cue').addEventListener('submit', e => {
    e.preventDefault();
    const cueVal = $('select-cue').value;
    const customVal = $('input-custom-cue').value.trim();
    store.updateCue(cueVal, customVal);
    renderStorageWarning();
    renderHabitCue();
    closeDrawer();
  });

  // Timer Form
  $('form-timer').addEventListener('submit', e => {
    e.preventDefault();
    const plankMin = Number($('timer-plank-min').value) || 0;
    const plankSec = Number($('timer-plank-sec').value) || 0;
    const deadbugMin = Number($('timer-deadbug-min').value) || 0;
    const deadbugSec = Number($('timer-deadbug-sec').value) || 0;

    const plankTotal = plankMin * 60 + plankSec;
    const deadbugTotal = deadbugMin * 60 + deadbugSec;

    const statusEl = $('timer-save-status');
    if (plankTotal < 1 || deadbugTotal < 1) {
      statusEl.style.color = 'var(--red-400)';
      statusEl.textContent = '每種動作預設時間至少需 1 秒。';
      return;
    }

    store.updateSettings(plankTotal, deadbugTotal, $('timer-stretch-sec').valueAsNumber);
    renderStorageWarning();

    // If timer is on ready, refresh duration
    if (timer.mode === 'ready') {
      if (!AppModel.SET_NAMES[activePlan]) timer.setPlan(activePlan, store.state.settings);
      renderPlayerControls();
    }

    statusEl.style.color = 'var(--mint-400)';
    statusEl.textContent = '計時設定已儲存！將自下一段練習生效。';
    setTimeout(() => { statusEl.textContent = ''; }, 3000);
  });

  function syncWishTargetFields() {
    const isSet = AppModel.isSetKind($('wish-kind').value);
    $('wish-time-fields').hidden = isSet;
    $('wish-target-min').disabled = isSet;
    $('wish-target-sec').disabled = isSet;
    $('wish-set-field').hidden = !isSet;
    $('wish-target-sets').disabled = !isSet;
  }

  $('wish-kind').addEventListener('change', syncWishTargetFields);

  // Wish Form (Add / Edit)
  $('form-wish').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('wish-name').value.trim();
    const targetMin = Number($('wish-target-min').value) || 0;
    const targetSec = Number($('wish-target-sec').value) || 0;
    const kind = $('wish-kind').value;
    const target = AppModel.isSetKind(kind) ? $('wish-target-sets').valueAsNumber : targetMin * 60 + targetSec;
    const budget = $('wish-budget').value.trim();
    const url = $('wish-url').value.trim();
    const note = $('wish-note').value.trim();
    const statusEl = $('wish-form-status');

    if (!name || !Number.isInteger(target) || target < 1) {
      statusEl.style.color = 'var(--red-400)';
      statusEl.textContent = '請填商品名稱，並設定至少 1 秒或 1 組的目標。';
      return;
    }

    if (url && !/^https?:\/\//i.test(url)) {
      statusEl.style.color = 'var(--red-400)';
      statusEl.textContent = '購物連結需以 http:// 或 https:// 開頭。';
      return;
    }

    if (editingWishId) {
      store.updateWish(editingWishId, { name, target, kind, budget, url, note });
      editingWishId = null;
      $('form-wish-title').textContent = '新增購物願望';
      $('btn-cancel-wish-edit').hidden = true;
      statusEl.textContent = '願望已更新！';
    } else {
      store.addWish({ name, target, kind, budget, url, note });
      statusEl.textContent = '願望已新增！';
    }

    $('form-wish').reset();
    $('wish-target-min').value = 3;
    $('wish-target-sec').value = 0;
    $('wish-target-sets').value = 20;
    $('wish-kind').value = 'both';
    syncWishTargetFields();

    renderStorageWarning();
    renderRewardPanel();
    renderWishesTab();
    setTimeout(() => { statusEl.textContent = ''; }, 3000);
  });

  $('btn-cancel-wish-edit').addEventListener('click', () => {
    editingWishId = null;
    $('form-wish').reset();
    $('wish-target-min').value = 3;
    $('wish-target-sec').value = 0;
    $('wish-target-sets').value = 20;
    $('wish-kind').value = 'both';
    syncWishTargetFields();
    $('form-wish-title').textContent = '新增購物願望';
    $('btn-cancel-wish-edit').hidden = true;
    $('wish-form-status').textContent = '';
  });

  // Wishes List Action Buttons Delegator
  $('wishes-list').addEventListener('click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const idx = Number(btn.dataset.idx);

    if (action === 'set-home') {
      store.setActiveWish(id);
      renderStorageWarning();
      renderRewardPanel();
      renderWishesTab();
    } else if (action === 'edit') {
      const wish = store.state.wishes.find(w => w.id === id);
      if (wish) {
        editingWishId = wish.id;
        $('form-wish-title').textContent = '編輯願望';
        $('wish-name').value = wish.name;
        const isSet = AppModel.isSetKind(wish.kind);
        $('wish-target-min').value = isSet ? 3 : Math.floor(wish.target / 60);
        $('wish-target-sec').value = isSet ? 0 : wish.target % 60;
        $('wish-target-sets').value = isSet ? wish.target : 20;
        $('wish-kind').value = wish.kind;
        syncWishTargetFields();
        $('wish-budget').value = wish.budget || '';
        $('wish-url').value = wish.url || '';
        $('wish-note').value = wish.note || '';
        $('btn-cancel-wish-edit').hidden = false;
        $('wish-name').focus();
      }
    } else if (action === 'up') {
      store.reorderWish(idx, -1);
      renderWishesTab();
      renderRewardPanel();
    } else if (action === 'down') {
      store.reorderWish(idx, 1);
      renderWishesTab();
      renderRewardPanel();
    } else if (action === 'archive') {
      store.archiveWish(id);
      renderStorageWarning();
      renderRewardPanel();
      renderWishesTab();
    } else if (action === 'restore') {
      store.restoreWish(id);
      renderStorageWarning();
      renderRewardPanel();
      renderWishesTab();
    }
  });

  // JSON Export
  $('btn-export-json').addEventListener('click', () => {
    const jsonStr = store.exportJSON();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const today = AppModel.localDateKey();
    a.href = url;
    a.download = `core-habit-training-base-${today}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  // JSON Import
  $('input-import-json').addEventListener('change', e => {
    const file = e.target.files[0];
    const errorEl = $('import-error-msg');
    errorEl.hidden = true;
    errorEl.textContent = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = evt => {
      const content = evt.target.result;
      const check = store.validateImportData(content);

      if (!check.valid) {
        errorEl.hidden = false;
        errorEl.textContent = check.error;
        e.target.value = '';
        return;
      }

      // Show summary and confirm dialog
      const { wishCount, historyCount, daysCount, plankTotal, deadbugTotal, setCount } = check.summary;
      const message = `檔案驗證通過！\n` +
        `• 願望項目：${wishCount} 個\n` +
        `• 兌換歷史：${historyCount} 筆\n` +
        `• 完成打卡天數：${daysCount} 天 · 記組訓練：${setCount} 組\n` +
        `• 棒式累計：${AppModel.formatSeconds(plankTotal)} / 死蟲式累計：${AppModel.formatSeconds(deadbugTotal)}\n\n` +
        `匯入將會覆蓋本機目前的全部紀錄與願望設定。是否確認匯入？`;

      showConfirmDialog('確認匯入備份資料', message, () => {
        store.applyImportData(check.normalized);
        switchActionPlan(store.state.lastAction);
        renderStorageWarning();
        renderHabitCue();
        renderRewardPanel();
        renderPlayerControls();
        renderWishesTab();
        renderPracticeLog();
        renderHistoryTab();
        renderTimerTab();
        e.target.value = '';
        const feedback = $('practice-feedback');
        feedback.hidden = false;
        feedback.textContent = '備份資料已成功匯入！';
        setTimeout(() => { feedback.hidden = true; }, 4000);
      });
    };

    reader.onerror = () => {
      errorEl.hidden = false;
      errorEl.textContent = '讀取檔案失敗，請檢查檔案權限。';
      e.target.value = '';
    };

    reader.readAsText(file);
  });

  // Confirmation Modal Dialog Helper
  function showConfirmDialog(title, message, onConfirm) {
    const dialog = $('dialog-confirm');
    $('dialog-title').textContent = title;
    $('dialog-message').textContent = message;
    dialog.classList.add('open');
    dialog.setAttribute('aria-hidden', 'false');
    confirmDialogCallback = onConfirm;
  }

  function hideConfirmDialog() {
    const dialog = $('dialog-confirm');
    dialog.classList.remove('open');
    dialog.setAttribute('aria-hidden', 'true');
    confirmDialogCallback = null;
  }

  $('dialog-btn-cancel').addEventListener('click', hideConfirmDialog);
  $('dialog-btn-confirm').addEventListener('click', () => {
    if (typeof confirmDialogCallback === 'function') {
      confirmDialogCallback();
    }
    hideConfirmDialog();
  });

  window.trainingCloud = {
    snapshot: () => store.state,
    ready: () => timer.mode !== 'running' && timer.mode !== 'paused' &&
      !document.activeElement?.matches('.drawer-body input, .drawer-body select, .set-form input, #rest-duration'),
    onChange: callback => { store.onSaved = callback; },
    apply(state) {
      store.applyImportData(state);
      renderStorageWarning();
      switchActionPlan(store.state.lastAction);
      renderHabitCue();
      renderRewardPanel();
      renderWishesTab();
      renderPracticeLog();
      renderHistoryTab();
      renderTimerTab();
      renderCueTab();
      applyRestPreset();
      return store.storageAvailable;
    }
  };

  const restInput = $('rest-duration');
  const restTimer = new PracticeTimer({
    onTick: info => {
      $('rest-clock').textContent = AppModel.formatClock(info.totalRemaining);
    },
    onStateChange: mode => {
      $('rest-start').textContent = {ready:'開始', running:'暫停', paused:'繼續', done:'再計一次'}[mode];
      restInput.disabled = mode === 'running' || mode === 'paused';
      $('rest-status').textContent = {ready:'', running:'', paused:'已暫停', done:'休息結束'}[mode];
      $('rest-clock').parentElement.dataset.mode = mode;
      if (mode === 'done') {
        sound.playVictory();
        restInput.value = store.state.settings.rest;
      }
    }
  });
  function applyRestPreset() {
    if (restTimer.mode === 'running' || restTimer.mode === 'paused') return;
    restInput.value = store.state.settings.rest;
    restTimer.setPlan('rest', {rest: restInput.valueAsNumber});
  }
  applyRestPreset();
  restInput.addEventListener('input', () => {
    if (!restInput.validity.valid) return;
    restTimer.setPlan('rest', {rest: restInput.valueAsNumber});
    store.updateRestSeconds(restInput.valueAsNumber);
    renderStorageWarning();
  });
  $('rest-form').addEventListener('submit', event => {
    event.preventDefault();
    if (restTimer.mode === 'running') restTimer.pause();
    else if (restTimer.mode === 'paused') restTimer.resume();
    else {
      if (restTimer.totalDuration !== restInput.valueAsNumber) applyRestPreset();
      restTimer.start();
    }
  });
  $('rest-reset').addEventListener('click', () => { restTimer.reset(); applyRestPreset(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) restTimer.tick();
  });

  // Initial UI Render
  switchActionPlan(store.state.lastAction);
  syncWishTargetFields();
  renderStorageWarning();
  renderHabitCue();
  renderRewardPanel();
  renderPlayerControls();
  renderCueTab();
  renderTimerTab();
  renderWishesTab();
  renderPracticeLog();
  renderHistoryTab();

})();
