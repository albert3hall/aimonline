/**
 * AIM 5.5 Web Recreation — Client
 * True webapp: sidebar buddy list + tabbed chat area.
 * No fake OS chrome. Pure AIM identity.
 */

// ─── WebSocket ────────────────────────────────────────────────────────────────

let ws, myScreenName = '', myStatus = 'online';

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen    = () => console.log('[WS] connected');
  ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch {} };
  ws.onclose   = () => setTimeout(connectWS, 3000);
  ws.onerror   = err => console.error('[WS]', err);
}

function sendWS(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

// ─── Server message dispatch ──────────────────────────────────────────────────

function handle(msg) {
  switch (msg.type) {
    case 'loginSuccess':    onLoginSuccess(msg);                break;
    case 'buddyListUpdate': renderBuddyList(msg.buddyList);     break;
    case 'presenceUpdate':  onPresenceUpdate(msg);              break;
    case 'receiveMessage':  onReceiveMessage(msg);              break;
    case 'messageSent':     onMessageSent(msg);                 break;
    case 'typing':          onTyping(msg);                      break;
    case 'profileData':     showProfile(msg);                   break;
    case 'statusChanged':   onStatusChanged(msg.status);        break;
    case 'error':           toast('⚠ ' + msg.message, 3500);   break;
  }
}

// ─── Audio (Web Audio API) ────────────────────────────────────────────────────

let actx = null;
function ac() { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); return actx; }

function beep(freqs, type = 'sine', vol = 0.3) {
  try {
    const ctx = ac();
    freqs.forEach(([freq, start, dur]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.frequency.value = freq; o.type = type;
      const t = ctx.currentTime + start;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur + 0.01);
    });
  } catch {}
}

const playDoorOpen  = () => beep([[660, 0, 0.22], [880, 0.2, 0.22]]);
const playDoorClose = () => beep([[880, 0, 0.22], [660, 0.2, 0.22]]);
const playNewIM     = () => beep([[440, 0, 0.28]], 'sine', 0.35);

// ─── Login ────────────────────────────────────────────────────────────────────

function doSignOn() {
  const sn = qs('#login-sn').value.trim();
  if (!sn) { qs('#login-sn').focus(); return; }
  sendWS({ type: 'login', screenName: sn });
}

function doSignOff() {
  sendWS({ type: 'logout' });
  playDoorClose();
  myScreenName = ''; myStatus = 'online';

  // Clear tabs & panels
  qs('#chat-tabs').innerHTML = '';
  // Remove all chat panels except empty state
  document.querySelectorAll('.chat-panel').forEach(p => p.remove());
  chatState = {};
  qs('#chat-empty').style.display = 'flex';

  // Switch back to login
  qs('#app-shell').style.display = 'none';
  qs('#login-screen').classList.remove('hidden');
  qs('#login-sn').value = '';
  qs('#login-pw').value = '';
}

function onLoginSuccess(msg) {
  myScreenName = msg.screenName;
  myStatus = 'online';

  // Swap screens
  qs('#login-screen').classList.add('hidden');
  qs('#app-shell').style.display = 'flex';

  // Set sidebar labels
  qs('#bl-title').textContent = msg.screenName + "'s Buddy List";
  qs('#my-sn-label').textContent = msg.screenName;
  setStatusDot('online');

  renderBuddyList(msg.buddyList);
  playDoorOpen();
  toast(`Welcome back, ${msg.screenName}! You are now online. 🟡`, 4000);
}

// ─── Buddy List ───────────────────────────────────────────────────────────────

let blData = [];
const collapsed = new Set();

