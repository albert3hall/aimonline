/**
 * AIM 5.5 Web Recreation - Server
 * Node.js WebSocket server handling presence, messaging, and buddy lists
 * Run: npm install && node server.js
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

// ─── HTTP Server (serves static files) ───────────────────────────────────────

const MIME = {
  '.html': 'text/html',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
};

const httpServer = http.createServer((req, res) => {
  let filePath = path.join(__dirname, req.url === '/' ? 'index.html' : req.url);
  const ext = path.extname(filePath);
  const contentType = MIME[ext] || 'text/plain';

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

// ─── In-Memory Data Store ─────────────────────────────────────────────────────

const users = new Map();

const DEFAULT_BUDDY_LIST = [
  { groupName: 'Buddies',    buddies: [] },
  { groupName: 'Family',     buddies: [] },
  { groupName: 'Co-Workers', buddies: [] },
];

const DEMO_USERS = [
  { screenName: 'xX_DarkAngel_Xx', status: 'online',  memberSince: 'January 2001'   },
  { screenName: 'sk8erboy99',       status: 'idle',    memberSince: 'March 2000'     },
  { screenName: 'sunshinegirl2k',   status: 'away',    memberSince: 'June 2001'      },
  { screenName: 'TechNerd42',       status: 'online',  memberSince: 'November 1999'  },
  { screenName: 'CoolDude2001',     status: 'offline', memberSince: 'August 2002'    },
  { screenName: 'LoLiPoP_GiRL',     status: 'online',  memberSince: 'February 2001'  },
  { screenName: 'MomInTheHouse',    status: 'idle',    memberSince: 'October 2000'   },
  { screenName: 'BossMan_99',       status: 'offline', memberSince: 'May 2001'       },
];

DEMO_USERS.forEach(u => {
  users.set(u.screenName, {
    screenName:   u.screenName,
    ws:           null,
    status:       u.status,
    awayMessage:  u.status === 'away' ? 'BRB – grabbing a snack 🍕' : '',
    memberSince:  u.memberSince,
    buddyList:    JSON.parse(JSON.stringify(DEFAULT_BUDDY_LIST)),
    idleTimer:    null,
    lastActivity: Date.now(),
  });
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function send(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

function broadcastPresence(screenName) {
  const user = users.get(screenName);
  if (!user) return;
  users.forEach(other => {
    if (!other.ws || other.screenName === screenName) return;
    const hasBuddy = other.buddyList.some(g => g.buddies.includes(screenName));
    if (hasBuddy) {
      send(other.ws, {
        type: 'presenceUpdate',
        screenName,
        status:       user.status,
        awayMessage:  user.awayMessage,
      });
    }
  });
}

function buildBuddyListPayload(user) {
  return user.buddyList.map(group => ({
    groupName: group.groupName,
    buddies: group.buddies.map(name => {
      const b = users.get(name);
      return { screenName: name, status: b ? b.status : 'offline', awayMessage: b ? b.awayMessage : '' };
    }),
  }));
}

// ─── WebSocket Server ─────────────────────────────────────────────────────────

const wss = new WebSocket.Server({ server: httpServer });

wss.on('connection', ws => {
  let currentUser = null;

  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      case 'login': {
        const sn = (msg.screenName || '').trim();
        if (!sn) { send(ws, { type: 'error', message: 'Screen name required.' }); return; }
        let user = users.get(sn);
        if (!user) {
          user = {
            screenName:   sn,
            ws,
            status:       'online',
            awayMessage:  '',
            memberSince:  new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
            buddyList:    JSON.parse(JSON.stringify(DEFAULT_BUDDY_LIST)),
            idleTimer:    null,
            lastActivity: Date.now(),
          };
          users.set(sn, user);
        } else {
          user.ws = ws;
          user.status = 'online';
        }
        currentUser = user;
        send(ws, { type: 'loginSuccess', screenName: sn, memberSince: user.memberSince, buddyList: buildBuddyListPayload(user) });
        broadcastPresence(sn);
        clearInterval(user.idleTimer);
        user.lastActivity = Date.now();
        user.idleTimer = setInterval(() => {
          if (Date.now() - user.lastActivity > 10 * 60 * 1000 && user.status === 'online') {
            user.status = 'idle';
            broadcastPresence(user.screenName);
          }
        }, 30_000);
        console.log(`[+] ${sn} signed on`);
        break;
      }

      case 'logout': {
        if (!currentUser) return;
        currentUser.status = 'offline';
        currentUser.ws = null;
        clearInterval(currentUser.idleTimer);
        broadcastPresence(currentUser.screenName);
        console.log(`[-] ${currentUser.screenName} signed off`);
        currentUser = null;
        break;
      }

      case 'sendMessage': {
        if (!currentUser) return;
        const recipient = users.get(msg.to);
        if (!recipient || !recipient.ws) { send(ws, { type: 'error', message: `${msg.to} is not online.` }); return; }
        currentUser.lastActivity = Date.now();
        if (currentUser.status === 'idle') { currentUser.status = 'online'; broadcastPresence(currentUser.screenName); }
        send(recipient.ws, { type: 'receiveMessage', from: currentUser.screenName, message: msg.message, timestamp: Date.now() });
        send(ws, { type: 'messageSent', to: msg.to, message: msg.message, timestamp: Date.now() });
        break;
      }

      case 'typing': {
        if (!currentUser) return;
        const r = users.get(msg.to);
        if (r && r.ws) send(r.ws, { type: 'typing', from: currentUser.screenName, isTyping: msg.isTyping });
        break;
      }

      case 'setAway': {
        if (!currentUser) return;
        currentUser.status = msg.away ? 'away' : 'online';
        currentUser.awayMessage = msg.awayMessage || '';
        broadcastPresence(currentUser.screenName);
        send(ws, { type: 'statusChanged', status: currentUser.status });
        break;
      }

      case 'addBuddy': {
        if (!currentUser) return;
        const buddySN = (msg.screenName || '').trim();
        const groupName = msg.groupName || 'Buddies';
        if (!buddySN || buddySN === currentUser.screenName) return;
        let group = currentUser.buddyList.find(g => g.groupName === groupName);
        if (!group) { group = { groupName, buddies: [] }; currentUser.buddyList.push(group); }
        currentUser.buddyList.forEach(g => { g.buddies = g.buddies.filter(b => b !== buddySN); });
        group.buddies.push(buddySN);
        send(ws, { type: 'buddyListUpdate', buddyList: buildBuddyListPayload(currentUser) });
        break;
      }

      case 'removeBuddy': {
        if (!currentUser) return;
        currentUser.buddyList.forEach(g => { g.buddies = g.buddies.filter(b => b !== msg.screenName); });
        send(ws, { type: 'buddyListUpdate', buddyList: buildBuddyListPayload(currentUser) });
        break;
      }

      case 'getProfile': {
        const t = users.get(msg.screenName);
        send(ws, { type: 'profileData', screenName: msg.screenName, status: t ? t.status : 'offline', awayMessage: t ? t.awayMessage : '', memberSince: t ? t.memberSince : 'Unknown' });
        break;
      }

      case 'activity': {
        if (!currentUser) return;
        currentUser.lastActivity = Date.now();
        if (currentUser.status === 'idle') {
          currentUser.status = 'online';
          broadcastPresence(currentUser.screenName);
          send(ws, { type: 'statusChanged', status: 'online' });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (currentUser) {
      currentUser.status = 'offline';
      currentUser.ws = null;
      clearInterval(currentUser.idleTimer);
      broadcastPresence(currentUser.screenName);
      console.log(`[x] ${currentUser.screenName} disconnected`);
    }
  });

  ws.on('error', err => console.error('WS error:', err.message));
});

// ─── Start ────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`\n🟡 AIM Server running at http://localhost:${PORT}`);
  console.log('   Open multiple browser tabs and sign in with different names to chat.\n');
});
