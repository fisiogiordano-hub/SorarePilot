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
  function isMissionActionLabel(line) {
    const s = String(line || '').trim();
    if (!s) return false;
    return /^(applica\s+una\s+skin(\s+alla\s+carta)?|aggiungi\s+una\s+skin|apply\s+(a\s+)?skin|add\s+(a\s+)?skin|sostituisci\s+slot\s*\d+|replace\s+slot\s*\d+|riscatta|claim|apri|open|gioca|play)$/i.test(s);
  }


  function isNoiseLine(line) {
    const s = String(line || '').trim();
    if (!s || s.length <= 2) return true;
    if (/^[0-9.,]+$/.test(s)) return true;
    if (/^[?+\-]+$/.test(s)) return true;
    if (/^(LIMITED|RARE|SUPER\s*RARE|UNIQUE|COMMON|GIOCA|PLAY|GIORNALIERO|DAILY|SERIE|SERIES|SETTIMANALE|WEEKLY)$/i.test(s)) return true;
    if (/^(Ottieni premi|Claim rewards?|Seleziona|Select|Formazioni|Il mio club|Scouting|Vendite|Crafting|Home|Missioni|Missioni giornaliere|Missioni di collezione)$/i.test(s)) return true;
    if (/^\d+([.,]\d+)?\s*(ETH|EUR|USD|\$|\u20AC|giorni\s+rimasti)$/i.test(s.trim())) return true;
    if (/\b(eth|eur|usd|giorni\s+rimasti|sostituisci\s+slot|incompleta|completata|connesso|live)\b/i.test(s)) return true;
    if (/^(MLS|K League 1|J1 League)(\s+(Limited|Rare|Super Rare|Unique|Common))?$/i.test(s)) return true;
    if (/^(Premio|Crea\s+formazione|Mancata\b.*)$/i.test(s)) return true;
    return false;
  }

  function looksLikeMissionText(txt) {
    const t = String(txt || '').trim();
    if (t.length < 4 || t.length > 300) return false;
    if (/^\d+([.,]\d+)?\s*(eth|eur|usd|giorni|ore|min)/i.test(t)) return false;
    return true;
  }

  function isOfficialMissionPair(title, desc) {
    const t = String(title || '').trim();
    const d = String(desc || '').trim();
    if (!t || !d || t.length < 3 || t.length > 100 || d.length < 6) return false;
    if (/^[A-Z0-9_-]{2,8}$/.test(t)) return false;
    if (/^(premio|crea\s+formazione|richiesto|incompleta|completata|mancata)$/i.test(t)) return false;
    if (/^(mancata|richiesto|incompleta|completata)\b/i.test(d)) return false;
    return true;
  }
  function isOtherSectionOrCompetitionLine(line) {
    const s = String(line || '').trim();
    if (!s) return false;
    if (/^(settimanale|weekly)(\s+missions?)?$/i.test(s)) return true;
    if (/^(missioni\s+di\s+collezione|collection\s+missions?|competizioni?\s+speciali?|special\s+competitions?)$/i.test(s)) return true;
    if (/\b(competizione\s+speciale|special\s+competition|totalizza\s+\d+|nella\s+mls\s+limited|k-league\s+1\s+limited|fr\s+richiesto|richiesto)\b/i.test(s)) return true;
    if (/^[A-Z0-9_-]{2,8}(\s+[A-Z0-9_-]{2,12}){1,4}$/.test(s)) return true;
    return false;
  }

  function cleanMissionDescription(desc) {
    let d = String(desc || '').replace(/\s+/g, ' ').trim();
    if (!d) return '';
    // Taglia eventuali frasi o badge concatenati provenienti dal resto della pagina
    d = d.replace(/\s+(?:Totalizza\s+\d+.*|Competizione\s+Speciale\s+.*|Special\s+Competition\s+.*|FR\s+RICHIESTO\b.*|\bESDE\b.*)$/i, '').trim();
    d = d.replace(/(?:\s+\b[A-Z]{2,6}\b){2,}$/, '').trim();
    return d;
  }

  function extractFromLines(lines) {
    const missions = [];
    const seen = new Set();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isOtherSectionOrCompetitionLine(line)) continue;
      if (isNoiseLine(line)) continue;
      let next = lines[i + 1] || '';
      while (next && isMissionActionLabel(next) && i + 2 < lines.length) { i += 1; next = lines[i + 1] || ''; }
      if (isOtherSectionOrCompetitionLine(next)) continue;

      const isShortTitle =
        line.length >= 3 &&
        line.length <= 80 &&
        !/[.!?:]$/.test(line) &&
        !/^(earn|vinci|scegli|select|pick|classic|totalizza|gioca|play|ottieni premi|claim)\b/i.test(line);

      if (isShortTitle && next.length >= 6 && !isNoiseLine(next) && looksLikeMissionText(next) && isOfficialMissionPair(line, next)) {
        const key = line.toLowerCase();
        const cleanedDesc = cleanMissionDescription(next);
        if (!seen.has(key) && cleanedDesc) {
          seen.add(key);
          missions.push({ titolo: line, descrizione: cleanedDesc });
        }
        i += 1;
      }
      // Non concateniamo righe successive non appartenenti direttamente alla descrizione iniziale della missione
      // per evitare di trascinare dentro requisiti di altre competizioni o blocchi sottostanti.
    }
    return missions;
  }

  function scrapeDailyMissions() {
    if (!/\/missions(\b|\/|\?|$)/i.test(location.pathname || "")) return [];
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
    const endRelIdx = afterStart.findIndex((l) =>
      /^(settimanale|weekly)(\s+missions?)?$/i.test(l) ||
      /^(missioni\s+di\s+collezione|collection\s+missions?|competizioni?\s+speciali?|special\s+competitions?)$/i.test(l)
    );
    const sectionLines = (endRelIdx === -1 ? afterStart : afterStart.slice(0, endRelIdx)).filter(
      (l) => !isNoiseLine(l) && !isMissionActionLabel(l) && !isOtherSectionOrCompetitionLine(l)
    );

    console.log('[SorarePilot Scrape]', { startIdx, endRelIdx, sectionSample: sectionLines.slice(0, 12) });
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
        console.log('[SorarePilot Ext] SUBMIT_MISSION_ITEM received on', location.href, msg.item);
        window.__sorareMissionFinished = false;
        window.__sorareConfirmClickedOnce = false;
        window.__sorareNoMoreCards = false;
        window.__sorareSlotStreak = 0;
        window.__sorareLastSlotKey = '';
        window.__sorareRunToken = (Number(window.__sorareRunToken || 0) + 1);
        window.dispatchEvent(
          new CustomEvent('SORAREPILOT_EXT_SUBMIT_ITEM', {
            detail: { flow: msg.flow, item: msg.item, runToken: window.__sorareRunToken }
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

    function findInteractiveCardTarget(el) {
    if (!el) return null;
    if (el.matches('button:not([disabled]), [role="button"], [role="option"], a[href]')) return el;
    const innerBtn = el.querySelector('button:not([disabled]), [role="button"], [role="option"]');
    if (innerBtn) {
      const r = innerBtn.getBoundingClientRect();
      if (r.width >= 36 && r.height >= 28) return innerBtn;
    }
    const parentBtn = el.closest('button:not([disabled]), [role="button"], [role="option"], a[href]');
    if (parentBtn) {
      const pr = parentBtn.getBoundingClientRect();
      if (pr.width >= 36 && pr.height >= 28 && pr.width <= 520 && pr.height <= 420) return parentBtn;
    }
    const rEl = el.getBoundingClientRect();
    if (rEl.width >= 36 && rEl.height >= 28 && rEl.width <= 520 && rEl.height <= 320) return el;
    return null;
  }
  function triggerRealClick(el) {
    if (!el) return false;
    const btn = el.matches('button, [role="button"], a, [role="option"]')
      ? el
      : (el.querySelector('button:not([disabled]), [role="button"]') || el.closest('button:not([disabled]), [role="button"], [role="option"], a') || el);
    if (!btn) return false;
    if (btn.tagName === 'BUTTON' && btn.disabled) return false;
    try { btn.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch {}
    const rect = btn.getBoundingClientRect();
    const cx = Math.max(1, Math.round(rect.left + rect.width / 2));
    const cy = Math.max(1, Math.round(rect.top + rect.height / 2));
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy };
    try { btn.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, opts, { pointerId: 1, pointerType: 'mouse', isPrimary: true }))); } catch {}
    try { btn.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { btn.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, opts, { pointerId: 1, pointerType: 'mouse', isPrimary: true }))); } catch {}
    try { btn.dispatchEvent(new MouseEvent('mouseup', opts)); } catch {}
    try { btn.click(); } catch {}
    return true;
  }
  function isVisibleEl(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isSeriesOrCompetitionBlock(textNorm) {
    if (!textNorm) return false;
    return /\b(hot streak|serie della gw|competizione speciale|special competition|mls limited|k league 1 limited|j1 league limited)\b/.test(textNorm);
  }

  function findMissionTrigger(missionTitle) {
    const targetNorm = normText(missionTitle);
    if (!targetNorm) return null;

    const nodes = Array.from(document.querySelectorAll('h1, h2, h3, h4, span, div, button, [role="button"], a'));
    for (const el of nodes) {
      if (!isVisibleEl(el)) continue;
      const txt = normText(el.innerText || '');
      if (!txt || txt.length > 220) continue;
      if (isSeriesOrCompetitionBlock(txt)) continue;

      if (txt === targetNorm || txt.includes(targetNorm)) {
        const cardRoot = el.closest('article, li, [role="region"], section') || el.parentElement && el.parentElement.parentElement;
        const cardTxt = normText((cardRoot && cardRoot.innerText) || '');
        if (cardTxt && cardTxt.length < 700 && isSeriesOrCompetitionBlock(cardTxt)) continue;

        const clickableAncestor = el.closest('button:not([disabled]), [role="button"], a[href*="/missions/"]');
        if (clickableAncestor && isVisibleEl(clickableAncestor)) {
          const ancTxt = normText(clickableAncestor.innerText || '');
          if (!isSeriesOrCompetitionBlock(ancTxt)) return clickableAncestor;
        }

        if (cardRoot) {
          const innerBtn = Array.from(cardRoot.querySelectorAll('button:not([disabled]), [role="button"], a')).find((b) => {
            if (!isVisibleEl(b)) return false;
            const bTxt = normText(b.innerText || b.getAttribute('aria-label') || '');
            if (isSeriesOrCompetitionBlock(bTxt)) return false;
            return /^(1|2|3|\+|slot\s*[1-5]|crea formazione|seleziona|select|gioca|play|sostituisci slot)$/i.test(bTxt) || (!bTxt && Boolean(b.querySelector('svg')));
          });
          if (innerBtn) return innerBtn;
        }

        if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || el.tagName === 'A') {
          return el;
        }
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
    const modals = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl);
    if (modals.length === 0 && !/decisivePlayerPicker|missions\/play/i.test(location.href)) return 0;
    const scope = modals.length > 0 ? modals[modals.length - 1] : (document.querySelector('main, [data-testid*="mission"], [class*="mission"]') || null);
    if (!scope) return 0;
    const candidates = Array.from(scope.querySelectorAll('button, [role="button"], [role="option"], tr, li, a, div'));

    for (const c of cards) {
      if (clickedSet.size >= 3) break;
      const key = normText((c && (c.id || c.slug || c.name)) || '');
      if (!key || clickedSet.has(key) || blockedCardKeys.has(key)) continue;

      const nameNorm = normText(c && c.name);
      const nameParts = nameNorm ? nameNorm.split(' ').filter((p) => p.length >= 3) : [];
      const lastNameNorm = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';
      const slugNorm = normText(c && c.slug);
      const idNorm = normText(c && c.id);
      if (!nameNorm && !slugNorm && !idNorm) continue;

      const matchEl = candidates.find((el) => {
        if (!isVisibleEl(el)) return false;
        if (el.tagName === 'BUTTON' && el.disabled) return false;
        if (String(el.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 50 || rect.width > 520 || rect.height < 40 || rect.height > 540) return false;
        const txt = normText(el.innerText || '');
        if (txt.includes('used in a picker') || txt.includes('utilizzato in una missi')) return false;
        const imgsAlt = normText(Array.from(el.querySelectorAll('img')).map((im) => im.getAttribute('alt') || '').join(' '));
        const aria = normText(el.getAttribute('aria-label') || el.getAttribute('title') || '');
        const href = normText(el.getAttribute('href') || '');
        const dataId = normText(el.getAttribute('data-testid') || el.getAttribute('data-card-id') || '');
        const combinedTxt = (txt + ' ' + imgsAlt + ' ' + aria).trim();
        const hitName = nameNorm && combinedTxt.includes(nameNorm) && combinedTxt.length < 320;
        const hitLastName = lastNameNorm && combinedTxt.includes(lastNameNorm) && combinedTxt.length < 240 && Boolean(el.querySelector('img'));
        const hitSlug = slugNorm && (href.includes(slugNorm) || combinedTxt.includes(slugNorm));
        const hitId = idNorm && (dataId.includes(idNorm) || href.includes(idNorm));
        return Boolean(hitName || hitLastName || hitSlug || hitId);
      });

      if (matchEl) {
        const target = matchEl.closest('button, [role="button"], [role="option"], a') || matchEl;
        if (target.tagName === 'BUTTON' && target.disabled) {
          blockedCardKeys.add(key);
          continue;
        }
        triggerRealClick(target);
        clickedSet.add(key);
        lastClickedCardKey = key;
        newlySelected += 1;
        console.log('[SorarePilot Ext] Selezionata carta target:', c.name || key);
        break;
      }
    }
    return newlySelected;
  }

  function selectFallbackCards(clickedSet, maxPick = 3) {
    if (!clickedSet || clickedSet.size >= maxPick) return 0;
    const modals = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl);
    if (modals.length === 0 && !/decisivePlayerPicker|missions\/play/i.test(location.href)) return 0;
    const scope = modals.length > 0 ? modals[modals.length - 1] : (document.querySelector('main, [data-testid*="mission"], [class*="mission"]') || null);
    if (!scope) return 0;
    const rawEls = Array.from(scope.querySelectorAll('button, [role="button"], [role="option"], [class*="card"], [class*="Card"], li, div')).filter((el) => {
      const txt = normText(el.innerText || '');
      const cls = normText(el.className || '');
      if (/hotstreak|hot-streak|streak/.test(cls) || /\b(hot\s*streak|serie\s*vincente)\b/.test(txt)) return false;
      return true;
    });

    const mTypeRaw = String((typeof missionObj !== 'undefined' && missionObj && missionObj.type) || (typeof item !== 'undefined' && item && item.type) || (typeof d !== 'undefined' && d && d.type) || '').toUpperCase();
    const mContextText = normText(String((typeof missionTitle !== 'undefined' ? missionTitle : '') + ' ' + ((typeof missionObj !== 'undefined' && missionObj && (missionObj.description || missionObj.descrizione)) || '')));
    const missionKind =
      mTypeRaw.includes('GOAL') || /\b(gol|goal|scoring|marcat)\b/.test(mContextText) ? 'GOALS' :
      mTypeRaw.includes('PASS') || /\b(passagg|pass)\b/.test(mContextText) ? 'PASSES' :
      mTypeRaw.includes('TACKL') || /\b(tackle|contrasti|intercett)\b/.test(mContextText) ? 'TACKLES' :
      'DECISIVE';

    const parseStat = (txt, re) => {
      const m = txt.match(re);
      return m ? parseFloat(String(m[1]).replace(',', '.')) || 0 : 0;
    };

    const isOtherDayExplicit = (txt) => {
      if (/\b(ieri|yesterday|domani|tomorrow)\b/.test(txt)) return true;
      const isoDates = txt.match(/\b202\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g) || [];
      if (isoDates.some((dt) => dt !== '2026-12-07')) return true;
      const slashDates = txt.match(/\b(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])\/202\d\b/g) || [];
      if (slashDates.some((dt) => {
        const parts = dt.split('/').map((x) => parseInt(x, 10));
        return !(parts[0] === 7 && parts[1] === 12 && parts[2] === 2026);
      })) return true;
      return false;
    };

    const scoreCardEl = (el) => {
      const rawTxt = String(el.innerText || '');
      const txt = normText(rawTxt);
      let pos = '';
      if (/\b(forward|attaccante|fwd|st|fw)\b/.test(txt)) pos = 'Forward';
      else if (/\b(midfielder|centrocampista|mid|cm|cam|cdm)\b/.test(txt)) pos = 'Midfielder';
      else if (/\b(defender|difensore|def|cb|lb|rb)\b/.test(txt)) pos = 'Defender';
      else if (/\b(goalkeeper|portiere|gk)\b/.test(txt)) pos = 'Goalkeeper';

      const l5 = parseStat(txt, /\bl\s*5\b[^0-9]*([0-9]+(?:[.,][0-9]+)?)/);
      const l10 = parseStat(txt, /\bl\s*10\b[^0-9]*([0-9]+(?:[.,][0-9]+)?)/);
      const ds = parseStat(txt, /\bds\b[^0-9]*([0-9]+(?:[.,][0-9]+)?)/);
      const pct = parseStat(txt, /([0-9]+(?:[.,][0-9]+)?)\s*%/);
      const isHome = /\b(casa|home|vs\.?)\b/.test(txt) && !/\b(trasferta|away)\b/.test(txt);
      const hasToday = /\b(oggi|today|2026-12-07|07\/12\/2026)\b/.test(txt) || /\b[012]?\d:[0-5]\d\b/.test(txt);

      let score = 0;
      if (isHome) score += 30;
      if (hasToday) score += 25;

      if (missionKind === 'GOALS') {
        if (pos === 'Forward') score += 100;
        else if (pos === 'Midfielder') score += 40;
        else if (pos === 'Goalkeeper') score -= 200;
      } else if (missionKind === 'PASSES') {
        if (pos === 'Defender') score += 100;
        else if (pos === 'Midfielder') score += 40;
      } else if (missionKind === 'TACKLES') {
        if (pos === 'Defender' || pos === 'Midfielder') score += 90;
        else score += 10;
      } else {
        score += (l5 > 0 ? l5 : pct) * 2;
      }

      score += l10 * 0.4 + l5 * 0.6 + ds * 0.5 + pct * 0.3;
      return { score, l5: l5 || pct || ds };
    };

    const cardEls = rawEls.filter((el) => {
      if (!isVisibleEl(el)) return false;
      if (el.tagName === 'BUTTON' && el.disabled) return false;
      if (String(el.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 70 || rect.width > 380 || rect.height < 100 || rect.height > 500) return false;
      const txt = normText(el.innerText || '');
      if (!txt || txt.length > 260) return false;
      if (isOtherDayExplicit(txt)) return false;
      if (txt.includes('used in a picker') || txt.includes('utilizzato in una missi')) return false;
      if (/^(conferma|confirm|annulla|cancel|chiudi|close|cerca|search|filtra|filter)$/.test(txt)) return false;
      const hasImg = Boolean(el.querySelector('img'));
      const hasStats = /\b(ds|l\d+|limited|rare|super rare|unique)\b/.test(txt) || /%/.test(txt) || /\b[012]?\d:[0-5]\d\b/.test(txt);
      return hasImg && hasStats;
    });

    const dedupedMap = new Map();
    for (const el of cardEls) {
      const r = el.getBoundingClientRect();
      const lines = (el.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
      const nameCandidate = lines.find(l => !/^\.{2,}$/.test(l) && !/^(ds|l\d+|\d+%|\d{1,2}:\d{2})$/i.test(l)) || lines[0] || '';
      const posKey = Math.round(r.left / 25) + '_' + Math.round(r.top / 25);
      const meta = scoreCardEl(el);
      const prev = dedupedMap.get(posKey);
      if (!prev || meta.score > prev.meta.score) {
        dedupedMap.set(posKey, { el, meta, nameCandidate });
      }
    }

    const scoredCards = Array.from(dedupedMap.values())
      .sort((a, b) => b.meta.score !== a.meta.score ? b.meta.score - a.meta.score : b.meta.l5 - a.meta.l5);

    let picked = 0;
    for (const entry of scoredCards) {
      if (clickedSet.size >= maxPick) break;
      const el = entry.el;
      const label = normText(entry.nameCandidate);
      const r = el.getBoundingClientRect();
      const key = (label ? label + '_' : '') + Math.round(r.left) + '_' + Math.round(r.top);
      const alreadySamePlayer = label && Array.from(clickedSet).some(k => k.startsWith(label + '_'));
      if (clickedSet.has(key) || blockedCardKeys.has(key) || alreadySamePlayer) continue;
      const target = el.closest('button, [role="button"], [role="option"]') || el;
      if (target.tagName === 'BUTTON' && target.disabled) continue;
      triggerRealClick(target);
      clickedSet.add(key);
      lastClickedCardKey = key;
      picked += 1;
      console.log('[SorarePilot Ext] Fallback cliccata carta:', key, 'score:', entry.meta.score.toFixed(1));
      break;
    }
    if (picked === 0 && clickedSet.size < maxPick) {
      for (const k of Array.from(clickedSet)) {
        if (String(k).startsWith('fb_') || /^\d+_/.test(String(k)) || /\d+_\d+$/.test(String(k))) {
          clickedSet.delete(k);
          break;
        }
      }
    }
    return picked;
  }

  function findSubmitButton(flow) {
    const openModals = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl);
    if (openModals.length > 0) return null;

    const btns = Array.from(document.querySelectorAll('button, [role="button"]')).filter((b) => {
      if (!isVisibleEl(b)) return false;
      if (b.tagName === 'BUTTON' && b.disabled) return false;
      if (b.getAttribute('aria-disabled') === 'true') return false;
      if (b.closest('[role="dialog"], .modal, [aria-modal="true"]')) return false;
      return true;
    });
    const pattern =
      flow === 'sales'
        ? /^(sell|list|relist|vendi|rimetti in vendita|metti in vendita|submit|confirm|invia|salva|conferma)$/i
        : /^(submit|confirm|invia|salva|conferma|gioca|play|schiera|applica|avvia|save|apply|start|invia formazione|conferma squadra|salva missione|conferma selezione|salva e invia|conferma e invia)(\b.*)?$/i;
    return (
      btns.find((b) => {
        const label = ((b.innerText || b.getAttribute('aria-label') || '')).trim();
        return pattern.test(label);
      }) || null
    );
  }

    function findModalConfirmButton() {
    const modals = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl);
    if (modals.length === 0 && !/decisivePlayerPicker|missions\/play/i.test(location.href)) return 0;
    const scope = modals.length > 0 ? modals[modals.length - 1] : (document.querySelector('main, [data-testid*="mission"], [class*="mission"]') || null);
    if (!scope) return 0;
    const btns = Array.from(scope.querySelectorAll('button, [role="button"]')).filter((b) => {
      if (!isVisibleEl(b)) return false;
      if (b.tagName === 'BUTTON' && b.disabled) return false;
      if (String(b.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
      return true;
    });
    return (
      btns.find((b) => /^(conferma|confirm|select|scegli|applica|apply|salva|save|chiudi|close|done|fatto|aggiungi|add|avanti|next)(\\b.*)?$/i.test(((b.innerText || b.getAttribute('aria-label') || '')).trim())) ||
      null
    );
  }

  function clickNextEmptySlot() {
    if (typeof window.__sorareSlotStreak !== 'number') window.__sorareSlotStreak = 0;
    if (typeof window.__sorareLastSlotKey !== 'string') window.__sorareLastSlotKey = '';
    if (window.__sorareSlotStreak >= 6) return false;

    const candidates = Array.from(document.querySelectorAll('button, [role="button"], a, div')).filter((el) => {
      if (!isVisibleEl(el)) return false;
      if (el.tagName === 'BUTTON' && el.disabled) return false;
      if (String(el.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
      if (el.closest('[role="dialog"], .modal, [aria-modal="true"]')) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 16 || rect.width > 360 || rect.height < 16 || rect.height > 360) return false;
      const txt = ((el.innerText || el.getAttribute('aria-label') || '')).trim();
      if (/^(conferma|confirm|annulla|cancel|chiudi|close|gioca|play|[1-5])$/i.test(txt)) return false;
      if (/^\+$/.test(txt)) return true;
      if (/\+\s*(sostituisci\s*slot|aggiungi\s*slot|slot\s*[1-5])/i.test(txt)) return true;
      if (/slot\s*[1-5]|add\s*player|aggiungi\s*giocatore|pick\s*player|seleziona/i.test(txt)) return true;
      if (!txt && rect.width >= 20 && rect.width <= 260 && rect.height >= 20 && rect.height <= 260 && el.querySelector('svg')) return true;
      return false;
    });

    candidates.sort((a, b) => {
      const ta = ((a.innerText || a.getAttribute('aria-label') || '')).trim();
      const tb = ((b.innerText || b.getAttribute('aria-label') || '')).trim();
      const sa = /^\+$/.test(ta) ? 0 : (/add\s*player|aggiungi|slot|seleziona/i.test(ta) ? 1 : 2);
      const sb = /^\+$/.test(tb) ? 0 : (/add\s*player|aggiungi|slot|seleziona/i.test(tb) ? 1 : 2);
      return sa - sb;
    });

    for (const s of candidates) {
      const target = s.closest('button, [role="button"], a') || s;
      if (!target || (target.tagName === 'BUTTON' && target.disabled)) continue;
      if (target.closest('[role="dialog"], .modal, [aria-modal="true"]')) continue;
      const label = ((target.innerText || target.getAttribute('aria-label') || 'slot-svg').trim() || 'slot-svg');
      const r = target.getBoundingClientRect();
      const key = `${label}|${Math.round(r.left)}|${Math.round(r.top)}`;
      if (key === window.__sorareLastSlotKey) {
        window.__sorareSlotStreak += 1;
      } else {
        window.__sorareLastSlotKey = key;
        window.__sorareSlotStreak = 1;
      }
      if (window.__sorareSlotStreak > 6) return false;
      triggerRealClick(target);
      console.log('[SorarePilot Ext] clickNextEmptySlot ->', label, `(streak=${window.__sorareSlotStreak})`);
      return true;
    }
    return false;
  }

  window.addEventListener('SORAREPILOT_EXT_SUBMIT_ITEM', (ev) => {
  const incomingToken = ev && ev.detail && typeof ev.detail.runToken === 'number' ? ev.detail.runToken : Number(window.__sorareRunToken || 0);
  window.__sorareActiveRunToken = incomingToken;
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
    const maxAttempts = 40;
    window.__sorareConfirmClickedOnce = false;
    const clickedCards = new Set();
    const desiredCount = Array.isArray(cards) && cards.length > 0 ? Math.min(cards.length, 3) : 3;

  function clickMatchForDecisivePicker(targetCards, clickedSet) {
    if (!location || !String(location.href || '').includes('decisivePlayerPicker')) return false;
    const teamHints = (Array.isArray(targetCards) ? targetCards : [])
      .map((c) => normText(c && (c.team || c.teamName || c.club || '')))
      .filter((t) => t && t.length >= 2);
    const playerHints = (Array.isArray(targetCards) ? targetCards : [])
      .map((c) => normText(c && c.name ? c.name.split(/\s+/).slice(-1)[0] : ''))
      .filter((p) => p && p.length >= 3);

    const allEls = Array.from(document.querySelectorAll('button, [role="button"], a, div, li')).filter(isVisibleEl);
    const matchContainers = allEls.filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.width > 540 || r.height < 65 || r.height > 260) return false;
      const txt = normText(el.innerText || '');
      if (!txt || txt.length > 260) return false;
      const hasTimeOrVs = /\b\d{1,2}:\d{2}\b/.test(txt) || /\boggi\b/.test(txt) || (el.querySelectorAll('img').length >= 2 && txt.split('\n').length <= 8);
      const isPlayerRow = /\b(gk|def|mid|fwd|por|dif|cen|att)\b/i.test(txt) && /\b\d{1,3}\b/.test(txt);
      return hasTimeOrVs && !isPlayerRow;
    });

    if (matchContainers.length === 0) return false;

    const scoreMatch = (el) => {
      const txt = normText(el.innerText || '');
      let s = 0;
      for (const th of teamHints) {
        if (th && txt.includes(th)) s += 50;
      }
      for (const ph of playerHints) {
        if (ph && txt.includes(ph)) s += 30;
      }
      if (txt.includes('oggi')) s += 10;
      return s;
    };

    matchContainers.sort((a, b) => scoreMatch(b) - scoreMatch(a));
    const best = matchContainers[0];
    const r = best.getBoundingClientRect();
    const mKey = 'match_' + Math.round(r.left) + '_' + Math.round(r.top);
    if (window.__sorareLastMatchKey === mKey && (window.__sorareMatchStreak || 0) >= 2) {
      return false;
    }
    window.__sorareLastMatchKey = mKey;
    window.__sorareMatchStreak = (window.__sorareLastMatchKey === mKey ? (window.__sorareMatchStreak || 0) : 0) + 1;
    const clickTarget = (typeof findInteractiveCardTarget === 'function' ? findInteractiveCardTarget(best) : null) || best;
    triggerRealClick(clickTarget);
    console.log('[SorarePilot Ext] Step 1 partita cliccata su decisivePlayerPicker:', (best.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80));
    return true;
  }
    const step = () => {
      attempts += 1;
      if (typeof window.__sorareMissionFinished !== 'boolean') {
        window.__sorareMissionFinished = false;
      }
      if (typeof window.__sorareConfirmClickedOnce !== 'boolean') {
        window.__sorareConfirmClickedOnce = false;
      }
      if (typeof window.__sorareNoMoreCards !== 'boolean') {
        window.__sorareNoMoreCards = false;
      }

      if (attempts === 1) {
        window.__sorareMissionFinished = false;
        window.__sorareConfirmClickedOnce = false;
        window.__sorareNoMoreCards = false;
      }
      if (window.__sorareMissionFinished) {
        return;
      }

      if (attempts === 1 || attempts === 4) {
        console.log('[SorarePilot Ext] step', { attempts, url: location.href, missionTitle, triggerClicked, clicked: clickedCards.size });
      }

      if (!triggerClicked) {
        const trigger = findMissionTrigger(missionTitle);
        if (trigger) {
          trigger.click();
          triggerClicked = true;
          setTimeout(step, 1400);
          return;
        } else if (!onMissionsPage && attempts === 1) {
          location.href = missionsListUrl;
          return;
        }
      }

      const openModalsNow = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl);

      let selectedNow = 0;
      if (!window.__sorareNoMoreCards && (openModalsNow.length > 0 || clickedCards.size === 0)) {
        selectedNow = typeof selectFallbackCards === 'function' ? selectFallbackCards(clickedCards, desiredCount) : (typeof selectTargetPlayers === 'function' ? selectTargetPlayers(cards, clickedCards) : 0);
        if (selectedNow === 0 && clickedCards.size < desiredCount && openModalsNow.length > 0 && attempts >= 2 && typeof selectFallbackCards === 'function') {
          selectedNow = selectFallbackCards(clickedCards, desiredCount);
        }
        if (selectedNow > 0) {
          setTimeout(step, 1100);
          return;
        }
        if (selectedNow === 0 && openModalsNow.length > 0 && attempts >= 10) {
          window.__sorareNoMoreCards = true;
        }
      }

      const canSelectMore = clickedCards.size < desiredCount && !window.__sorareNoMoreCards && attempts < Math.max(12, maxAttempts - 3);

      if (canSelectMore) {
        if (openModalsNow.length === 0) {
          window.__sorareSlotStreak = 0;
          window.__sorareLastSlotKey = '';
          const openedSlot = typeof clickNextEmptySlot === 'function' ? clickNextEmptySlot() : false;
          if (!openedSlot && attempts >= 9) {
            window.__sorareNoMoreCards = true;
          } else {
            setTimeout(step, openedSlot ? 1500 : 1000);
            return;
          }
        } else {
          setTimeout(step, 950);
          return;
        }
      }

      const modalConfirm = typeof findModalConfirmButton === 'function' ? findModalConfirmButton() : null;
      if (modalConfirm && !window.__sorareConfirmClickedOnce) {
        window.__sorareConfirmClickedOnce = true;
        console.log('[SorarePilot Ext] click modalConfirm (waiting for close/submit):', (modalConfirm.innerText || modalConfirm.textContent || '').trim());
        triggerRealClick(modalConfirm);
        setTimeout(step, 1400);
        return;
      }

      const submitBtn = typeof findSubmitButton === 'function' ? findSubmitButton(d.flow) : null;
      if (submitBtn && !window.__sorareConfirmClickedOnce) {
        window.__sorareConfirmClickedOnce = true;
        window.__sorareMissionFinished = true;
        console.log('[SorarePilot Ext] click submitBtn (once at end):', (submitBtn.innerText || submitBtn.textContent || '').trim());
        triggerRealClick(submitBtn);
        return;
      }

      if (attempts >= maxAttempts || (window.__sorareNoMoreCards && attempts >= 10)) {
        window.__sorareMissionFinished = true;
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
        return;
      }

      setTimeout(step, 900);
    };

    setTimeout(step, 300);
  });
})();
















