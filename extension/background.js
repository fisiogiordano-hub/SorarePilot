importScripts('bridge-types.js');
function noop() {}
let queueState = {
  mode: 'idle',
  flow: null,
  currentItem: null,
  remainingCount: 0,
  completedCount: 0,
  totalCount: 0,
  items: [],
  lastMessage: 'Pronto'
};
let timerId = null;

function syncState(msg) {
  if (msg) queueState.lastMessage = msg;
  queueState.remainingCount = queueState.items.length;
  chrome.storage.local.set({ sorareQueueState: queueState });
  chrome.runtime.sendMessage({ type: 'QUEUE_STATE_UPDATED', state: queueState }).catch(noop);
  chrome.tabs.query(
    { url: ['http://localhost:*/*', 'http://127.0.0.1:*/*', 'https://sorarepilot.onrender.com/*'] },
    function (tabs) {
      for (let i = 0; i < tabs.length; i++) {
        chrome.tabs.sendMessage(tabs[i].id, { type: 'QUEUE_STATE_UPDATED', state: queueState }).catch(noop);
      }
    }
  );
}

function sleep(ms) {
  return new Promise(function (resolve) {
    timerId = setTimeout(resolve, ms);
  });
}

function dispatchItemToSorareTab(item, flow) {
  return new Promise(function (resolve) {
    chrome.tabs.query({}, function (allTabs) {
      const tabs = (allTabs || []).filter(function (t) {
        return t && typeof t.url === 'string' && t.url.indexOf('sorare.com') !== -1;
      });
      if (!tabs || tabs.length === 0) {
        resolve({ ok: false, reason: 'Nessuna scheda Sorare aperta' });
        return;
      }
      const missionTab =
        tabs.find(function (t) {
          return t && t.active && typeof t.url === 'string' && t.url.indexOf('/missions/') !== -1;
        }) ||
        tabs.find(function (t) {
          return typeof t.url === 'string' && t.url.indexOf('/missions/') !== -1;
        }) ||
        tabs.find(function (t) {
          return t.active;
        }) ||
        tabs[0];

      chrome.tabs.update(missionTab.id, { active: true }, function () {});
      console.log(
        '[SorarePilot BG] Sending SUBMIT_MISSION_ITEM to tab:',
        missionTab.id,
        missionTab.url,
        'item:',
        item && (item.label || item.id)
      );

      const trySend = function (attemptLeft) {
        chrome.tabs.sendMessage(missionTab.id, { type: 'SUBMIT_MISSION_ITEM', flow: flow, item: item }, function (resp) {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn(
              '[SorarePilot BG] sendMessage lastError:',
              chrome.runtime.lastError.message,
              'left:',
              attemptLeft
            );
            if (attemptLeft > 0) {
              setTimeout(function () {
                trySend(attemptLeft - 1);
              }, 700);
              return;
            }
            resolve({ ok: false, reason: chrome.runtime.lastError.message });
            return;
          }
          console.log('[SorarePilot BG] sendMessage resp:', resp);
          resolve(resp || { ok: true });
        });
      };

      trySend(3);
    });
  });
}

async function processNext() {
  if (queueState.mode !== 'running') return;
  if (queueState.items.length === 0) {
    queueState.mode = 'completed';
    queueState.currentItem = null;
    syncState('Coda completata');
    return;
  }
  const next = queueState.items.shift();
  queueState.currentItem = next;
  const name = next.label ? next.label : next.id ? next.id : 'elemento';
  syncState('In corso: ' + name);
  const extRes = await dispatchItemToSorareTab(next, queueState.flow);
  if (extRes && extRes.ok === false && extRes.reason) {
    syncState('Avviso: ' + extRes.reason);
  }
  await sleep(randomHumanDelay() + 1000);
  if (queueState.mode === 'stopped') {
    queueState.items.unshift(next);
    queueState.currentItem = null;
    syncState('Esecuzione fermata');
    return;
  }
  while (queueState.mode === 'paused') {
    syncState('In pausa su: ' + name);
    await sleep(600);
  }
  if (queueState.mode !== 'running') return;
  queueState.completedCount += 1;
  queueState.currentItem = null;
  syncState('Completato (' + queueState.completedCount + '/' + queueState.totalCount + ')');
  processNext();
}