function renderBuddyList(data) {
  blData = data;
  const body = qs('#buddy-list-body');
  body.innerHTML = '';
  let totalOnline = 0;

  data.forEach(group => {
    const onlineBuds = group.buddies.filter(b => b.status !== 'offline');
    totalOnline += onlineBuds.length;
    const isCollapsed = collapsed.has(group.groupName);

    // Group header
    const hdr = el('div', 'buddy-group-header');
    hdr.innerHTML = `
      <span class="group-arrow">${isCollapsed ? '▶' : '▼'}</span>
      <span class="group-label">${esc(group.groupName)}</span>
      <span class="group-count">${onlineBuds.length}/${group.buddies.length}</span>`;
    hdr.addEventListener('click', () => { toggleGroup(group.groupName); });
    body.appendChild(hdr);

    if (!isCollapsed) {
      // Sort: online → idle → away → offline
      const order = { online:0, idle:1, away:2, offline:3 };
      const sorted = [...group.buddies].sort((a,b) => (order[a.status]||3) - (order[b.status]||3));

      sorted.forEach(buddy => {
        const row = el('div', 'buddy-entry');
        row.dataset.sn = buddy.screenName;
        row.innerHTML = `
          ${runningMan(buddy.status)}
          <span class="buddy-sn-text">${esc(buddy.screenName)}</span>
          <span class="buddy-meta">${buddy.status === 'away' ? 'Away' : buddy.status === 'idle' ? 'Idle' : ''}</span>`;
        row.addEventListener('dblclick', () => openChat(buddy.screenName));
        row.addEventListener('contextmenu', e => { e.preventDefault(); showCtxMenu(e, buddy.screenName); });
        body.appendChild(row);
      });
    }
  });

  qs('#bl-count').textContent = totalOnline + ' online';
}

function toggleGroup(name) {
  collapsed.has(name) ? collapsed.delete(name) : collapsed.add(name);
  renderBuddyList(blData);
}

/** SVG running man presence icon */
function runningMan(status) {
  const c = status === 'offline' ? '#aaa' : '#ffd700';
  const op = status === 'idle' ? '0.45' : '1';
  return `<svg class="presence-icon" viewBox="0 0 14 14" style="opacity:${op}">
    <circle cx="7" cy="2.6" r="1.9" fill="${c}"/>
    <line x1="7" y1="4.5" x2="7" y2="8.8" stroke="${c}" stroke-width="1.6"/>
    <line x1="7" y1="5.8" x2="4.2" y2="7.8" stroke="${c}" stroke-width="1.3"/>
    <line x1="7" y1="5.8" x2="10" y2="4.8" stroke="${c}" stroke-width="1.3"/>
    <line x1="7" y1="8.8" x2="4.8" y2="12.5" stroke="${c}" stroke-width="1.3"/>
    <line x1="7" y1="8.8" x2="9.5" y2="12" stroke="${c}" stroke-width="1.3"/>
  </svg>`;
}

function onPresenceUpdate(msg) {
  blData.forEach(g => {
    const b = g.buddies.find(x => x.screenName === msg.screenName);
    if (b) {
      const wasOff = b.status === 'offline';
      b.status = msg.status; b.awayMessage = msg.awayMessage || '';
      if (wasOff && msg.status !== 'offline') playDoorOpen();
      else if (!wasOff && msg.status === 'offline') playDoorClose();
    }
  });
  renderBuddyList(blData);

  // Update open chat panel header
  const panel = qs(`#panel-${sid(msg.screenName)}`);
  if (panel) {
    const sl = panel.querySelector('.chat-panel-status');
    if (sl) sl.textContent = statusLabel(msg.status, msg.awayMessage);
  }
}

// ─── Chat tabs & panels ───────────────────────────────────────────────────────

let chatState = {};   // sn → { history:[], typingTimer }
let activeChat = null;

