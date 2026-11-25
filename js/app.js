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

  let activePlan = 'plank'; // 'plank', 'deadbug', 'routine-120', 'routine-30'
  let editingWishId = null;
  let confirmDialogCallback = null;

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

  function renderRewardPanel() {
    const wish = store.getActiveWish();
    const wishNameEl = $('reward-wish-name');
    const clockEl = $('reward-clock');
    const tagEl = $('reward-eligible-tag');
    const detailEl = $('reward-detail-text');
    const linkEl = $('reward-product-link');
    const redeemBtn = $('btn-redeem');

    if (!wish) {
      wishNameEl.textContent = '尚未設定購物願望';
      clockEl.textContent = '0:00 / 0:00';
      tagEl.textContent = '無';
      detailEl.textContent = '點擊右上選單 ≡ 到「願望清單」新增想買的東西。';
      linkEl.hidden = true;
      redeemBtn.hidden = true;
      updateSegmentedBar(0, 100);
      updateBatteries(0);
      return;
    }

    const earned = store.getEarnedTime(wish);
    const target = wish.target;
    const remaining = Math.max(0, target - earned);
    const isUnlocked = earned >= target;

    wishNameEl.textContent = wish.name;
    clockEl.textContent = `${AppModel.formatClock(earned)} / ${AppModel.formatClock(target)}`;
    tagEl.textContent = AppModel.ELIGIBLE_NAMES[wish.kind] || '棒式＋死蟲式';

    if (isUnlocked) {
      detailEl.textContent = `已累積 ${AppModel.formatSeconds(earned)} · 🎉 目標已解鎖！`;
      detailEl.style.color = 'var(--yellow-400)';
      redeemBtn.hidden = false;
      redeemBtn.dataset.wishId = wish.id;
    } else {
      detailEl.textContent = `已累積 ${AppModel.formatSeconds(earned)} · 還差 ${AppModel.formatSeconds(remaining)}`;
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
    const info = timer.getInfo();
    const startBtn = $('main-start');
    const finishBtn = $('btn-finish-early');
    const startLabel = $('start-label');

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

    // Disable Action Cards while running or paused
    const inProgress = info.mode === 'running' || info.mode === 'paused';
    $$('.action-card').forEach(btn => {
      btn.disabled = inProgress;
    });
    $$('.btn-routine').forEach(btn => {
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
    const result = store.recordPractice(plan, seconds);
    renderStorageWarning();
    renderRewardPanel();
    renderLogsTab();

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

  function renderTimerTab() {
    const { plank, deadbug } = store.state.settings;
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
      const earned = store.getEarnedTime(wish);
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
          ${AppModel.ELIGIBLE_NAMES[wish.kind] || '棒式＋死蟲式'} · 目標 ${AppModel.formatSeconds(wish.target)} · 已累積 ${AppModel.formatSeconds(earned)}
          ${remaining > 0 ? `· 還差 ${AppModel.formatSeconds(remaining)}` : ''}
          ${wish.budget ? `· 預算 ${escapeHtml(wish.budget)}` : ''}
        </div>
        ${wish.note ? `<div style="font-size: 12px; color: var(--purple-200);">備註：${escapeHtml(wish.note)}</div>` : ''}
        <div class="wish-card-actions">
          ${!wish.archived && !isActiveHome ? `<button type="button" class="btn-tiny" data-action="set-home" data-id="${wish.id}">設為首頁</button>` : ''}
          <button type="button" class="btn-tiny" data-action="edit" data-id="${wish.id}">編輯</button>
          <button type="button" class="btn-tiny" data-action="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>▲ 上移</button>
          <button type="button" class="btn-tiny" data-action="down" data-idx="${idx}" ${idx === store.state.wishes.length - 1 ? 'disabled' : ''}>▼ 下移</button>
          <button type="button" class="btn-tiny" data-action="${wish.archived ? 'restore' : 'archive'}" data-id="${wish.id}">${wish.archived ? '還原' : '封存'}</button>
          ${wish.url ? `<a href="${escapeHtml(wish.url)}" target="_blank" rel="noopener noreferrer" class="btn-tiny" style="text-decoration: none;">查看連結</a>` : ''}
        </div>
      `;

      listContainer.appendChild(card);
    });
  }

  function renderLogsTab() {
    const stats = store.getStats();
    $('stat-days').textContent = `${stats.completedDaysCount} 天`;
    $('stat-week').textContent = `${stats.weekDoneCount} 天`;
    $('stat-combined').textContent = AppModel.formatSeconds(stats.combinedTotal);
    $('stat-plank').textContent = AppModel.formatSeconds(stats.plankTotal);
    $('stat-deadbug').textContent = AppModel.formatSeconds(stats.deadbugTotal);

    const daysContainer = $('days-strip');
    daysContainer.innerHTML = '';

    stats.last7Days.forEach(day => {
      const cell = document.createElement('div');
      cell.className = `day-cell ${day.isToday ? 'is-today' : ''} ${day.done ? 'done' : ''}`;
      cell.innerHTML = `
        <span class="day-weekday">${day.dayOfWeek}</span>
        <span class="day-check">${day.done ? '✓' : day.dayOfMonth}</span>
      `;
      cell.setAttribute('aria-label', `${day.month}月${day.dayOfMonth}日，${day.done ? '已完成 ' + AppModel.formatSeconds(day.seconds) : '未練習'}`);
      daysContainer.appendChild(cell);
    });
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
          目標時間：${AppModel.formatSeconds(item.target)} · 計入動作：${AppModel.ELIGIBLE_NAMES[item.kind] || '棒式＋死蟲式'}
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
  $('btn-sound').addEventListener('click', () => {
    const isOn = sound.toggle();
    $('sound-icon').textContent = isOn ? '🔊' : '🔇';
    $('btn-sound').classList.toggle('active', isOn);
  });

  // Action Cards Switching
  function switchActionPlan(planKey) {
    if (timer.mode === 'running' || timer.mode === 'paused') return;
    activePlan = planKey;

    $$('.action-card').forEach(btn => {
      const match = btn.dataset.plan === planKey;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-checked', match);
    });

    $$('.btn-routine').forEach(btn => {
      const match = btn.dataset.plan === planKey;
      btn.classList.toggle('active', match);
    });

    timer.setPlan(planKey, store.state.settings);
    sound.playActionSelect();
    renderPlayerControls();
  }

  $('card-plank').addEventListener('click', () => switchActionPlan('plank'));
  $('card-deadbug').addEventListener('click', () => switchActionPlan('deadbug'));
  $('btn-routine-120').addEventListener('click', () => switchActionPlan('routine-120'));
  $('btn-routine-30').addEventListener('click', () => switchActionPlan('routine-30'));

  // Primary Start / Pause / Resume Button
  $('main-start').addEventListener('click', () => {
    if (timer.mode === 'ready' || timer.mode === 'done') {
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
    if (!res) {
      const feedback = $('practice-feedback');
      feedback.hidden = false;
      feedback.textContent = '本次未滿 1 秒，未列入打卡。';
      setTimeout(() => { feedback.hidden = true; }, 3000);
    }
    renderPlayerControls();
  });

  // Redeem Button & Modal Confirmation
  $('btn-redeem').addEventListener('click', () => {
    const wishId = $('btn-redeem').dataset.wishId;
    if (!wishId) return;

    showConfirmDialog(
      '確認兌換心願',
      '兌換後，其他願望會從下一輪重新累積。確定標記已兌換？',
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
    $('main-drawer').classList.add('open');
    $('main-drawer').setAttribute('aria-hidden', 'false');
    $('btn-menu').setAttribute('aria-expanded', 'true');
    switchDrawerTab(tabId);
  }

  function closeDrawer() {
    $('main-drawer').classList.remove('open');
    $('main-drawer').setAttribute('aria-hidden', 'true');
    $('btn-menu').setAttribute('aria-expanded', 'false');
    $('btn-menu').focus();
  }

  $('btn-menu').addEventListener('click', () => openDrawer());
  $('btn-close-drawer').addEventListener('click', closeDrawer);
  $('main-drawer').addEventListener('click', e => {
    if (e.target === $('main-drawer')) closeDrawer();
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('main-drawer').classList.contains('open')) {
      closeDrawer();
    }
  });

  // Drawer Tabs Switching
  function switchDrawerTab(tabId) {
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
    else if (tabId === 'tab-logs') renderLogsTab();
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

    store.updateSettings(plankTotal, deadbugTotal);
    renderStorageWarning();

    // If timer is on ready, refresh duration
    if (timer.mode === 'ready') {
      timer.setPlan(activePlan, store.state.settings);
      renderPlayerControls();
    }

    statusEl.style.color = 'var(--mint-400)';
    statusEl.textContent = '計時設定已儲存！將自下一段練習生效。';
    setTimeout(() => { statusEl.textContent = ''; }, 3000);
  });

  // Wish Form (Add / Edit)
  $('form-wish').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('wish-name').value.trim();
    const targetMin = Number($('wish-target-min').value) || 0;
    const targetSec = Number($('wish-target-sec').value) || 0;
    const target = targetMin * 60 + targetSec;
    const kind = $('wish-kind').value;
    const budget = $('wish-budget').value.trim();
    const url = $('wish-url').value.trim();
    const note = $('wish-note').value.trim();
    const statusEl = $('wish-form-status');

    if (!name || target < 1) {
      statusEl.style.color = 'var(--red-400)';
      statusEl.textContent = '請填寫商品名稱，且目標至少 1 秒。';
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
    $('wish-kind').value = 'both';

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
    $('wish-kind').value = 'both';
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
        $('wish-target-min').value = Math.floor(wish.target / 60);
        $('wish-target-sec').value = wish.target % 60;
        $('wish-kind').value = wish.kind;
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
      const { wishCount, historyCount, daysCount, plankTotal, deadbugTotal, combinedTotal } = check.summary;
      const message = `檔案驗證通過！\n` +
        `• 願望項目：${wishCount} 個\n` +
        `• 兌換歷史：${historyCount} 筆\n` +
        `• 完成打卡天數：${daysCount} 天\n` +
        `• 棒式累計：${AppModel.formatSeconds(plankTotal)} / 死蟲式累計：${AppModel.formatSeconds(deadbugTotal)}\n\n` +
        `匯入將會覆蓋本機目前的全部紀錄與願望設定。是否確認匯入？`;

      showConfirmDialog('確認匯入備份資料', message, () => {
        store.applyImportData(check.normalized);
        renderStorageWarning();
        renderHabitCue();
        renderRewardPanel();
        renderPlayerControls();
        renderWishesTab();
        renderLogsTab();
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

  // Initial UI Render
  renderStorageWarning();
  renderHabitCue();
  renderRewardPanel();
  renderPlayerControls();
  renderCueTab();
  renderTimerTab();
  renderWishesTab();
  renderLogsTab();
  renderHistoryTab();

})();
