(function () {
  'use strict';

  var Core = window.AppCore;
  var STORAGE_KEY = 'ice_melt_v1_state';

  var state = Core.cloneInput(Core.DEFAULT_INPUT);
  var lastUndoSnapshot = null;
  var lastUndoLabel = '';
  var lastResult = null;

  var els = {
    presetBar: document.getElementById('presetBar'),
    errorBanner: document.getElementById('errorBanner'),
    errorList: document.getElementById('errorList'),
    cupMeta: document.getElementById('cupMeta'),
    vesselSvg: document.getElementById('vesselSvg'),
    ftLiq: document.getElementById('ftLiq'),
    ftMelt: document.getElementById('ftMelt'),
    ftRem: document.getElementById('ftRem'),
    verdictBox: document.getElementById('verdictBox'),
    verdictTitle: document.getElementById('verdictTitle'),
    phaseChip: document.getElementById('phaseChip'),
    kpiTemp: document.getElementById('kpiTemp'),
    kpiTempSub: document.getElementById('kpiTempSub'),
    kpiConc: document.getElementById('kpiConc'),
    kpiConcSub: document.getElementById('kpiConcSub'),
    kpiReqIce: document.getElementById('kpiReqIce'),
    kpiReqIceSub: document.getElementById('kpiReqIceSub'),
    kpiLatent: document.getElementById('kpiLatent'),
    kpiLatentSub: document.getElementById('kpiLatentSub'),
    energyTotal: document.getElementById('energyTotal'),
    segSens: document.getElementById('segSens'),
    segLat: document.getElementById('segLat'),
    segWarm: document.getElementById('segWarm'),
    lgSens: document.getElementById('lgSens'),
    lgLat: document.getElementById('lgLat'),
    lgWarm: document.getElementById('lgWarm'),
    steelText: document.getElementById('steelText'),
    inpLiqG: document.getElementById('inpLiqG'),
    inpLiqT: document.getElementById('inpLiqT'),
    inpLiqCp: document.getElementById('inpLiqCp'),
    inpTargetT: document.getElementById('inpTargetT'),
    inpIceG: document.getElementById('inpIceG'),
    inpIceT: document.getElementById('inpIceT'),
    inpCupG: document.getElementById('inpCupG'),
    inpCupCp: document.getElementById('inpCupCp'),
    inpLeak: document.getElementById('inpLeak'),
    undoBar: document.getElementById('undoBar'),
    undoText: document.getElementById('undoText'),
    btnUndo: document.getElementById('btnUndo'),
    sugList: document.getElementById('sugList'),
    btnReset: document.getElementById('btnReset'),
    btnImportJson: document.getElementById('btnImportJson'),
    fileImport: document.getElementById('fileImport'),
    btnCsv: document.getElementById('btnCsv'),
    btnMd: document.getElementById('btnMd'),
    btnJson: document.getElementById('btnJson'),
    btnPng: document.getElementById('btnPng'),
    statusMsg: document.getElementById('statusMsg'),
    scanBody: document.getElementById('scanBody')
  };

  function setStatus(m) { els.statusMsg.textContent = m; }
  function fmt(n, d) { return (typeof n === 'number' && Number.isFinite(n)) ? n.toFixed(d) : '—'; }
  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function saveLocal() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function loadLocal() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      var chk = Core.validateInput(parsed);
      if (chk.ok) { state = Core.cloneInput(chk.input); return true; }
    } catch (e) {}
    return false;
  }

  function syncInputs() {
    els.inpLiqG.value = String(state.liquidG);
    els.inpLiqT.value = String(state.liquidTempC);
    els.inpLiqCp.value = String(state.liquidCp);
    els.inpTargetT.value = String(state.targetTempC);
    els.inpIceG.value = String(state.iceG);
    els.inpIceT.value = String(state.iceTempC);
    els.inpCupG.value = String(state.cupG);
    els.inpCupCp.value = String(state.cupCp);
    els.inpLeak.value = String(state.heatLeakKJ);
  }

  function readRawInputs() {
    function p(el) { var s = String(el.value).trim(); return s === '' ? NaN : Number(s); }
    return {
      liquidG: p(els.inpLiqG),
      liquidTempC: p(els.inpLiqT),
      liquidCp: p(els.inpLiqCp),
      targetTempC: p(els.inpTargetT),
      iceG: p(els.inpIceG),
      iceTempC: p(els.inpIceT),
      cupG: p(els.inpCupG),
      cupCp: p(els.inpCupCp),
      heatLeakKJ: p(els.inpLeak)
    };
  }

  function setExportsEnabled(on) {
    els.btnCsv.disabled = !on;
    els.btnMd.disabled = !on;
    els.btnJson.disabled = !on;
    els.btnPng.disabled = !on;
  }

  function tempColor(t) {
    if (t <= 4) return '#1b6ca8';
    if (t <= 15) return '#2784b5';
    if (t <= 35) return '#c48a34';
    return '#c95224';
  }

  function renderVesselSvg(cur, inp) {
    var parts = [];
    parts.push('<rect x="0" y="0" width="360" height="280" fill="transparent"/>');
    if (!cur || !inp) {
      parts.push('<text x="180" y="145" text-anchor="middle" fill="#b52a2a" font-size="13.5" font-weight="600">参数无效，无法绘制相态剖面</text>');
      els.vesselSvg.innerHTML = parts.join('');
      return;
    }

    // Cup geometry on left-center (x: 56..206, y: 42..246)
    var cupX = 56, cupW = 150, cupTop = 42, cupBot = 244;
    var cupH = cupBot - cupTop;
    var totalMass = Math.max(1, inp.liquidG + inp.iceG);
    var fillH = cupH * 0.80; // fill up to 80% of glass height

    var origLiqG = Math.max(0, inp.liquidG - cur.frozenLiquidG);
    var meltedG = cur.meltedG;
    var remIceG = cur.remainingIceG;

    var hOrig = (origLiqG / totalMass) * fillH;
    var hMelt = (meltedG / totalMass) * fillH;
    var hIce = (remIceG / totalMass) * fillH;

    var liqColor = tempColor(cur.finalTempC);
    // Clip interior of beaker
    parts.push('<defs><clipPath id="cupClip"><rect x="' + (cupX + 3) + '" y="' + (cupTop + 2) + '" width="' + (cupW - 6) + '" height="' + (cupH - 5) + '" rx="10"/></clipPath></defs>');

    parts.push('<g clip-path="url(#cupClip)">');
    // 1. Original liquid layer at bottom
    var yOrig = cupBot - 3 - hOrig;
    if (hOrig > 0.5) {
      parts.push('<rect x="' + cupX + '" y="' + yOrig.toFixed(1) + '" width="' + cupW + '" height="' + (hOrig + 2).toFixed(1) + '" fill="' + liqColor + '" fill-opacity="0.82"/>');
    }
    // 2. Melted ice water layer above original liquid (visualized distinctly for dilution clarity)
    var yMelt = yOrig - hMelt;
    if (hMelt > 0.5) {
      parts.push('<rect x="' + cupX + '" y="' + yMelt.toFixed(1) + '" width="' + cupW + '" height="' + (hMelt + 0.5).toFixed(1) + '" fill="#7bc4e8" fill-opacity="0.68"/>');
      parts.push('<line x1="' + cupX + '" y1="' + yOrig.toFixed(1) + '" x2="' + (cupX + cupW) + '" y2="' + yOrig.toFixed(1) + '" stroke="#ffffff" stroke-dasharray="4,3" stroke-width="1.2" stroke-opacity="0.8"/>');
    }
    // 3. Remaining floating ice cubes at top
    var yIce = yMelt - hIce;
    if (hIce > 1) {
      parts.push('<rect x="' + cupX + '" y="' + yIce.toFixed(1) + '" width="' + cupW + '" height="' + hIce.toFixed(1) + '" fill="#d9effc" fill-opacity="0.9"/>');
      // Draw stylized ice cubes inside ice band
      var cols = 3;
      var cw = (cupW - 24) / cols;
      var ch = Math.min(24, Math.max(10, hIce - 6));
      for (var ci = 0; ci < cols; ci++) {
        var cx = cupX + 10 + ci * (cw + 2);
        var cy = yIce + Math.max(2, (hIce - ch) / 2);
        parts.push('<rect x="' + cx.toFixed(1) + '" y="' + cy.toFixed(1) + '" width="' + (cw - 4).toFixed(1) + '" height="' + ch.toFixed(1) + '" rx="4" fill="#ffffff" fill-opacity="0.78" stroke="#82bfe2" stroke-width="1.2"/>');
      }
    }
    parts.push('</g>');

    // Cup outline
    parts.push('<rect x="' + cupX + '" y="' + cupTop + '" width="' + cupW + '" height="' + cupH + '" rx="12" fill="none" stroke="#546677" stroke-width="2.5"/>');

    // Labels inside/near layers
    if (hOrig >= 18) {
      parts.push('<text x="' + (cupX + cupW / 2) + '" y="' + (yOrig + hOrig / 2 + 4).toFixed(1) + '" text-anchor="middle" fill="#ffffff" font-size="11.5" font-weight="700">原液 ' + fmt(origLiqG, 0) + 'g</text>');
    }
    if (hMelt >= 16) {
      parts.push('<text x="' + (cupX + cupW / 2) + '" y="' + (yMelt + hMelt / 2 + 4).toFixed(1) + '" text-anchor="middle" fill="#132230" font-size="11" font-weight="700">化水 ' + fmt(meltedG, 0) + 'g</text>');
    }
    if (hIce >= 16) {
      parts.push('<text x="' + (cupX + cupW / 2) + '" y="' + (yIce + hIce / 2 + 4).toFixed(1) + '" text-anchor="middle" fill="#145180" font-size="11" font-weight="700">剩冰 ' + fmt(remIceG, 0) + 'g</text>');
    }
    parts.push('<text x="' + (cupX + cupW / 2) + '" y="266" text-anchor="middle" fill="#546677" font-size="11.5" font-family="monospace">原液占比 ' + fmt(cur.origConcPct, 1) + '%</text>');

    // Right side: Thermometer scale (0°C to 100°C)
    var tx = 264, tTop = 48, tBot = 238, tH = tBot - tTop;
    function ty(tempC) {
      var clamped = Math.min(100, Math.max(-10, tempC));
      return tBot - ((clamped + 10) / 110) * tH;
    }
    parts.push('<line x1="' + tx + '" y1="' + tTop + '" x2="' + tx + '" y2="' + tBot + '" stroke="#c8d6e3" stroke-width="6" stroke-linecap="round"/>');
    // Ticks 0, 50, 100
    [0, 50, 100].forEach(function (tk) {
      var py = ty(tk);
      parts.push('<line x1="' + (tx - 9) + '" y1="' + py.toFixed(1) + '" x2="' + (tx - 4) + '" y2="' + py.toFixed(1) + '" stroke="#7a8d9e" stroke-width="1.2"/>');
      parts.push('<text x="' + (tx - 13) + '" y="' + (py + 3.5).toFixed(1) + '" text-anchor="end" fill="#7a8d9e" font-size="10" font-family="monospace">' + tk + '°</text>');
    });

    // Initial temp marker, target marker, final temp marker
    var yInit = ty(inp.liquidTempC);
    var yTgt = ty(inp.targetTempC);
    var yFin = ty(cur.finalTempC);

    // Fill mercury from -10 to finalTempC
    parts.push('<line x1="' + tx + '" y1="' + tBot + '" x2="' + tx + '" y2="' + yFin.toFixed(1) + '" stroke="' + liqColor + '" stroke-width="6" stroke-linecap="round"/>');

    // Init temp tick
    parts.push('<circle cx="' + tx + '" cy="' + yInit.toFixed(1) + '" r="4" fill="#c95224" stroke="#fff" stroke-width="1.2"/>');
    parts.push('<text x="' + (tx + 10) + '" y="' + (yInit + 4).toFixed(1) + '" fill="#c95224" font-size="11" font-family="monospace">初温 ' + fmt(inp.liquidTempC, 0) + '°C</text>');

    // Target temp line
    parts.push('<line x1="' + (tx - 6) + '" y1="' + yTgt.toFixed(1) + '" x2="' + (tx + 8) + '" y2="' + yTgt.toFixed(1) + '" stroke="#18725a" stroke-width="2" stroke-dasharray="2,2"/>');
    var closeTgt = Math.abs(yTgt - yFin) < 18;
    var finLblY = closeTgt ? Math.max(52, yFin - 5) : (Math.abs(yFin - yInit) < 16 ? (yFin + 15) : (yFin + 4));
    var tgtLblY = closeTgt ? Math.min(252, yFin + 13) : (yTgt + 4);
    parts.push('<text x="' + (tx + 10) + '" y="' + tgtLblY.toFixed(1) + '" fill="#18725a" font-size="11" font-family="monospace">目标 ' + fmt(inp.targetTempC, 0) + '°C</text>');

    // Final temp badge
    parts.push('<circle cx="' + tx + '" cy="' + yFin.toFixed(1) + '" r="5.5" fill="' + liqColor + '" stroke="#fff" stroke-width="1.6"/>');
    parts.push('<text x="' + (tx + 10) + '" y="' + finLblY.toFixed(1) + '" fill="#132230" font-size="12" font-weight="800" font-family="monospace">终温 ' + fmt(cur.finalTempC, 1) + '°C</text>');

    parts.push('<text x="' + tx + '" y="266" text-anchor="middle" fill="#546677" font-size="11">温度标尺</text>');

    els.vesselSvg.innerHTML = parts.join('');
  }

  function renderError(errors) {
    lastResult = null;
    els.errorBanner.classList.add('show');
    els.errorList.innerHTML = errors.map(function (e) { return '<li>' + escHtml(e) + '</li>'; }).join('');
    els.verdictBox.className = 'verdict-box danger';
    els.verdictTitle.textContent = '参数无效，已暂停热平衡计算';
    els.phaseChip.textContent = '—';
    els.cupMeta.textContent = '—';
    renderVesselSvg(null, null);
    els.ftLiq.textContent = '—'; els.ftMelt.textContent = '—'; els.ftRem.textContent = '—';
    els.kpiTemp.textContent = '—'; els.kpiTempSub.textContent = '';
    els.kpiConc.textContent = '—'; els.kpiConcSub.textContent = '';
    els.kpiReqIce.textContent = '—'; els.kpiReqIceSub.textContent = '';
    els.kpiLatent.textContent = '—'; els.kpiLatentSub.textContent = '';
    els.energyTotal.textContent = '—';
    els.segSens.style.width = '0%'; els.segLat.style.width = '0%'; els.segWarm.style.width = '0%';
    els.lgSens.textContent = '—'; els.lgLat.textContent = '—'; els.lgWarm.textContent = '—';
    els.steelText.textContent = '请修正输入参数后查看对比。';
    els.sugList.innerHTML = '<div class="sug-item"><p>参数无效，无法生成调冰改法。</p></div>';
    els.scanBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);">参数无效，对照表已清空</td></tr>';
    setExportsEnabled(false);
  }

  function renderResult(res) {
    lastResult = res;
    var inp = res.input;
    var c = res.current;
    els.errorBanner.classList.remove('show');
    els.errorList.innerHTML = '';
    setExportsEnabled(true);

    els.cupMeta.textContent = fmt(inp.liquidG, 0) + 'g ' + fmt(inp.liquidTempC, 0) + '°C 液 + ' + fmt(inp.iceG, 0) + 'g 冰';
    els.ftLiq.textContent = fmt(c.finalLiquidG, 1) + ' g';
    els.ftMelt.textContent = fmt(c.meltedG, 1) + ' g';
    els.ftRem.textContent = fmt(c.remainingIceG, 1) + ' g';

    els.verdictBox.className = 'verdict-box ' + c.tone;
    els.verdictTitle.textContent = c.verdictTitle;
    els.phaseChip.textContent = c.phaseLabel;

    renderVesselSvg(c, inp);

    // KPIs
    els.kpiTemp.textContent = fmt(c.finalTempC, 2) + ' °C';
    els.kpiTempSub.textContent = '较初温下降 ' + fmt(inp.liquidTempC - c.finalTempC, 2) + ' °C（目标 ' + fmt(inp.targetTempC, 0) + ' °C）';

    els.kpiConc.textContent = fmt(c.origConcPct, 1) + '%';
    els.kpiConcSub.textContent = '化冰水占 ' + fmt(c.dilutionPct, 1) + '%（总液重 ' + fmt(c.finalLiquidG, 0) + ' g）';

    if (c.target.alreadyBelow) {
      els.kpiReqIce.textContent = '0 g';
      els.kpiReqIceSub.textContent = '液体初温已不高于目标温度';
    } else if (c.target.reqIceG !== null) {
      els.kpiReqIce.textContent = fmt(c.target.reqIceG, 1) + ' g';
      els.kpiReqIceSub.textContent = '届时原液浓度约 ' + fmt(c.target.reqIceConcPct, 1) + '%';
    } else {
      els.kpiReqIce.textContent = '—';
      els.kpiReqIceSub.textContent = '';
    }

    els.kpiLatent.textContent = fmt(c.energy.latentSharePct, 1) + '%';
    els.kpiLatentSub.textContent = '熔化吸热 ' + fmt(Math.max(0, c.energy.qLatentKJ), 2) + ' kJ / 总吸热 ' + fmt(Math.max(0, c.energy.qFromWarmKJ), 2) + ' kJ';

    // Energy bar
    var eSens = Math.max(0, c.energy.qIceSensKJ);
    var eLat = Math.max(0, c.energy.qLatentKJ);
    var eWarm = Math.max(0, c.energy.qIceWaterWarmKJ);
    var eSum = eSens + eLat + eWarm;
    if (eSum > 1e-6) {
      els.segSens.style.width = ((eSens / eSum) * 100).toFixed(1) + '%';
      els.segLat.style.width = ((eLat / eSum) * 100).toFixed(1) + '%';
      els.segWarm.style.width = ((eWarm / eSum) * 100).toFixed(1) + '%';
    } else {
      els.segSens.style.width = '0%'; els.segLat.style.width = '0%'; els.segWarm.style.width = '0%';
    }
    els.energyTotal.textContent = '冰侧总吸热 ' + fmt(eSum, 2) + ' kJ';
    els.lgSens.textContent = fmt(eSens, 2) + ' kJ';
    els.lgLat.textContent = fmt(eLat, 2) + ' kJ';
    els.lgWarm.textContent = fmt(eWarm, 2) + ' kJ';

    // Stainless steel comparison
    var st = c.steelCompare;
    var dropPhrase = st.sameMassDropC >= 0
      ? ('仅降 ' + fmt(st.sameMassDropC, 2) + ' °C，对比真冰降了 ' + fmt(st.iceDropC, 2) + ' °C')
      : ('受漏热影响反而净升 ' + fmt(-st.sameMassDropC, 2) + ' °C，未计沸腾汽化；对比真冰降了 ' + fmt(st.iceDropC, 2) + ' °C');
    var steelMsg = '投入同等 ' + fmt(inp.iceG, 0) + ' g（' + fmt(inp.iceTempC, 0) + ' °C）不锈钢冰粒，虽不稀释，但因缺少熔化潜热，理论平衡温为 ' +
      fmt(st.sameMassFinalTempC, 2) + ' °C（' + dropPhrase + '）。';
    if (st.equivMassG !== null && st.equivMassG > 0) {
      steelMsg += '想靠不锈钢达到真冰同等终温，约需 ' + fmt(st.equivMassG, 1) + ' g 钢块（约为冰重的 ' + fmt(st.equivMassG / inp.iceG, 1) + ' 倍）。';
    }
    els.steelText.textContent = steelMsg;

    // Suggestions
    if (!res.suggestions || res.suggestions.length === 0) {
      els.sugList.innerHTML = '<div class="sug-item"><h4>当前冰量已达到目标温度</h4><p>可点击右侧不同冰量档位，或在上方微调原液初温与杯体热容观察稀释度变化。</p></div>';
    } else {
      els.sugList.innerHTML = res.suggestions.map(function (s, idx) {
        return '<div class="sug-item"><h4>' + escHtml(s.title) + '</h4><p>' + escHtml(s.summary) + '</p>' +
          '<button type="button" class="btn primary" data-sug-idx="' + idx + '">采用此改法</button></div>';
      }).join('');
    }

    // Scan table
    els.scanBody.innerHTML = res.iceScan.map(function (r) {
      var isCur = Math.abs(r.iceG - inp.iceG) < 0.5;
      return '<tr class="click-row' + (isCur ? ' cur-row' : '') + '" data-ice="' + r.iceG + '">' +
        '<td>' + r.iceG + ' g</td>' +
        '<td>' + fmt(r.finalTempC, 1) + ' °C</td>' +
        '<td>' + fmt(r.meltedG, 0) + ' / ' + fmt(r.remainingIceG, 0) + ' g</td>' +
        '<td>' + fmt(r.origConcPct, 1) + '%</td>' +
        '<td><span class="tag-s ' + (r.reachedTarget ? 'ok' : 'hot') + '">' + (r.reachedTarget ? '达标' : '偏热') + '</span></td>' +
        '</tr>';
    }).join('');
  }

  function recompute(persist) {
    var raw = readRawInputs();
    var res = Core.analyze(raw);
    if (!res.ok) { renderError(res.errors); return; }
    state = Core.cloneInput(res.input);
    if (persist !== false) saveLocal();
    renderResult(res);
  }

  // Exports
  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }
  function csvSafe(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    if (!lastResult || !lastResult.ok) return;
    var lines = [['投入冰量(g)', '平衡终温(°C)', '化冰量(g)', '剩冰量(g)', '原液浓度(%)', '是否达标'].map(csvSafe).join(',')];
    lastResult.iceScan.forEach(function (r) {
      lines.push([r.iceG, r.finalTempC.toFixed(2), r.meltedG.toFixed(1), r.remainingIceG.toFixed(1), r.origConcPct.toFixed(2), r.reachedTarget ? '是' : '否'].map(csvSafe).join(','));
    });
    triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), 'ice-melt-scan.csv');
    setStatus('已导出 CSV（冰量梯度终温与稀释表）。');
  }

  function exportMd() {
    if (!lastResult || !lastResult.ok) return;
    var inp = lastResult.input;
    var c = lastResult.current;
    var md = [
      '# 冰化了还不够凉 — 固液相变降温与稀释计算单',
      '',
      '> 提示：默认数值为虚构工程示例，按 1 atm 绝热平衡与 0 °C 冰点近似计算，不含融冰动力学时间曲线。',
      '',
      '## 当前设定与热平衡结果',
      '- 液体：' + inp.liquidG + ' g · 初温 ' + inp.liquidTempC + ' °C · 比热容 ' + inp.liquidCp + ' kJ/(kg·K)',
      '- 冰块：' + inp.iceG + ' g · 初温 ' + inp.iceTempC + ' °C · 目标温度 ' + inp.targetTempC + ' °C',
      '- 杯体与漏热：杯体 ' + inp.cupG + ' g（Cp=' + inp.cupCp + '），漏热 ' + inp.heatLeakKJ + ' kJ',
      '- **结论**：' + c.verdictTitle,
      '- **终温与相态**：' + fmt(c.finalTempC, 2) + ' °C（' + c.phaseLabel + '）',
      '- **化冰与稀释**：化冰 ' + fmt(c.meltedG, 1) + ' g / 剩冰 ' + fmt(c.remainingIceG, 1) + ' g，原液浓度保留 ' + fmt(c.origConcPct, 1) + '%',
      '- **达标需冰量**：' + (c.target.alreadyBelow ? '0 g' : fmt(c.target.reqIceG, 1) + ' g'),
      '- **同质量不锈钢冰粒对照**：终温 ' + fmt(c.steelCompare.sameMassFinalTempC, 2) + ' °C' + (c.steelCompare.equivMassG ? ('，达到同终温需 ' + fmt(c.steelCompare.equivMassG, 1) + ' g 钢块') : ''),
      '',
      '## 不同加冰量对照',
      '| 冰量 | 平衡终温 | 化冰 / 剩冰 | 原液浓度 | 达标 |',
      '|---|---|---|---|---|'
    ];
    lastResult.iceScan.forEach(function (r) {
      md.push('| ' + r.iceG + ' g | ' + fmt(r.finalTempC, 1) + ' °C | ' + fmt(r.meltedG, 0) + ' / ' + fmt(r.remainingIceG, 0) + ' g | ' + fmt(r.origConcPct, 1) + '% | ' + (r.reachedTarget ? '达标' : '偏热') + ' |');
    });
    triggerDownload(new Blob([md.join('\n')], { type: 'text/markdown;charset=utf-8' }), 'ice-melt-report.md');
    setStatus('已导出 Markdown 报告。');
  }

  function exportJson() {
    if (!lastResult || !lastResult.ok) return;
    var c = lastResult.current;
    var payload = {
      app: 'ice-melt',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      input: lastResult.input,
      summary: {
        phase: c.phase,
        finalTempC: Number(c.finalTempC.toFixed(4)),
        meltedG: Number(c.meltedG.toFixed(2)),
        remainingIceG: Number(c.remainingIceG.toFixed(2)),
        origConcPct: Number(c.origConcPct.toFixed(2)),
        reqIceG: c.target.reqIceG !== null ? Number(c.target.reqIceG.toFixed(2)) : 0
      }
    };
    triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), 'ice-melt-backup.json');
    setStatus('已导出 JSON 备份。');
  }

  function wrapText(ctx, text, maxW) {
    var lines = [], cur = '';
    for (var i = 0; i < text.length; i++) {
      var t = cur + text[i];
      if (ctx.measureText(t).width > maxW && cur.length > 0) { lines.push(cur); cur = text[i]; } else { cur = t; }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function exportPng() {
    if (!lastResult || !lastResult.ok) return;
    var inp = lastResult.input;
    var c = lastResult.current;
    var W = 1080, H = 1350;
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, W, H);

    // Header
    ctx.fillStyle = '#132230';
    ctx.fillRect(0, 0, W, 224);
    ctx.fillStyle = '#7bc4e8';
    ctx.font = 'bold 24px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('固液相变降温与化冰稀释体检卡', 64, 72);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('冰化了还不够凉', 64, 144);
    ctx.fillStyle = '#b4c8d8';
    ctx.font = '23px monospace';
    ctx.fillText(inp.liquidG + 'g (' + inp.liquidTempC + '°C)  +  ' + inp.iceG + 'g 冰 (' + inp.iceTempC + '°C)  |  目标 ' + inp.targetTempC + '°C', 64, 192);

    // Verdict strip
    var vBg = c.tone === 'danger' ? '#fdecec' : (c.tone === 'warn' ? '#fdf4e1' : '#e5f6f0');
    var vInk = c.tone === 'danger' ? '#b52a2a' : (c.tone === 'warn' ? '#9b5d09' : '#18725a');
    ctx.fillStyle = vBg;
    ctx.fillRect(64, 254, W - 128, 92);
    ctx.fillStyle = vInk;
    ctx.font = 'bold 28px -apple-system, "PingFang SC", sans-serif';
    wrapText(ctx, c.verdictTitle, W - 176).slice(0, 2).forEach(function (ln, idx) {
      ctx.fillText(ln, 88, 294 + idx * 34);
    });

    // 4 KPI boxes
    var kpis = [
      { l: '热平衡终温', v: fmt(c.finalTempC, 2) + ' °C', s: c.phaseLabel },
      { l: '原液浓度保留率', v: fmt(c.origConcPct, 1) + '%', s: '化冰 ' + fmt(c.meltedG, 1) + 'g / 剩冰 ' + fmt(c.remainingIceG, 1) + 'g' },
      { l: '达标目标温需冰量', v: c.target.alreadyBelow ? '0 g' : (fmt(c.target.reqIceG, 1) + ' g'), s: c.target.alreadyBelow ? '初温已达标' : ('达标后原液约 ' + fmt(c.target.reqIceConcPct, 1) + '%') },
      { l: '熔化潜热吸冷占比', v: fmt(c.energy.latentSharePct, 1) + '%', s: '潜热 ' + fmt(Math.max(0, c.energy.qLatentKJ), 2) + ' kJ' }
    ];
    for (var i = 0; i < 4; i++) {
      var bx = 64 + (i % 2) * 488;
      var by = 374 + Math.floor(i / 2) * 144;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx, by, 464, 124);
      ctx.strokeStyle = '#d4dfe9';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, 464, 124);
      ctx.fillStyle = '#546677';
      ctx.font = '22px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(kpis[i].l, bx + 24, by + 36);
      ctx.fillStyle = '#132230';
      ctx.font = 'bold 38px monospace';
      ctx.fillText(kpis[i].v, bx + 24, by + 84);
      ctx.fillStyle = '#6c7d8e';
      ctx.font = '19px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(kpis[i].s, bx + 24, by + 112);
    }

    // Steel comparison box
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(64, 676, W - 128, 160);
    ctx.strokeStyle = '#d4dfe9';
    ctx.strokeRect(64, 676, W - 128, 160);
    ctx.fillStyle = '#1b6ca8';
    ctx.font = 'bold 24px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('无稀释不锈钢冰粒对照（c = 0.50 kJ/(kg·K)，无熔化潜热）', 90, 720);
    ctx.fillStyle = '#132230';
    ctx.font = '21px -apple-system, "PingFang SC", sans-serif';
    var stLine = '同样 ' + fmt(inp.iceG, 0) + 'g 钢块终温为 ' + fmt(c.steelCompare.sameMassFinalTempC, 2) + ' °C（仅降 ' + fmt(c.steelCompare.sameMassDropC, 2) + ' °C）；' +
      (c.steelCompare.equivMassG ? ('要达到真冰的 ' + fmt(c.finalTempC, 1) + ' °C 约需 ' + fmt(c.steelCompare.equivMassG, 0) + ' g 钢块。') : '');
    wrapText(ctx, stLine, W - 180).slice(0, 2).forEach(function (ln, li) {
      ctx.fillText(ln, 90, 764 + li * 34);
    });

    // Ice scan summary box
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(64, 862, W - 128, 336);
    ctx.strokeStyle = '#d4dfe9';
    ctx.strokeRect(64, 862, W - 128, 336);
    ctx.fillStyle = '#132230';
    ctx.font = 'bold 24px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('不同加冰量下的终温与原液浓度对照', 90, 906);

    lastResult.iceScan.forEach(function (r, idx) {
      var ry = 950 + idx * 40;
      ctx.fillStyle = '#546677';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(r.iceG + ' g 冰', 90, ry);
      ctx.fillStyle = '#132230';
      ctx.font = '20px monospace';
      ctx.fillText('终温 ' + fmt(r.finalTempC, 1) + ' °C', 260, ry);
      ctx.fillText('化冰 ' + fmt(r.meltedG, 0) + 'g / 剩 ' + fmt(r.remainingIceG, 0) + 'g', 470, ry);
      ctx.fillStyle = r.reachedTarget ? '#18725a' : '#b52a2a';
      ctx.textAlign = 'right';
      ctx.fillText('原液 ' + fmt(r.origConcPct, 1) + '% · ' + (r.reachedTarget ? '达标' : '偏热'), W - 90, ry);
      ctx.textAlign = 'left';
    });

    // Footer
    ctx.fillStyle = '#546677';
    ctx.font = '19px -apple-system, "PingFang SC", sans-serif';
    var foot = '声明：默认数值为虚构工程示例；按 1 atm 绝热热平衡与 0°C 冰点近似计算，不含融冰速度曲线。';
    wrapText(ctx, foot, W - 128).slice(0, 2).forEach(function (ln, li) {
      ctx.fillText(ln, 64, 1252 + li * 28);
    });

    canvas.toBlob(function (blob) {
      if (!blob) return;
      triggerDownload(blob, 'ice-melt-card.png');
      setStatus('已导出 1080×1350 结果卡 PNG。');
    }, 'image/png');
  }

  // Presets
  Core.PRESETS.forEach(function (p) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.textContent = p.label;
    btn.title = p.note;
    btn.addEventListener('click', function () {
      lastUndoSnapshot = null;
      els.undoBar.classList.remove('show');
      state = Core.cloneInput(p.input);
      syncInputs();
      recompute(true);
      setStatus('已切换示例：' + p.label);
    });
    els.presetBar.appendChild(btn);
  });

  [els.inpLiqG, els.inpLiqT, els.inpLiqCp, els.inpTargetT, els.inpIceG, els.inpIceT, els.inpCupG, els.inpCupCp, els.inpLeak].forEach(function (el) {
    el.addEventListener('input', function () { recompute(true); });
    el.addEventListener('change', function () { recompute(true); });
  });

  els.sugList.addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-sug-idx]');
    if (!btn || !lastResult || !lastResult.ok) return;
    var sug = lastResult.suggestions[Number(btn.getAttribute('data-sug-idx'))];
    if (!sug || !sug.patch) return;
    lastUndoSnapshot = Core.cloneInput(state);
    lastUndoLabel = sug.title;
    Object.keys(sug.patch).forEach(function (k) { state[k] = sug.patch[k]; });
    syncInputs();
    recompute(true);
    els.undoText.textContent = '已采用：' + lastUndoLabel;
    els.undoBar.classList.add('show');
    setStatus('已采用改法并重新计算热平衡。');
  });

  els.btnUndo.addEventListener('click', function () {
    if (!lastUndoSnapshot) return;
    state = Core.cloneInput(lastUndoSnapshot);
    lastUndoSnapshot = null;
    els.undoBar.classList.remove('show');
    syncInputs();
    recompute(true);
    setStatus('已撤销上次采用，恢复修改前参数。');
  });

  els.scanBody.addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr[data-ice]');
    if (!tr) return;
    var g = Number(tr.getAttribute('data-ice'));
    if (!Number.isFinite(g)) return;
    els.inpIceG.value = String(g);
    recompute(true);
    setStatus('已将投入冰量切至 ' + g + ' g。');
  });

  els.btnReset.addEventListener('click', function () {
    lastUndoSnapshot = null;
    els.undoBar.classList.remove('show');
    state = Core.cloneInput(Core.DEFAULT_INPUT);
    syncInputs();
    recompute(true);
    setStatus('已恢复默认虚构工程示例。');
  });

  els.btnImportJson.addEventListener('click', function () {
    els.fileImport.value = '';
    els.fileImport.click();
  });

  els.fileImport.addEventListener('change', function () {
    var f = els.fileImport.files && els.fileImport.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ''));
        var cand = parsed && parsed.input ? parsed.input : parsed;
        var chk = Core.validateInput(cand);
        if (!chk.ok) {
          setStatus('导入失败：JSON 参数无效（' + chk.errors[0] + '），已保留当前输入。');
          return;
        }
        state = Core.cloneInput(chk.input);
        lastUndoSnapshot = null;
        els.undoBar.classList.remove('show');
        syncInputs();
        recompute(true);
        setStatus('已导入 JSON 备份并重新计算。');
      } catch (e) {
        setStatus('导入失败：文件不是合法的 JSON 格式，已保留当前输入。');
      }
    };
    reader.readAsText(f, 'utf-8');
  });

  els.btnCsv.addEventListener('click', exportCsv);
  els.btnMd.addEventListener('click', exportMd);
  els.btnJson.addEventListener('click', exportJson);
  els.btnPng.addEventListener('click', exportPng);

  var restored = loadLocal();
  syncInputs();
  recompute(false);
  setStatus(restored ? '已从本机浏览器恢复上次保存的投冰参数。' : '当前加载默认虚构工程示例（300g 85°C 热饮 + 80g -18°C 冰）。');
})();