function openChat(sn) {
  const id = sid(sn);

  // Already open → just activate
  if (qs(`#panel-${id}`)) {
    activateTab(sn);
    qs(`#input-${id}`).focus();
    return;
  }

  // Init state
  if (!chatState[sn]) chatState[sn] = { history: [], typingTimer: null };

  // Find buddy status
  let bStatus = 'offline', bAway = '';
  blData.forEach(g => { const b = g.buddies.find(x => x.screenName === sn); if (b) { bStatus = b.status; bAway = b.awayMessage; } });

  // Create tab
  const tab = el('div', 'chat-tab');
  tab.id = `tab-${id}`;
  tab.innerHTML = `${runningMan(bStatus)}<span>${esc(sn)}</span><span class="tab-close" data-sn="${esc(sn)}">✕</span>`;
  tab.addEventListener('click', e => {
    if (e.target.classList.contains('tab-close')) { closeChat(sn); return; }
    activateTab(sn);
  });
  qs('#chat-tabs').appendChild(tab);

  // Create panel
  const panel = el('div', 'chat-panel');
  panel.id = `panel-${id}`;
  panel.innerHTML = `
    <div class="chat-panel-header">
      ${runningMan(bStatus)}
      <div>
        <div class="chat-panel-sn">${esc(sn)}</div>
        <div class="chat-panel-status">${statusLabel(bStatus, bAway)}</div>
      </div>
    </div>
    <div class="chat-history" id="hist-${id}"></div>
    <div class="typing-bar" id="typing-${id}"></div>
    <div class="fmt-toolbar">
      <select class="win-select" style="width:82px;height:18px;font-size:10px">
        <option>Tahoma</option><option>Arial</option>
        <option>Times New Roman</option><option>Courier New</option>
        <option>Comic Sans MS</option>
      </select>
      <select class="win-select" style="width:36px;height:18px;font-size:10px">
        <option>10</option><option selected>11</option>
        <option>12</option><option>14</option><option>16</option>
      </select>
      <div class="fmt-sep"></div>
      <button class="fmt-btn" title="Bold"><b>B</b></button>
      <button class="fmt-btn" title="Italic"><i>I</i></button>
      <button class="fmt-btn" title="Underline"><u>U</u></button>
    </div>
    <div class="chat-input-row">
      <textarea class="chat-input" id="input-${id}"
        placeholder="Type a message…" rows="3"></textarea>
      <div style="display:flex;flex-direction:column;gap:4px">
        <button class="win-btn primary" data-send="${esc(sn)}">Send</button>
        <button class="win-btn" data-profile="${esc(sn)}">Info</button>
      </div>
    </div>`;

  panel.querySelector('[data-send]').addEventListener('click', () => sendMsg(sn));
  panel.querySelector('[data-profile]').addEventListener('click', () => getProfile(sn));

  qs('#chat-panels').appendChild(panel);

  // Re-render saved history
  chatState[sn].history.forEach(e => appendMsg(id, e));

  // Input keydown
  const input = panel.querySelector('.chat-input');
  let typingSent = false;
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(sn); return; }
    if (!typingSent) { sendWS({ type: 'typing', to: sn, isTyping: true }); typingSent = true; }
    clearTimeout(chatState[sn].typingTimer);
    chatState[sn].typingTimer = setTimeout(() => {
      sendWS({ type: 'typing', to: sn, isTyping: false }); typingSent = false;
    }, 2000);
    sendWS({ type: 'activity' });
  });

  qs('#chat-empty').style.display = 'none';
  activateTab(sn);
  input.focus();
}

function activateTab(sn) {
  const id = sid(sn);
  activeChat = sn;

  // Deactivate all
  document.querySelectorAll('.chat-tab').forEach(t => t.classList.remove('active', 'flashing', 'unread'));
  document.querySelectorAll('.chat-panel').forEach(p => p.classList.remove('active'));

  const tab = qs(`#tab-${id}`);
  const panel = qs(`#panel-${id}`);
  if (tab)   tab.classList.add('active');
  if (panel) panel.classList.add('active');

  // Scroll history to bottom
  const hist = qs(`#hist-${id}`);
  if (hist) hist.scrollTop = hist.scrollHeight;
}

function closeChat(sn) {
  const id = sid(sn);
  sendWS({ type: 'typing', to: sn, isTyping: false });

  qs(`#tab-${id}`)?.remove();
  qs(`#panel-${id}`)?.remove();

  if (activeChat === sn) {
    activeChat = null;
    // Activate last remaining tab
    const tabs = document.querySelectorAll('.chat-tab');
    if (tabs.length > 0) {
      const lastSn = tabs[tabs.length - 1].id.replace('tab-', '').replace(/_/g, (_, i) => '_');
      // Get SN from data attribute on the tab's span
      const snSpan = tabs[tabs.length - 1].querySelector('span:not(.tab-close)');
      if (snSpan) activateTab(snSpan.textContent);
    } else {
      qs('#chat-empty').style.display = 'flex';
    }
  }
}

function sendMsg(sn) {
  const input = qs(`#input-${sid(sn)}`);
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  sendWS({ type: 'sendMessage', to: sn, message: text });
  sendWS({ type: 'typing', to: sn, isTyping: false });
  input.value = '';
  input.focus();
}