function resolveBotBaseUrl(sender, cb) {
  const fromSender = sender && (sender.url || (sender.tab && sender.tab.url));
  const pickBase = (u) => {
    if (!u || typeof u !== 'string') return null;
    try {
      const parsed = new URL(u);
      if (parsed.hostname === 'sorarepilot.onrender.com') return parsed.origin;
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return parsed.origin;
    } catch (_) {}
    return null;
  };
  const direct = pickBase(fromSender);
  if (direct) {
    cb(direct);
    return;
  }
  chrome.tabs.query(
    { url: ['https://sorarepilot.onrender.com/*', 'http://localhost:*/*', 'http://127.0.0.1:*/*'] },
    function (tabs) {
      const activeRender = (tabs || []).find(
        (t) => t && t.active && t.url && t.url.indexOf('sorarepilot.onrender.com') !== -1
      );
      const anyRender = (tabs || []).find((t) => t && t.url && t.url.indexOf('sorarepilot.onrender.com') !== -1);
      const anyLocal = (tabs || []).find(
        (t) => t && t.url && (t.url.indexOf('localhost') !== -1 || t.url.indexOf('127.0.0.1') !== -1)
      );
      const chosen = activeRender || anyRender || anyLocal;
      cb(chosen ? pickBase(chosen.url) : 'https://sorarepilot.onrender.com');
    }
  );
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.type === 'MISSIONS_SCRAPED' && Array.isArray(msg.missioni) && msg.missioni.length > 0) {
    resolveBotBaseUrl(sender, function (baseUrl) {
      fetch(baseUrl + '/api/extension/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ missioni: msg.missioni, sourceUrl: msg.url || '' })
      })
        .then((r) => r.json())
        .then((data) => {
          syncState('Missioni inviate al bot (' + msg.missioni.length + ')');
          if (sendResponse) sendResponse({ ok: true, data: data });
        })
        .catch((err) => {
          if (sendResponse) sendResponse({ ok: false, error: err.message });
        });
    });
    return true;
  }

  if (msg && msg.type === 'SCRAPE_MISSIONS_NOW') {
    chrome.tabs.query({}, function (allTabs) {
      const tabs = (allTabs || []).filter(function (t) {
        return t && typeof t.url === 'string' && t.url.indexOf('sorare.com') !== -1;
      });
      if (!tabs || tabs.length === 0) {
        if (sendResponse) sendResponse({ ok: false, error: 'Nessuna scheda Sorare aperta' });
        return;
      }
      const missionTab =
        tabs.find(function (t) {
          return t && typeof t.url === 'string' && t.url.indexOf('/missions/') !== -1;
        }) || tabs[0];

      chrome.tabs.sendMessage(missionTab.id, { type: 'SCRAPE_MISSIONS_NOW' }, function (resp) {
        if (chrome.runtime && chrome.runtime.lastError) {
          console.warn('[SorarePilot BG] SCRAPE_MISSIONS_NOW lastError:', chrome.runtime.lastError.message);
          if (sendResponse) sendResponse({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        if (!resp || !resp.ok || !Array.isArray(resp.missioni) || resp.missioni.length === 0) {
          if (sendResponse) sendResponse({ ok: false, error: 'Nessuna missione trovata nella scheda Sorare' });
          return;
        }
        resolveBotBaseUrl(sender, function (baseUrl) {
          fetch(baseUrl + '/api/extension/missions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ missioni: resp.missioni, sourceUrl: missionTab.url || '' })
          })
            .then((r) => r.json())
            .then((data) => {
              syncState('Missioni sincronizzate (' + resp.missioni.length + ')');
              if (sendResponse) sendResponse({ ok: true, data: data });
            })
            .catch((err) => {
              if (sendResponse) sendResponse({ ok: false, error: err.message });
            });
        });
      });
    });
    return true;
  }

  if (!msg) return;
  if (msg.type === 'GET_QUEUE_STATE') {
    sendResponse({ state: queueState });
    return true;
  }

  if (msg.type === 'START_FLOW') {
    console.log('[SorarePilot BG] START_FLOW received:', msg.flow, (msg.items || []).length);
    clearTimeout(timerId);
    const items = Array.isArray(msg.items) ? msg.items.slice() : [];
    const flow = msg.flow ? msg.flow : 'lineups';
    queueState = {
      mode: 'running',
      flow: flow,
      currentItem: null,
      remainingCount: items.length,
      completedCount: 0,
      totalCount: items.length,
      items: items,
      lastMessage: 'Avviato ' + flow
    };
    syncState();

    if (flow === 'missions' || flow === 'sales') {
      chrome.tabs.query({}, function (allTabs) {
        const tabs = (allTabs || []).filter(function (t) {
          return t && typeof t.url === 'string' && t.url.indexOf('sorare.com') !== -1;
        });
        const u =
          flow === 'sales'
            ? 'https://sorare.com/it/football/my-club/cards'
            : 'https://sorare.com/it/football/play/missions/play/limited';

        const waitTabReady = function (tabId) {
          return new Promise(function (resolve) {
            let done = false;
            const finish = function () {
              if (done) return;
              done = true;
              clearTimeout(t);
              chrome.tabs.onUpdated.removeListener(onUpd);
              setTimeout(resolve, 1200);
            };
            const onUpd = function (id, info) {
              if (id === tabId && info.status === 'complete') finish();
            };
            const t = setTimeout(finish, 7000);
            chrome.tabs.onUpdated.addListener(onUpd);
            chrome.tabs.get(tabId, function (tab) {
              if (chrome.runtime && chrome.runtime.lastError) {
                console.warn('[SorarePilot BG] tabs.get lastError:', chrome.runtime.lastError.message);
                finish();
                return;
              }
              if (tab && tab.status === 'complete') finish();
            });
          });
        };

        const existing =
          tabs && tabs.length > 0
            ? tabs.find(function (t) {
                return t && t.active && typeof t.url === 'string' && t.url.indexOf('/missions/') !== -1;
              }) ||
              tabs.find(function (t) {
                return typeof t.url === 'string' && t.url.indexOf('/missions/') !== -1;
              }) ||
              tabs.find(function (t) {
                return t && t.active;
              }) ||
              tabs[0]
            : null;

        if (existing) {
          const alreadyOnTarget =
            existing.url && existing.url.indexOf(flow === 'sales' ? '/my-club/cards' : '/missions/') !== -1;
          if (alreadyOnTarget) {
            chrome.tabs.update(existing.id, { active: true }, function () {});
            setTimeout(function () {
              processNext();
            }, 400);
          } else {
            chrome.tabs.update(existing.id, { url: u, active: true }, function (updatedTab) {
              const tid = (updatedTab && updatedTab.id) || existing.id;
              waitTabReady(tid).then(function () {
                processNext();
              });
            });
          }
        } else {
          chrome.tabs.create({ url: u, active: true }, function (createdTab) {
            const tid = createdTab && createdTab.id;
            if (tid) {
              waitTabReady(tid).then(function () {
                processNext();
              });
            } else {
              setTimeout(function () {
                processNext();
              }, 1800);
            }
          });
        }
      });
    } else {
      processNext();
    }
    sendResponse({ ok: true, state: queueState });
    return true;
  }

  if (msg.type === 'PAUSE_QUEUE') {
    if (queueState.mode === 'running') {
      queueState.mode = 'paused';
      syncState('Coda in pausa');
    }
    sendResponse({ ok: true, state: queueState });
    return true;
  }

  if (msg.type === 'RESUME_QUEUE') {
    if (queueState.mode === 'paused') {
      queueState.mode = 'running';
      syncState('Coda ripresa');
      processNext();
    }
    sendResponse({ ok: true, state: queueState });
    return true;
  }

  if (msg.type === 'STOP_QUEUE') {
    clearTimeout(timerId);
    queueState.mode = 'stopped';
    queueState.currentItem = null;
    syncState('Coda interrotta');
    sendResponse({ ok: true, state: queueState });
    return true;
  }
});
