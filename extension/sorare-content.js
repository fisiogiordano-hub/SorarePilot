(function () {
  if (window.__SORAREPILOT_CONTENT_LOADED__) return;
  window.__SORAREPILOT_CONTENT_LOADED__ = true;

  let timeoutId = null;
  let intervalId = null;
  let lastPayload = '';

  function isContextValid() {
    try {
      return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function stopLoops() {
    if (timeoutId !== null) { clearTimeout(timeoutId); timeoutId = null; }
    if (intervalId !== null) { clearInterval(intervalId); intervalId = null; }
  }

  function safeSendMessage(payload, callback) {
    if (!isContextValid()) {
      stopLoops();
      return false;
    }
    try {
      if (typeof callback === 'function') {
        chrome.runtime.sendMessage(payload, (resp) => {
          if (!isContextValid()) { stopLoops(); return; }
          if (chrome.runtime && chrome.runtime.lastError) {
            callback({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          callback(resp);
        });
      } else {
        const p = chrome.runtime.sendMessage(payload);
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      return true;
    } catch {
      stopLoops();
      return false;
    }
  }

  function isNoiseLine(line) {
    const s = String(line || '').trim();
    if (!s || s.length <= 2) return true;
    if (/^[0-9.,]+$/.test(s)) return true;
    if (/^[?+\-]+$/.test(s)) return true;
    if (/^(LIMITED|RARE|SUPER\s*RARE|UNIQUE|COMMON|GIOCA|PLAY|GIORNALIERO|DAILY|SERIE|SERIES|SETTIMANALE|WEEKLY)$/i.test(s)) return true;
    if (/^(Ottieni premi|Claim rewards?|Seleziona|Select|Formazioni|Il mio club|Scouting|Vendite|Crafting|Home|Missioni|Missioni giornaliere|Missioni di collezione)$/i.test(s)) return true;
    if (/^\d+([.,]\d+)?\s*(ETH|EUR|USD|\$|\u20AC|pts?|punti|giorni(\s+rimasti)?|ore|minuti)?$/i.test(s.trim())) return true;
    if (/\b(eth|eur|usd|giorni\s+rimasti|sostituisci\s+slot|incompleta|completata|connesso|live)\b/i.test(s)) return true;
    if (/^(MLS|K League 1|J1 League)(\s+(Limited|Rare|Super Rare|Unique|Common))?$/i.test(s)) return true;
    if (/^(Premio|Crea\s+formazione|Mancata\b.*)$/i.test(s)) return true;
    return false;
  }

  function looksLikeMissionText(txt) {
    const t = String(txt || '').trim();
    if (t.length < 4 || t.length > 240) return false;
    if (/^\d+([.,]\d+)?\s*(eth|eur|usd|giorni|ore|min)/i.test(t)) return false;
    return true;
  }

  function isOfficialMissionPair(title, desc) {
    const t = String(title || '').trim();
    const d = String(desc || '').trim();
    if (!t || !d || t.length < 4 || t.length > 80 || d.length < 18) return false;
    if (/^[A-Z0-9_-]{2,8}$/.test(t)) return false;
    if (/^(premio|crea\s+formazione|richiesto|incompleta|completata|mancata)$/i.test(t)) return false;
    if (/^(mancata|richiesto|incompleta|completata)\b/i.test(d)) return false;
    const hasTitleStructure =
      /\s+-\s+/.test(t) ||
      /[a-z].*\s+.*[a-z]/.test(t);
    const hasMissionMechanics =
      /\b(classic|scegli\s+un\s+giocatore|select|pick|earn|vinci|essence|shard|esp|xp|clues|punti|points|partite|matches|intercett\w*|assist\w*|tackle\w*|dribbling\w*|decisive)\b/i.test(d);
    return hasTitleStructure && hasMissionMechanics;
  }
  function extractFromLines(lines) {
    const missions = [];
    const seen = new Set();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isNoiseLine(line)) continue;
      const next = lines[i + 1] || '';
      const isShortTitle =
        line.length >= 3 &&
        line.length <= 80 &&
        !/[.!?:]$/.test(line) &&
        !/^(earn|vinci|scegli|select|pick|classic|totalizza|gioca|play|ottieni premi|claim)\b/i.test(line);

      if (isShortTitle && next.length >= 6 && !isNoiseLine(next) && looksLikeMissionText(next) && isOfficialMissionPair(line, next)) {
        const key = line.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          missions.push({ titolo: line, descrizione: next });
        }
        i += 1;
      } else if (
        missions.length > 0 &&
        line.length >= 8 &&
        !isNoiseLine(line) &&
        looksLikeMissionText(line) &&
        !/(limited|league|serie)\s+(limited|league|serie)/i.test(line)
      ) {
        missions[missions.length - 1].descrizione += ` ${line}`;
      }
    }
    return missions;
  }

  function scrapeDailyMissions() {
    if (!document.body) return [];
    if (/\/(oauth|authorize|login|signin)\b/i.test(location.pathname || '') || /desidera accedere al tuo account sorare|wants to access your sorare account/i.test(document.body.innerText || '')) {
      return [];
    }
    const bodyText = document.body.innerText || '';
    if (!bodyText) return [];

    const rawLines = bodyText
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const startIdx = rawLines.findIndex((l) => /^(giornaliero|daily(\s+missions?)?|missioni\s+giornaliere)$/i.test(l));
    const afterStart = startIdx >= 0 ? rawLines.slice(startIdx + 1) : rawLines;
    const endRelIdx = afterStart.findIndex((l) => /^(settimanale|weekly)(\s+missions?)?$/i.test(l));
    const sectionLines = (endRelIdx === -1 ? afterStart : afterStart.slice(0, endRelIdx)).filter(
      (l) => !isNoiseLine(l)
    );

    return extractFromLines(sectionLines);
  }

  function pushMissions(force = false, emitEvent = true) {
    if (!isContextValid()) {
      stopLoops();
      return [];
    }
    const missioni = scrapeDailyMissions();
    const serialized = JSON.stringify(missioni);
    if (missioni.length > 0 && (force || serialized !== lastPayload)) {
      lastPayload = serialized;
      if (emitEvent) {
        safeSendMessage({
          type: 'MISSIONS_SCRAPED',
          url: location.href,
          missioni
        });
      }
    }
    return missioni;
  }

  timeoutId = setTimeout(() => pushMissions(false, true), 1500);
  intervalId = setInterval(() => {
    if (!isContextValid()) { stopLoops(); return; }
    pushMissions(false, true);
  }, 5000);

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!isContextValid()) { stopLoops(); return; }
      if (!msg) return;

      if (msg.type === 'SCRAPE_MISSIONS_NOW') {
        const missioni = pushMissions(true, false);
        sendResponse({ ok: true, missioni });
        return true;
      }

      if (msg.type === 'SUBMIT_MISSION_ITEM') {
        window.dispatchEvent(
          new CustomEvent('SORAREPILOT_EXT_SUBMIT_ITEM', {
            detail: { flow: msg.flow, item: msg.item }
          })
        );
        sendResponse({ ok: true, dispatched: true, url: location.href });
        return true;
      }
    });
  }

  function normText(v) {
    return String(v || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isVisibleEl(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findMissionTrigger(missionTitle) {
    const targetNorm = normText(missionTitle);
    if (!targetNorm) return null;
    const nodes = Array.from(document.querySelectorAll('a, button, [role="button"], h1, h2, h3, h4, div'));
    for (const el of nodes) {
      if (!isVisibleEl(el)) continue;
      const txt = normText(el.innerText || '');
      if (!txt || txt.length > 320) continue;
      if (txt === targetNorm || txt.includes(targetNorm)) {
        const container = el.closest('a, button, [role="button"]') || el;
        const innerBtn = container.querySelector('button:not([disabled]), [role="button"]');
        return innerBtn && isVisibleEl(innerBtn) ? innerBtn : container;
      }
    }
    return null;
  }

  const blockedCardKeys = new Set();
  let lastClickedCardKey = null;

  function selectTargetPlayers(cards, clickedSet) {
    if (!Array.isArray(cards) || cards.length === 0) return 0;

    const bodyText = normText((document.body && document.body.innerText) || '');
    const pickerConflict =
      bodyText.includes("can't pick a card used in a picker") ||
      bodyText.includes('cant pick a card used in a picker') ||
      bodyText.includes('used in a picker') ||
      bodyText.includes('utilizzato in una missi');

    if (pickerConflict && lastClickedCardKey) {
      blockedCardKeys.add(lastClickedCardKey);
      clickedSet.delete(lastClickedCardKey);
      lastClickedCardKey = null;
    }

    let newlySelected = 0;
    const candidates = Array.from(document.querySelectorAll('button, [role="button"], [role="option"], tr, li, a, div'));

    for (const c of cards) {
      const key = normText((c && (c.id || c.slug || c.name)) || '');
      if (!key || clickedSet.has(key) || blockedCardKeys.has(key)) continue;

      const nameNorm = normText(c && c.name);
      const slugNorm = normText(c && c.slug);
      const idNorm = normText(c && c.id);
      if (!nameNorm && !slugNorm && !idNorm) continue;

      const matchEl = candidates.find((el) => {
        if (!isVisibleEl(el)) return false;
        if (el.tagName === 'BUTTON' && el.disabled) return false;
        if (String(el.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
        const txt = normText(el.innerText || '');
        if (txt.includes('used in a picker') || txt.includes('utilizzato in una missi')) return false;
        const href = normText(el.getAttribute('href') || '');
        const dataId = normText(el.getAttribute('data-testid') || el.getAttribute('data-card-id') || '');
        const hitName = nameNorm && txt.includes(nameNorm) && txt.length < 240;
        const hitSlug = slugNorm && (href.includes(slugNorm) || txt.includes(slugNorm));
        const hitId = idNorm && (dataId.includes(idNorm) || href.includes(idNorm));
        return Boolean(hitName || hitSlug || hitId);
      });

      if (matchEl) {
        const target = matchEl.closest('button, [role="button"], [role="option"], a') || matchEl;
        if (target.tagName === 'BUTTON' && target.disabled) {
          blockedCardKeys.add(key);
          continue;
        }
        target.click();
        clickedSet.add(key);
        lastClickedCardKey = key;
        newlySelected += 1;
        break;
      }
    }
    return newlySelected;
  }

    function selectFallbackCards(clickedSet, maxPick = 3) {
    if (!clickedSet || clickedSet.size >= maxPick) return 0;
    const modals = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl);
    const scope = modals.length > 0 ? modals[modals.length - 1] : document;
    const rawEls = Array.from(scope.querySelectorAll('button, [role="button"], [role="option"], [class*="card"], [class*="Card"], div'));

    const cardEls = rawEls.filter((el) => {
      if (!isVisibleEl(el)) return false;
      if (el.tagName === 'BUTTON' && el.disabled) return false;
      if (String(el.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 80 || rect.width > 360 || rect.height < 110 || rect.height > 460) return false;
      const txt = normText(el.innerText || '');
      if (!txt || txt.length > 220) return false;
      if (txt.includes('used in a picker') || txt.includes('utilizzato in una missi')) return false;
      if (/^(conferma|confirm|annulla|cancel|chiudi|close|cerca|search|filtra|filter)$/.test(txt)) return false;
      const hasImg = Boolean(el.querySelector('img'));
      const hasStats = /\b(ds|l\d+|limited|rare|super rare|unique)\b/.test(txt);
      return hasImg && hasStats;
    });

    let picked = 0;
    for (const el of cardEls) {
      if (clickedSet.size >= maxPick) break;
      const lines = (el.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
      const label = normText(lines[0] || '');
      const key = label || ('fb_' + clickedSet.size + '_' + Math.round(el.getBoundingClientRect().left) + '_' + Math.round(el.getBoundingClientRect().top));
      if (clickedSet.has(key) || blockedCardKeys.has(key)) continue;
      const target = el.closest('button, [role="button"], [role="option"]') || el;
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      target.click();
      clickedSet.add(key);
      lastClickedCardKey = key;
      picked += 1;
      console.log('[SorarePilot Ext] Fallback cliccata carta:', key);
    }
    return picked;
  }

  function findSubmitButton(flow) {
    const btns = Array.from(document.querySelectorAll('button, [role="button"]')).filter((b) => {
      if (!isVisibleEl(b)) return false;
      if (b.tagName === 'BUTTON' && b.disabled) return false;
      if (b.getAttribute('aria-disabled') === 'true') return false;
      return true;
    });
    const pattern =
      flow === 'sales'
        ? /^(sell|list|relist|vendi|rimetti in vendita|metti in vendita|submit|confirm|invia|salva|conferma)$/i
        : /^(submit|confirm|invia|salva|conferma|gioca|play|invia formazione|conferma squadra|salva missione|conferma selezione)(\b.*)?$/i;
    return (
      btns.find((b) => {
        const label = ((b.innerText || b.getAttribute('aria-label') || '')).trim();
        return pattern.test(label);
      }) || null
    );
  }

    function findModalConfirmButton() {
    const modals = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl);
    const scope = modals.length > 0 ? modals[modals.length - 1] : document;
    const btns = Array.from(scope.querySelectorAll('button, [role="button"]')).filter((b) => {
      if (!isVisibleEl(b)) return false;
      if (b.tagName === 'BUTTON' && b.disabled) return false;
      if (String(b.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
      return true;
    });
    return (
      btns.find((b) => /^(conferma|confirm|select|scegli)$/i.test(((b.innerText || b.getAttribute('aria-label') || '')).trim())) ||
      null
    );
  }

  function clickNextEmptySlot() {
    const slots = Array.from(document.querySelectorAll('button, [role="button"], div')).filter((el) => {
      if (!isVisibleEl(el)) return false;
      if (el.tagName === 'BUTTON' && el.disabled) return false;
      const txt = ((el.innerText || el.getAttribute('aria-label') || '')).trim();
      if (!txt) return false;
      if (/^\+$/.test(txt)) return true;
      if (/\+\s*(sostituisci\s*slot|aggiungi\s*slot|slot\s*[1-5])/i.test(txt)) return true;
      return false;
    });
    for (const s of slots) {
      const target = s.closest('button, [role="button"]') || s;
      if (target && !(target.tagName === 'BUTTON' && target.disabled)) {
        target.click();
        return true;
      }
    }
    return false;
  }

  window.addEventListener('SORAREPILOT_EXT_SUBMIT_ITEM', (ev) => {
    blockedCardKeys.clear();
    lastClickedCardKey = null;
    const d = ev && ev.detail ? ev.detail : {};
    const item = d.item || {};
    const missionObj = item && typeof item === 'object' && item.mission ? item.mission : item;
    const missionTitle = (missionObj && missionObj.title) || item.label || '';
    const rawCards =
      (Array.isArray(missionObj && missionObj.cards) && missionObj.cards) ||
      (Array.isArray(item && item.cards) && item.cards) ||
      (Array.isArray(d && d.cards) && d.cards) ||
      [];
    const cards = rawCards;
    const itemLabel =
      typeof d.item === 'string'
        ? d.item
        : missionTitle || (item && (item.name || item.slug || item.id)) || JSON.stringify(d.item || {});

    const missionsListUrl = 'https://sorare.com/it/football/play/missions/play/limited';
    const onMissionsPage = typeof location !== 'undefined' && location.href && location.href.indexOf('/missions/play/limited') !== -1;
    let triggerClicked = false;
    let attempts = 0;
    const maxAttempts = 24;
    const clickedCards = new Set();

    const step = () => {
      attempts += 1;
      if (attempts === 1 || attempts === 4) {
        console.log('[SorarePilot Ext] step', { attempts, url: location.href, missionTitle, triggerClicked, clicked: clickedCards.size });
      }
      if (!triggerClicked) {
        const trigger = findMissionTrigger(missionTitle);
        if (trigger) {
          trigger.click();
          triggerClicked = true;
        } else if (!onMissionsPage && attempts === 1) {
          location.href = missionsListUrl;
        }
      }

      let selectedNow = selectTargetPlayers(cards, clickedCards);
      if (selectedNow === 0 && clickedCards.size === 0 && attempts >= 3 && typeof selectFallbackCards === 'function') {
        selectedNow = selectFallbackCards(clickedCards, 3);
      }
      const modalConfirm = findModalConfirmButton();

      if (modalConfirm && (selectedNow > 0 || clickedCards.size > 0)) { console.log('[SorarePilot Ext] click modalConfirm:', (modalConfirm.innerText || modalConfirm.textContent || '').trim());
        modalConfirm.click();
      } else if (selectedNow === 0 && clickedCards.size < 3) {
        clickNextEmptySlot();
      }

      const desiredCount = Array.isArray(cards) && cards.length > 0 ? Math.min(cards.length, 3) : 1;
      const submitBtn = clickedCards.size >= 1 && (clickedCards.size >= desiredCount || attempts >= maxAttempts - 2) ? findSubmitButton(d.flow) : null;

      if (submitBtn) { console.log('[SorarePilot Ext] click submitBtn:', (submitBtn.innerText || submitBtn.textContent || '').trim()); } if ((submitBtn && clickedCards.size >= 1) || attempts >= maxAttempts) {
        console.log(
          '[SorarePilot Ext] Missione:',
          itemLabel,
          '| tentativi:',
          attempts,
          '| triggerClicked:',
          triggerClicked,
          '| carte disp:',
          Array.isArray(cards) ? cards.length : 0,
          '| carte cliccate:',
          clickedCards.size,
          '| submitBtn:',
          Boolean(submitBtn)
        );
        if (submitBtn) {
          submitBtn.click();
        } else {
          console.debug('[SorarePilot Ext] Nessun pulsante compatibile nella vista corrente per:', itemLabel);
        }
        return;
      }

      setTimeout(step, 450);
    };

    setTimeout(step, 300);
  });
})();
