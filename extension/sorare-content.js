function isFakeSorareMission(m) {
  const raw = String((m && (m.label || m.title || m.name || (m.mission && (m.mission.title || m.mission.label)))) || "").replace(/\s+/g, " ").trim();
  if (!raw) return true;
  if (/^\(?\d+\)?$/.test(raw)) return true;
  if (/^(richiesto|required|limited|rare|common|serie|giornaliero)(\s*\(?\d+\)?)?$/i.test(raw)) return true;
  return false;
}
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
  const filteredMissions = missions.filter(isRealSorareMissionEntry);
  return filteredMissions;
  }

  
function isRealSorareMissionEntry(m) {
  const rawBlob = String((m && (m.titolo || m.title || m.descrizione || m.description)) || "");
  if (/\b(intercett[oi]|intercept(?:ion)?)\b/i.test(rawBlob)) return true;
  const title = String((m && (m.titolo || m.title || m.label || m.name)) || "").replace(/\s+/g, " ").trim();
  const desc = String((m && (m.descrizione || m.description || "")) || "").replace(/\s+/g, " ").trim();
  if (!title) return false;
  if (/^\(?\d+\)?$/.test(title)) return false;
  if (/^(richiesto|required|limited|rare|common|serie|giornaliero)(\s*\(?\d+\)?)?$/i.test(title)) return false;
  if (/^earn\s+\d+\s+xp\b/i.test(title)) return false;
  if (/^earn\s+\d+\s+xp\b/i.test(desc) && title.length <= 6) return false;
  return true;
}