function onMessageSent(msg) {
  const sn = msg.to, id = sid(sn);
  const entry = { from: myScreenName, text: msg.message, ts: msg.timestamp, mine: true };
  chatState[sn].history.push(entry);
  appendMsg(id, entry);
  scrollHist(id);
}

function onReceiveMessage(msg) {
  const sn = msg.from, id = sid(sn);
  const entry = { from: sn, text: msg.message, ts: msg.timestamp, mine: false };
  if (!chatState[sn]) chatState[sn] = { history: [], typingTimer: null };
  chatState[sn].history.push(entry);

  if (!qs(`#panel-${id}`)) openChat(sn);

  appendMsg(id, entry);
  scrollHist(id);

  // Flash tab if not active
  if (activeChat !== sn) {
    const tab = qs(`#tab-${id}`);
    if (tab) { tab.classList.add('flashing', 'unread'); }
  }

  playNewIM();
  toast(`💬 ${sn}: ${msg.message.substring(0, 60)}`, 4000);
}

function onTyping(msg) {
  const el = qs(`#typing-${sid(msg.from)}`);
  if (el) el.textContent = msg.isTyping ? `${msg.from} is typing…` : '';
}

function appendMsg(id, entry) {
  const hist = qs(`#hist-${id}`);
  if (!hist) return;
  const div = document.createElement('div');
  div.className = 'chat-msg';
  div.innerHTML = `<span class="ts">${fmtTime(entry.ts)}</span> <span class="who ${entry.mine ? 'me' : 'them'}">${esc(entry.from)}:</span> <span>${esc(entry.text)}</span>`;
  hist.appendChild(div);
}

function scrollHist(id) {
  const h = qs(`#hist-${id}`); if (h) h.scrollTop = h.scrollHeight;
}

// ─── Status ───────────────────────────────────────────────────────────────────

function showAway() { showModal('away-overlay'); qs('#away-input').focus(); }

function submitAway() {
  const msg = qs('#away-input').value.trim() || 'I am away from my computer.';
  sendWS({ type: 'setAway', away: true, awayMessage: msg });
  hideModal('away-overlay');
}

function setBack() {
  sendWS({ type: 'setAway', away: false, awayMessage: '' });
  hideModal('away-overlay');
  qs('#away-input').value = '';
}

function onStatusChanged(status) {
  myStatus = status;
  setStatusDot(status);
  qs('#my-status-label').textContent = status.charAt(0).toUpperCase() + status.slice(1);
}

function setStatusDot(status) {
  const dot = qs('#my-dot');
  dot.className = 'status-dot ' + (status !== 'online' ? status : '');
}

// ─── Add / Remove Buddy ───────────────────────────────────────────────────────

function showAddBuddy() { showModal('addbuddy-overlay'); qs('#new-sn').focus(); }

function submitAddBuddy() {
  const sn = qs('#new-sn').value.trim();
  const group = qs('#new-group').value;
  if (!sn) { qs('#new-sn').focus(); return; }
  sendWS({ type: 'addBuddy', screenName: sn, groupName: group });
  qs('#new-sn').value = '';
  hideModal('addbuddy-overlay');
  toast(`${sn} added to ${group}.`, 2500);
}

function promptRemove() {
  const sn = prompt('Screen name to remove from buddy list:');
  if (sn && sn.trim()) sendWS({ type: 'removeBuddy', screenName: sn.trim() });
}

// ─── Profile ──────────────────────────────────────────────────────────────────

function getProfile(sn) { sendWS({ type: 'getProfile', screenName: sn }); }

function showProfile(data) {
  qs('#profile-title').textContent = data.screenName + "'s Profile";
  qs('#profile-sn').textContent = data.screenName;
  qs('#profile-status-line').textContent = statusLabel(data.status, data.awayMessage);
  qs('#p-sn').textContent = data.screenName;
  qs('#p-status').textContent = data.status.charAt(0).toUpperCase() + data.status.slice(1);
  qs('#p-since').textContent = data.memberSince;

  const abox = qs('#p-away-box');
  if (data.awayMessage) {
    qs('#p-away-msg').textContent = data.awayMessage;
    abox.style.display = 'block';
  } else {
    abox.style.display = 'none';
  }

  // Send IM button
  qs('#p-send-im-btn').onclick = () => {
    hideModal('profile-overlay');
    openChat(data.screenName);
  };

  showModal('profile-overlay');
}