function scrapeDailyMissions() {
    if (!/\/missions(\b|\/|\?|$)/i.test(location.pathname || "")) return [];
    if (/(basketball|baseball|nba|mlb|nfl|nhl)\b/i.test(location.pathname || "")) return [];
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
    const extracted = extractFromLines(sectionLines);
    const hasIntercept = extracted.some((m) => /\b(intercett[oi]|intercept(?:ion)?)\b/i.test((m.titolo || '') + ' ' + (m.descrizione || '')));
    if (!hasIntercept) {
      const hitIdx = rawLines.findIndex((l) => /\b(intercett[oi]|intercept(?:ion)?)\b/i.test(l) && l.length <= 90);
      if (hitIdx >= 0) {
        const title = rawLines[hitIdx];
        const descCandidate = [rawLines[hitIdx + 1], rawLines[hitIdx + 2]]
          .filter((x) => x && x.length >= 6 && !isNoiseLine(x) && !isMissionActionLabel(x))
          .join(' ? ');
        const desc = cleanMissionDescription(descCandidate) || 'Missione intercetti Football';
        extracted.push({ titolo: title, descrizione: desc });
        console.log('[SorarePilot Scrape] Recovered intercept from rawLines:', { titolo: title, descrizione: desc });
      }
    }
    return extracted;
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
          url: (/\/football\/play\/missions\/play\/limited/i.test(location.href || "") ? location.href : MISSIONS_FOOTBALL_URL),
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

      if (msg.type === 'IMPORT_CRAFT_NOW') {
        try {
          const textOf = (el) => (el && el.innerText ? el.innerText : (el && el.textContent ? el.textContent : '')).replace(/\s+/g, ' ').trim();
          const url = String(window.location.href || '');

          const scarcityMatch = (document.body ? textOf(document.body) : '').match(/\b(SUPER\s*RARE|LIMITED|RARE|UNIQUE|COMMON)\b/i);
          const scarcity = scarcityMatch ? scarcityMatch[1].toUpperCase().replace(/\s+/g, '_') : '';

          // Cerca i blocchi carta più probabili sulla pagina di crafting
          const cardSelectors = [
            '[data-testid*="card" i]',
            '[data-testid*="craft" i] article',
            'main article',
            'main [role="button"]',
            'main a[href*="/players/"]',
            'main a[href*="/cards/"]'
          ];
          const seen = new Set();
          const poolCards = [];

          for (const sel of cardSelectors) {
            const nodes = Array.from(document.querySelectorAll(sel));
            for (const node of nodes) {
              const txt = textOf(node);
              const img = node.querySelector('img');
              const alt = img && img.alt ? img.alt.trim() : '';
              const label = alt && alt.length > 2 && alt.length < 80 ? alt : txt.split(' ').slice(0, 6).join(' ');
              if (!label || label.length < 2) continue;
              const key = label.toLowerCase();
              if (seen.has(key)) continue;
              if (/^(import|craft|indizio|clue|confirm|conferma|annulla|cancel|back|indietro)$/i.test(label)) continue;
              seen.add(key);

              const href = node.getAttribute && node.getAttribute('href') ? node.getAttribute('href') : '';
              poolCards.push({
                id: href || `craft_card_${poolCards.length + 1}`,
                name: label,
                imageUrl: img && img.src ? img.src : '',
                rawText: txt.slice(0, 180),
                href
              });
              if (poolCards.length >= 10) break;
            }
            if (poolCards.length >= 10) break;
          }

          // Estrae righe utili per riconoscere indizi già visibili
          const rawLines = (document.body ? document.body.innerText : '')
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l.length > 2 && l.length < 140)
            .slice(0, 80);

          const clues = {
            nationality: '',
            league: '',
            position: '',
            bestFive: ''
          };

          for (const line of rawLines) {
            if (!clues.nationality && /(nazionalit|nationality|country|nazione)\s*[:\-]\s*(.+)/i.test(line)) {
              clues.nationality = line.match(/(?:nazionalit\w*|nationality|country|nazione)\s*[:\-]\s*(.+)/i)[1].trim();
            }
            if (!clues.league && /(lega|league|campionato|competition)\s*[:\-]\s*(.+)/i.test(line)) {
              clues.league = line.match(/(?:lega|league|campionato|competition)\s*[:\-]\s*(.+)/i)[1].trim();
            }
            if (!clues.position && /(ruolo|posizione|position)\s*[:\-]\s*(.+)/i.test(line)) {
              clues.position = line.match(/(?:ruolo|posizione|position)\s*[:\-]\s*(.+)/i)[1].trim();
            }
            if (!clues.bestFive && /(best\s*5|best\s*five|top\s*5|fascia)/i.test(line)) {
              clues.bestFive = line;
            }
          }

          sendResponse({
            ok: true,
            craft: {
              sourceUrl: url,
              scarcity,
              poolCards,
              clues,
              rawLines,
              importedAt: new Date().toISOString()
            }
          });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err && err.message ? err.message : 'Errore lettura craft DOM'
          });
        }
        return true;
      }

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
        window.__sorareModalConfirmCount = 0;
        window.__sorareSlotStreak = 0;
        window.__sorareLastSlotKey = '';
        window.__sorareRunToken = (Number(window.__sorareRunToken || 0) + 1);
        window.__sorareSubmitDiagLogged = false;
        window.__sorareConfirmDoneForToken = false;
        window.dispatchEvent(
          new CustomEvent('SORAREPILOT_EXT_SUBMIT_ITEM', {
            detail: { flow: msg.flow, item: msg.item, runToken: window.__sorareRunToken }
          })
        );
        sendResponse({ ok: true, dispatched: true, url: (/\/football\/play\/missions\/play\/limited/i.test(location.href || "") ? location.href : MISSIONS_FOOTBALL_URL) });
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

    const isOtherDayExplicit = (txt) => /\b(ieri|yesterday|domani|tomorrow)\b/.test(txt);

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
      if (rect.bottom < 0 || rect.top > (window.innerHeight || 900)) return false;
      const txt = normText(el.innerText || '');
      if (!txt || txt.length > 600) return false;
      if (isOtherDayExplicit(txt)) return false;
      if (txt.includes('used in a picker') || txt.includes('utilizzato in una missi')) return false;
      if (/^(conferma|confirm|annulla|cancel|chiudi|close|cerca|search|filtra|filter)$/.test(txt)) return false;
      const hasImg = Boolean(el.querySelector('img'));
      const hasStats = /\b(ds|l\d+|limited|rare|super rare|unique|common|ovr|rating|pts|goal|assist|tackle|pass)\b/.test(txt) || /%/.test(txt) || /\b[012]?\d:[0-5]\d\b/.test(txt);
      return hasImg && (hasStats || (rect.width >= 90 && rect.height >= 120));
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
      const target = el.closest('button, [role="button"], [role="option"], [tabindex]')
        || el.querySelector('button:not([disabled]), [role="button"]')
        || el;
      if (target.tagName === 'BUTTON' && target.disabled) continue;
      triggerRealClick(target);
      clickedSet.add(key);
      lastClickedCardKey = key;
      picked += 1;
      const tr = target && target.getBoundingClientRect ? target.getBoundingClientRect() : null;
      console.log('[SorarePilot Ext] Fallback cliccata carta:', key, 'score:', entry.meta.score.toFixed(1), 'tag:', target && target.tagName, 'role:', target && target.getAttribute && target.getAttribute('role'), 'box:', tr ? [Math.round(tr.left), Math.round(tr.top), Math.round(tr.width), Math.round(tr.height)] : null, 'disabled:', Boolean(target && (target.disabled || target.getAttribute('aria-disabled') === 'true')));
      break;
    }
    if (picked === 0 && clickedSet.size < maxPick) {
      console.log('[SorarePilot Ext] Fallback: 0 carte valide', { rawEls: rawEls.length, cardEls: cardEls.length, deduped: dedupedMap.size, clicked: clickedSet.size });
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
    const pattern = flow === 'sales' ? /^(sell|list|relist|vendi|rimetti in vendita|metti in vendita|submit|confirm|invia|salva|conferma)(\b.*)?$/i : /^(submit|confirm|invia|salva|conferma|gioca|play|schiera|applica|avvia|save|apply|start|invia formazione|conferma squadra|salva missione|conferma selezione|salva e invia|conferma e invia|conferma missione|invia missione|completa|valida|prosegui|continua)(\b.*)?$/i;
const exact = btns.find((b) => { const raw = ((b.innerText || b.getAttribute('aria-label') || '')).trim(); const n = typeof normText === 'function' ? normText(raw) : raw.toLowerCase(); if (/(annulla|cancel|chiudi|close|rimuovi|remove|reset|indietro|back)/.test(n)) return false; return pattern.test(raw) || pattern.test(n); });
if (exact) return exact;
return btns.find((b) => { const rawLbl = ((b.innerText || b.getAttribute('aria-label') || b.textContent || '')).trim(); const lbl = typeof normText === 'function' ? normText(rawLbl) : rawLbl.toLowerCase(); if (/annulla|cancel|chiudi|close|rimuovi|remove|reset|indietro|back|elimina|delete/.test(lbl)) return false; return b.getAttribute('type') === 'submit' || /(invia|conferma|salva|submit|confirm|schiera|applica|valida|completa|prosegui|continua)/.test(lbl); }) || null;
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
    const labelOf = (b) => ((b.innerText || b.getAttribute('aria-label') || b.textContent || '')).replace(/\s+/g, ' ').trim();
    const isDismiss = (lbl) => /^(chiudi|close|annulla|cancel|indietro|back|rimuovi|remove)$/i.test(lbl);
    return (
      btns.find((b) => /^(conferma|confirm)(\b.*)?$/i.test(labelOf(b)) && !isDismiss(labelOf(b))) ||
      btns.find((b) => /^(applica|apply|salva|save|avanti|next|select|scegli|aggiungi|add|done|fatto)(\b.*)?$/i.test(labelOf(b)) && !isDismiss(labelOf(b))) ||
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

    const MISSIONS_FOOTBALL_URL = "https://sorare.com/it/football/play/missions/play/limited";
const missionsListUrl = MISSIONS_FOOTBALL_URL;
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
      if (typeof incomingToken === 'number' && Number(window.__sorareActiveRunToken || 0) !== incomingToken) { return; }
      attempts += 1;
      if (typeof window.__sorareMissionFinished !== 'boolean') {
        window.__sorareMissionFinished = false;
      }
      if (typeof window.__sorareConfirmClickedOnce !== 'boolean') {
        window.__sorareConfirmClickedOnce = false;
      }
      if (typeof window.__sorareNoMoreCards !== 'boolean') {
        window.__sorareNoMoreCards = false;
        window.__sorareModalConfirmCount = 0;
      }

      if (attempts === 1) {
        window.__sorareMissionFinished = false;
        window.__sorareConfirmClickedOnce = false;
        window.__sorareNoMoreCards = false;
        window.__sorareModalConfirmCount = 0;
      }
      if (window.__sorareMissionFinished) {
        return;
      }

      if (attempts === 1 || attempts === 4) {
        console.log('[SorarePilot Ext] step', { attempts, url: (/\/football\/play\/missions\/play\/limited/i.test(location.href || "") ? location.href : MISSIONS_FOOTBALL_URL), missionTitle, triggerClicked, clicked: clickedCards.size });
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


  function getSorareMissionKey(flow) {
    try {
      const u = new URL(location.href);
      const picker = u.searchParams.get('decisivePlayerPicker') || '';
      const missionId = (flow && (flow.missionId || flow.id || flow.slug)) || u.searchParams.get('missionId') || '';
      const token = window.__sorareCurrentRunToken || '';
      return [token, missionId, picker, u.pathname].filter(Boolean).join('|');
    } catch { return location.href; }
  }
  if (!window.__sorareSubmittedMissions) window.__sorareSubmittedMissions = new Map();
  
  function getSorareTaskKey(flow) {
    try {
      const u = new URL(location.href);
      const picker = u.searchParams.get('decisivePlayerPicker') || '';
      const taskMatch = decodeURIComponent(location.href).match(/Tasks::Task:[a-zA-Z0-9-]+/);
      const taskId = (taskMatch && taskMatch[0]) || (flow && (flow.taskId || flow.id)) || '';
      const token = window.__sorareCurrentRunToken || '';
      return [token, taskId, picker].filter(Boolean).join('|');
    } catch { return ''; }
  }
  if (!window.__sorareCompletedTasks) window.__sorareCompletedTasks = new Set();
  if (!window.__sorareTaskConfirmCounts) window.__sorareTaskConfirmCounts = new Map();

function getPickerSlotState() {
    const bodyText = document.body ? (document.body.innerText || "") : "";
    const inPicker = /decisivePlayerPicker/i.test(location.href) || /DECISIVE PICKER/i.test(bodyText);
    if (!inPicker) return { inPicker: false, filled: 0, total: 3, confirmDisabled: null, debug: "" };

    const pickerRoot = Array.from(document.querySelectorAll("div, section, aside, [role=\"dialog\"], [aria-modal=\"true\"]")).find((el) => {
      if (!isVisibleEl(el)) return false;
      const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (!r || r.width < 400 || r.height < 300) return false;
      const t = el.innerText || "";
      return /DECISIVE PICKER/i.test(t) && /Conferma/i.test(t);
    }) || document.body;

    const confirmEl = Array.from(pickerRoot.querySelectorAll("button, [role=\"button\"]")).find((b) => {
      const lbl = ((b.innerText || b.getAttribute("aria-label") || b.textContent || "")).replace(/\s+/g, " ").trim();
      return /^conferma$/i.test(lbl);
    }) || null;

    const confirmDisabled = confirmEl
      ? (Boolean(confirmEl.disabled) || String(confirmEl.getAttribute("aria-disabled") || "").toLowerCase() === "true")
      : null;

    const slotBtns = Array.from(pickerRoot.querySelectorAll("button, [role=\"button\"]")).filter((b) => {
      if (!isVisibleEl(b)) return false;
      const r = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
      if (!r || r.width < 28 || r.width > 160 || r.height < 28 || r.height > 160) return false;
      const t = (b.innerText || "").trim();
      return /^[1-3]$/.test(t) || /slot\s*[1-3]/i.test(t);
    });

    let filled = 0;
    for (const sb of slotBtns) {
      const host = sb.closest("div") || sb;
      const hasImg = Boolean(host.querySelector("img"));
      const hasAriaSelected = sb.getAttribute("aria-pressed") === "true" || sb.getAttribute("aria-selected") === "true";
      const cls = String(sb.className || "") + " " + String(host.className || "");
      if (hasImg || hasAriaSelected || /selected|active|filled|chosen/i.test(cls)) filled += 1;
    }
    filled = Math.min(3, filled);

    return {
      inPicker: true,
      filled,
      total: 3,
      confirmDisabled,
      debug: "slotBtns=" + slotBtns.length + ",confirmDisabled=" + confirmDisabled
    };
  }

            try {
        const mKey = getSorareMissionKey(typeof d !== 'undefined' ? d.flow : null);
        const prevTs = window.__sorareSubmittedMissions && window.__sorareSubmittedMissions.get(mKey);
        if (prevTs && (Date.now() - prevTs) < 5 * 60 * 1000 && !/decisivePlayerPicker/i.test(location.href)) {
          console.log('[SorarePilot Ext] Skip already submitted mission:', mKey);
          return;
        }
      } catch {}
if (typeof window.__sorareModalConfirmCount !== 'number') window.__sorareModalConfirmCount = 0;
      const slotState = getPickerSlotState();
      const targetSlots = Math.min(3, desiredCount || 3);
      const filledSlots = Number((slotState && (slotState.filled ?? slotState.selectedCount ?? slotState.count)) || 0);
            const clickedCount = (typeof clickedCards !== 'undefined' && clickedCards && typeof clickedCards.size === 'number') ? clickedCards.size : 0;
            const isConfirmDisabledEl = (el) => !el || Boolean(el.disabled) || String(el.getAttribute('aria-disabled') || '').toLowerCase() === 'true';
            const allThreeSelected = filledSlots >= targetSlots || (slotState && slotState.confirmDisabled === false && filledSlots >= 2 && (clickedCount >= targetSlots || attempts >= 10));
            const slotsReady = !slotState.inPicker || (allThreeSelected && slotState.confirmDisabled !== true) || (attempts >= 18 && slotState.confirmDisabled !== true);
      if (slotState.inPicker && !slotsReady) {
        if (attempts === 6 || attempts === 12 || attempts % 10 === 0) {
          console.log('[SorarePilot Ext] Conferma bloccata: slot incompleti', `filled=${filledSlots}/${targetSlots} clicked=${clickedCount} attempts=${attempts}`, JSON.stringify(slotState));
        }
        setTimeout(step, 1100);
        return;
      }
      if (typeof window.__sorareEmptyCloseCount !== 'number') window.__sorareEmptyCloseCount = 0;
      let modalConfirm = (window.__sorareModalConfirmCount < 1 && !window.__sorareConfirmDoneForToken && window.__sorareEmptyCloseCount < 2 && typeof findModalConfirmButton === 'function') ? findModalConfirmButton() : null;
      if (!modalConfirm && window.__sorareModalConfirmCount < 1 && !window.__sorareConfirmDoneForToken && window.__sorareEmptyCloseCount < 2 && /decisivePlayerPicker/i.test(location.href)) {
        modalConfirm = Array.from(document.querySelectorAll('button, [role="button"]')).find((b) => {
          if (!isVisibleEl(b)) return false;
          if (b.disabled || String(b.getAttribute('aria-disabled') || '').toLowerCase() === 'true') return false;
          const lbl = ((b.innerText || b.getAttribute('aria-label') || b.textContent || '')).replace(/\s+/g, ' ').trim();
          return /^conferma$/i.test(lbl);
        }) || null;
      }
      if (modalConfirm && !isConfirmDisabledEl(modalConfirm) && ((window.__sorareTaskConfirmCounts && window.__sorareTaskConfirmCounts.get((decodeURIComponent(location.href).match(/Tasks::Task:[a-zA-Z0-9-]+/) || [])[0] || '')) || 0) < 1 && (allThreeSelected || !slotState.inPicker || (slotState && slotState.confirmDisabled === false && filledSlots >= 2 && attempts >= 10) || attempts >= 18) && !window.__sorareConfirmClickedOnce) {
        window.__sorareConfirmClickedOnce = true;
        window.__sorareModalConfirmCount = (window.__sorareModalConfirmCount || 0) + 1;
        const confirmTarget = (modalConfirm && modalConfirm.closest) ? (modalConfirm.closest('button') || modalConfirm) : modalConfirm;
        console.log('[SorarePilot Ext] click modalConfirm (waiting for close/submit):', `filledSlots=${filledSlots}/${targetSlots} attempts=${attempts}`, (confirmTarget.innerText || confirmTarget.textContent || '').trim(), JSON.stringify(slotState));
        try { confirmTarget.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch {}
        triggerRealClick(confirmTarget);
        setTimeout(() => {
          const stillInUrl = /decisivePlayerPicker/i.test(location.href);
          const stillConfirm = typeof findModalConfirmButton === 'function' ? Boolean(findModalConfirmButton()) : false;
          const postState = typeof getPickerSlotState === 'function' ? getPickerSlotState() : null;
          console.log('[SorarePilot Ext] Post-modalConfirm:', JSON.stringify({ stillInUrl, stillConfirm, postState }));
          if (!stillInUrl && (!postState || postState.inPicker === false)) {
            window.__sorareConfirmDoneForToken = true;
            try {
              const tKey = getSorareTaskKey(typeof d !== 'undefined' ? d.flow : null);
              const taskOnly = (tKey.split('|')[1] || '');
              if (taskOnly) window.__sorareCompletedTasks.add(taskOnly);
              if (taskOnly) window.__sorareTaskConfirmCounts.set(taskOnly, (window.__sorareTaskConfirmCounts.get(taskOnly) || 0) + 1);
            } catch {}
            try { window.__sorareSubmittedMissions.set(getSorareMissionKey(d && d.flow), Date.now()); } catch {}
            window.__sorareMissionFinished = true;
            window.__sorareConfirmClickedOnce = false;
            step();
            return;
          }
          window.__sorareEmptyCloseCount = (window.__sorareEmptyCloseCount || 0) + 1;
          window.__sorareConfirmClickedOnce = false;
          if (window.__sorareEmptyCloseCount < 2) step();
        }, 2500);
        return;
      }

      const submitBtn = typeof findSubmitButton === 'function' ? findSubmitButton(d.flow) : null;
      if (submitBtn && !window.__sorareConfirmClickedOnce) {
        window.__sorareConfirmClickedOnce = true;
        window.__sorareModalConfirmCount = (window.__sorareModalConfirmCount || 0) + 1;
        window.__sorareMissionFinished = true;
        console.log('[SorarePilot Ext] click submitBtn (once at end):', (submitBtn.innerText || submitBtn.textContent || '').trim());
        triggerRealClick(submitBtn);
        return;
      }

      if (!submitBtn && attempts >= 8 && !window.__sorareSubmitDiagLogged) {
        window.__sorareSubmitDiagLogged = true;
        const modalsNow = Array.from(document.querySelectorAll('[role="dialog"], .modal, [aria-modal="true"]')).filter(isVisibleEl).length;
        const sampleBtns = Array.from(document.querySelectorAll('button, [role="button"], [type="submit"], a')).filter(isVisibleEl).slice(0, 25).map((b) => ({
          tag: b.tagName,
          role: b.getAttribute('role') || '',
          type: b.getAttribute('type') || '',
          disabled: Boolean(b.disabled) || b.getAttribute('aria-disabled') === 'true',
          inDialog: Boolean(b.closest('[role="dialog"], .modal, [aria-modal="true"]')),
          label: ((b.innerText || b.getAttribute('aria-label') || b.textContent || '')).trim().slice(0, 50)
        }));
        const candidates = Array.from(document.querySelectorAll('button, [role="button"], [type="submit"], a, [role="link"]')).map((b) => {
          const r = b.getBoundingClientRect ? b.getBoundingClientRect() : { width: 0, height: 0, top: 0, bottom: 0 };
          const lbl = ((b.innerText || b.getAttribute('aria-label') || b.textContent || '')).replace(/\s+/g, ' ').trim().slice(0, 60);
          return {
            tag: b.tagName,
            type: b.getAttribute('type') || '',
            role: b.getAttribute('role') || '',
            vis: isVisibleEl(b),
            dis: Boolean(b.disabled) || b.getAttribute('aria-disabled') === 'true',
            dlg: Boolean(b.closest('[role="dialog"], .modal, [aria-modal="true"]')),
            w: Math.round(r.width),
            h: Math.round(r.height),
            top: Math.round(r.top),
            lbl
          };
        }).filter((x) => /conferm|invia|salva|submit|confirm|gioca|play|schiera|applica|avvia|valida|completa|prosegui|continua/i.test(x.lbl) || x.type === 'submit');
        const shadowHints = [];
        const walkShadow = (root) => {
          const els = root.querySelectorAll ? root.querySelectorAll('*') : [];
          for (const el of els) {
            if (el.shadowRoot) {
              const sBtns = Array.from(el.shadowRoot.querySelectorAll('button,[role="button"],[type="submit"],a')).map((sb) => ((sb.innerText || sb.getAttribute('aria-label') || sb.textContent || '')).replace(/\s+/g,' ').trim().slice(0,40)).filter(Boolean);
              if (sBtns.length) shadowHints.push({ host: el.tagName, btns: sBtns.slice(0, 8) });
              walkShadow(el.shadowRoot);
            }
          }
        };
        walkShadow(document);
        console.log('[SorarePilot Diag] submitBtn=null', JSON.stringify({ url: (/\/football\/play\/missions\/play\/limited/i.test(location.href || "") ? location.href : MISSIONS_FOOTBALL_URL), modalsNow, confirmClicked: Boolean(window.__sorareConfirmClickedOnce), modalClicks: window.__sorareModalConfirmCount || 0, candidatesCount: candidates.length, candidates: candidates.slice(0, 20), shadowCount: shadowHints.length, shadowHints: shadowHints.slice(0, 5), sampleBtns }));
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

