// ─── Context menu ─────────────────────────────────────────────────────────────

let ctxTarget = null;

function showCtxMenu(e, sn) {
  ctxTarget = sn;
  const menu = qs('#ctx-menu');
  menu.innerHTML = `
    <div class="ctx-item" data-action="im">Send Instant Message</div>
    <div class="ctx-item" data-action="profile">View Profile</div>
    <div class="ctx-sep"></div>
    <div class="ctx-item" data-action="remove">Remove Buddy</div>`;
  menu.style.display = 'block';
  // Position — keep inside viewport
  const x = Math.min(e.clientX, window.innerWidth  - 160);
  const y = Math.min(e.clientY, window.innerHeight - 100);
  menu.style.left = x + 'px';
  menu.style.top  = y + 'px';
}

document.addEventListener('click', e => {
  const menu = qs('#ctx-menu');
  const action = e.target.dataset.action;
  if (action && ctxTarget) {
    if (action === 'im')      openChat(ctxTarget);
    if (action === 'profile') getProfile(ctxTarget);
    if (action === 'remove')  { if (confirm(`Remove ${ctxTarget}?`)) sendWS({ type: 'removeBuddy', screenName: ctxTarget }); }
  }
  menu.style.display = 'none';
  ctxTarget = null;
});

// ─── Menu bar dropdowns ───────────────────────────────────────────────────────

function showDropdown(items, anchorEl) {
  const menu = qs('#ctx-menu');
  menu.innerHTML = items.map(item =>
    item === '---' ? '<div class="ctx-sep"></div>' : `<div class="ctx-item">${item.label}</div>`
  ).join('');
  const rect = anchorEl.getBoundingClientRect();
  menu.style.left = rect.left + 'px';
  menu.style.top  = rect.bottom + 'px';
  menu.style.display = 'block';

  // Attach click actions
  const itemEls = menu.querySelectorAll('.ctx-item');
  let i = 0;
  items.forEach(item => {
    if (item !== '---') { itemEls[i++].addEventListener('click', item.action); }
  });
}

qs('#menu-myaim').addEventListener('click', e => {
  showDropdown([
    { label: 'Set Away Message…', action: showAway },
    { label: 'Available', action: setBack },
    '---',
    { label: 'Sign Off', action: doSignOff },
  ], e.currentTarget);
});

qs('#menu-people').addEventListener('click', e => {
  showDropdown([
    { label: 'Add a Buddy…', action: showAddBuddy },
    { label: 'Remove a Buddy…', action: promptRemove },
    '---',
    { label: 'Send an Instant Message…', action: () => {
        const sn = prompt('Screen name to IM:');
        if (sn && sn.trim()) openChat(sn.trim());
      }
    },
  ], e.currentTarget);
});

// ─── Modal helpers ────────────────────────────────────────────────────────────

function showModal(id) { qs(`#${id}`).classList.remove('hidden'); }
function hideModal(id) { qs(`#${id}`).classList.add('hidden'); }

// Close modal on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) hideModal(overlay.id);
  });
});

// ─── Toast ────────────────────────────────────────────────────────────────────

let toastTimer;
function toast(msg, ms = 3000) {
  const el = qs('#toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, ms);
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function qs(sel) { return document.querySelector(sel); }
function el(tag, cls) { const e = document.createElement(tag); if (cls) e.className = cls; return e; }
function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function sid(sn) { return String(sn).replace(/[^a-zA-Z0-9]/g, '_'); }
function fmtTime(ts) {
  const d = new Date(ts); let h = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `(${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')} ${ap})`;
}
function statusLabel(status, away) {
  if (status === 'away') return away ? `Away: ${away}` : 'Away';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

// ─── Init ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  connectWS();

  qs('#btn-signon').addEventListener('click', doSignOn);
  qs('#login-sn').addEventListener('keydown', e => { if (e.key === 'Enter') doSignOn(); });
  qs('#login-pw').addEventListener('keydown', e => { if (e.key === 'Enter') doSignOn(); });

  qs('#new-sn').addEventListener('keydown', e => { if (e.key === 'Enter') submitAddBuddy(); });
});
