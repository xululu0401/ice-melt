(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AppCore = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var C_WATER = 4.184;   // kJ/(kg·K)
  var C_ICE = 2.09;      // kJ/(kg·K)
  var L_FUSION = 333.55; // kJ/kg
  var C_STEEL = 0.50;    // kJ/(kg·K) reference 304 stainless steel

  var DEFAULT_INPUT = {
    liquidG: 300,
    liquidTempC: 85,
    liquidCp: 4.184,
    iceG: 80,
    iceTempC: -18,
    targetTempC: 10,
    cupG: 250,
    cupCp: 0.84,
    heatLeakKJ: 0
  };

  var PRESETS = [
    {
      id: 'hot_tea_80g',
      label: '默认虚构示例（300g 85°C热茶 + 80g冰）',
      note: '虚构示例：热茶直接加80g冰，冰全化光终温仍52.7°C，远不够凉',
      input: Object.assign({}, DEFAULT_INPUT)
    },
    {
      id: 'japanese_iced_coffee',
      label: '日式急冷手冲示例（180g 90°C浓缩 + 150g冰）',
      note: '虚构示例：高浓度热液配大量冰，融冰正好补足水量且拉到冰爽区',
      input: {
        liquidG: 180, liquidTempC: 90, liquidCp: 4.184,
        iceG: 150, iceTempC: -12, targetTempC: 8,
        cupG: 200, cupCp: 0.84, heatLeakKJ: 0
      }
    },
    {
      id: 'room_soda_chill',
      label: '常温汽水冰镇示例（330g 25°C + 120g冰）',
      note: '虚构示例：常温饮料投入较多冰块进入0°C冰水共存态，还有剩余浮冰',
      input: {
        liquidG: 330, liquidTempC: 25, liquidCp: 4.184,
        iceG: 120, iceTempC: -18, targetTempC: 4,
        cupG: 200, cupCp: 0.84, heatLeakKJ: 0
      }
    },
    {
      id: 'whisky_rocks',
      label: '烈酒加单颗大冰示例（60g 22°C烈酒 + 45g冰）',
      note: '虚构示例：较低比热容液体（3.50）配一颗大冰，对比不锈钢冰粒差异',
      input: {
        liquidG: 60, liquidTempC: 22, liquidCp: 3.50,
        iceG: 45, iceTempC: -18, targetTempC: 2,
        cupG: 220, cupCp: 0.84, heatLeakKJ: 0
      }
    }
  ];

  function cloneInput(inp) {
    return {
      liquidG: inp.liquidG,
      liquidTempC: inp.liquidTempC,
      liquidCp: inp.liquidCp,
      iceG: inp.iceG,
      iceTempC: inp.iceTempC,
      targetTempC: inp.targetTempC,
      cupG: inp.cupG,
      cupCp: inp.cupCp,
      heatLeakKJ: inp.heatLeakKJ
    };
  }

  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function validateInput(raw) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, errors: ['输入对象为空或格式不正确'] };
    }
    var errors = [];
    var liquidG = Number(raw.liquidG);
    if (!isNum(liquidG) || liquidG < 20 || liquidG > 10000) {
      errors.push('液体质量需在 20 到 10,000 g 之间');
    }
    var liquidTempC = Number(raw.liquidTempC);
    if (!isNum(liquidTempC) || liquidTempC < 0.1 || liquidTempC > 100) {
      errors.push('液体初温需在 0.1 到 100 °C 之间');
    }
    var liquidCp = Number(raw.liquidCp);
    if (!isNum(liquidCp) || liquidCp < 1.5 || liquidCp > 4.5) {
      errors.push('液体比热容需在 1.5 到 4.5 kJ/(kg·K) 之间');
    }
    var iceG = Number(raw.iceG);
    if (!isNum(iceG) || iceG < 5 || iceG > 5000) {
      errors.push('冰块质量需在 5 到 5,000 g 之间');
    }
    var iceTempC = Number(raw.iceTempC);
    if (!isNum(iceTempC) || iceTempC < -30 || iceTempC > 0) {
      errors.push('冰块初温需在 -30 到 0 °C 之间');
    }
    var targetTempC = Number(raw.targetTempC);
    if (!isNum(targetTempC) || targetTempC < 0 || targetTempC > 60) {
      errors.push('期望目标温度需在 0 到 60 °C 之间');
    }
    var cupG = Number(raw.cupG);
    if (!isNum(cupG) || cupG < 0 || cupG > 3000) {
      errors.push('杯体质量需在 0 到 3,000 g 之间');
    }
    var cupCp = Number(raw.cupCp);
    if (!isNum(cupCp) || cupCp < 0 || cupCp > 2.0) {
      errors.push('杯体比热容需在 0 到 2.0 kJ/(kg·K) 之间');
    }
    var heatLeakKJ = Number(raw.heatLeakKJ);
    if (!isNum(heatLeakKJ) || heatLeakKJ < 0 || heatLeakKJ > 500) {
      errors.push('环境漏热需在 0 到 500 kJ 之间');
    }

    if (errors.length > 0) {
      return { ok: false, errors: errors };
    }
    return {
      ok: true,
      errors: [],
      input: {
        liquidG: liquidG,
        liquidTempC: liquidTempC,
        liquidCp: liquidCp,
        iceG: iceG,
        iceTempC: iceTempC,
        targetTempC: targetTempC,
        cupG: cupG,
        cupCp: cupCp,
        heatLeakKJ: heatLeakKJ
      }
    };
  }

  function solveEquilibrium(inp, iceOverrideG) {
    var iceG = typeof iceOverrideG === 'number' ? iceOverrideG : inp.iceG;
    var mL = inp.liquidG / 1000;
    var mI = iceG / 1000;
    var mC = inp.cupG / 1000;
    var qLeak = inp.heatLeakKJ;

    var cWarm = mL * inp.liquidCp + mC * inp.cupCp; // kJ/K for liquid + cup
    var qWarm = cWarm * inp.liquidTempC + qLeak;    // kJ released cooling liquid+cup to 0°C + leak
    var qIceSens = mI * C_ICE * (0 - inp.iceTempC); // kJ to warm ice to 0°C
    var qIceLat = mI * L_FUSION;                    // kJ to melt all ice at 0°C

    var hNet = qWarm - qIceSens - qIceLat;

    var phase;       // 'all_melted' | 'ice_water' | 'partial_freeze' | 'all_frozen'
    var phaseLabel;
    var finalTempC;
    var meltedG;
    var remainingIceG;
    var frozenLiquidG = 0;
    var qIceWaterWarm = 0;
    var qLatentUsed = 0;
    var qIceSensUsed = 0;

    if (hNet > 1e-12) {
      // All ice melted, final temp > 0°C
      phase = 'all_melted';
      phaseLabel = '冰块全部融化';
      var cAllLiq = cWarm + mI * C_WATER;
      finalTempC = hNet / cAllLiq;
      meltedG = iceG;
      remainingIceG = 0;
      qIceSensUsed = qIceSens;
      qLatentUsed = qIceLat;
      qIceWaterWarm = mI * C_WATER * finalTempC;
    } else if (qWarm >= qIceSens - 1e-12) {
      // Ice-water coexistence at 0°C
      phase = 'ice_water';
      phaseLabel = '0°C 冰水共存（有剩余浮冰）';
      finalTempC = 0;
      var mMelt = Math.min(mI, Math.max(0, (qWarm - qIceSens) / L_FUSION));
      meltedG = mMelt * 1000;
      remainingIceG = Math.max(0, iceG - meltedG);
      qIceSensUsed = qIceSens;
      qLatentUsed = mMelt * L_FUSION;
      qIceWaterWarm = 0;
    } else {
      // Extreme subzero ice freezes part or all of the liquid
      var excessCold = qIceSens - qWarm; // > 0
      var qFreezeAll = mL * L_FUSION;
      if (excessCold <= qFreezeAll + 1e-12) {
        phase = 'partial_freeze';
        phaseLabel = '0°C 冰量极大（部分原液被冻住）';
        finalTempC = 0;
        meltedG = 0;
        var mFreeze = Math.min(mL, excessCold / L_FUSION);
        frozenLiquidG = mFreeze * 1000;
        remainingIceG = iceG + frozenLiquidG;
        qIceSensUsed = qIceSens;
        qLatentUsed = -mFreeze * L_FUSION;
      } else {
        phase = 'all_frozen';
        phaseLabel = '全冻实（终温低于 0°C）';
        meltedG = 0;
        frozenLiquidG = inp.liquidG;
        remainingIceG = iceG + inp.liquidG;
        var cAllSolid = (mL + mI) * C_ICE + mC * inp.cupCp;
        finalTempC = -(excessCold - qFreezeAll) / cAllSolid;
        qIceSensUsed = mI * C_ICE * (finalTempC - inp.iceTempC);
        qLatentUsed = -qFreezeAll;
      }
    }

    var finalLiquidG = Math.max(0, inp.liquidG - frozenLiquidG + meltedG);
    var origConcPct = finalLiquidG > 1e-9 ? ((inp.liquidG - frozenLiquidG) / finalLiquidG) * 100 : 0;
    var dilutionPct = finalLiquidG > 1e-9 ? (meltedG / finalLiquidG) * 100 : 0;

    // Cooling absorbed by ice total (when melting/warming):
    var qFromWarm = cWarm * (inp.liquidTempC - finalTempC) + qLeak;
    var latentSharePct = (qFromWarm > 1e-9 && qLatentUsed > 0) ? (qLatentUsed / qFromWarm) * 100 : 0;

    // Required ice to reach targetTempC
    var reqIceG = null;
    var reqIceConcPct = null;
    var alreadyBelowTarget = inp.liquidTempC <= inp.targetTempC + 1e-9 && qLeak <= 1e-9;
    if (!alreadyBelowTarget) {
      var qNeedTarget = cWarm * (inp.liquidTempC - inp.targetTempC) + qLeak;
      if (qNeedTarget > 0) {
        var qPerKgIce = C_ICE * (0 - inp.iceTempC) + L_FUSION + C_WATER * inp.targetTempC;
        reqIceG = (qNeedTarget / qPerKgIce) * 1000;
        reqIceConcPct = (inp.liquidG / (inp.liquidG + reqIceG)) * 100;
      } else {
        reqIceG = 0;
        reqIceConcPct = 100;
      }
    }

    // Stainless steel ice cube comparison (same mass iceG, same initial temp iceTempC, NO phase change)
    var steelFinalTempC = (cWarm * inp.liquidTempC + mI * C_STEEL * inp.iceTempC + qLeak) / (cWarm + mI * C_STEEL);
    var steelDropC = inp.liquidTempC - steelFinalTempC;
    var iceDropC = inp.liquidTempC - finalTempC;
    var steelEquivG = null;
    if (finalTempC > inp.iceTempC + 1e-6 && qFromWarm > 0) {
      steelEquivG = (qFromWarm / (C_STEEL * (finalTempC - inp.iceTempC))) * 1000;
    }

    // Verdict classification
    var reachedTarget = finalTempC <= inp.targetTempC + 0.05;
    var tone;
    var verdictTitle;
    if (phase === 'all_frozen' || phase === 'partial_freeze') {
      tone = 'warn';
      verdictTitle = '冰量过大：零下冰块把部分原液冻住了（终温 ' + finalTempC.toFixed(1) + ' °C）';
    } else if (!reachedTarget) {
      tone = 'danger';
      verdictTitle = '冰化光了还不够凉：终温 ' + finalTempC.toFixed(1) + ' °C（比目标高 ' + (finalTempC - inp.targetTempC).toFixed(1) + ' °C）';
    } else if (origConcPct < 65) {
      tone = 'warn';
      verdictTitle = '够凉但明显化淡：终温 ' + finalTempC.toFixed(1) + ' °C，原液浓度只剩 ' + origConcPct.toFixed(1) + '%';
    } else {
      tone = 'safe';
      verdictTitle = '达标且风味保留较好：终温 ' + finalTempC.toFixed(1) + ' °C，原液占 ' + origConcPct.toFixed(1) + '%';
    }

    return {
      iceG: iceG,
      phase: phase,
      phaseLabel: phaseLabel,
      finalTempC: finalTempC,
      reachedTarget: reachedTarget,
      meltedG: meltedG,
      remainingIceG: remainingIceG,
      frozenLiquidG: frozenLiquidG,
      finalLiquidG: finalLiquidG,
      origConcPct: origConcPct,
      dilutionPct: dilutionPct,
      energy: {
        qWarmToZeroKJ: qWarm,
        qFromWarmKJ: qFromWarm,
        qIceSensKJ: qIceSensUsed,
        qLatentKJ: qLatentUsed,
        qIceWaterWarmKJ: qIceWaterWarm,
        latentSharePct: latentSharePct
      },
      target: {
        alreadyBelow: alreadyBelowTarget,
        reqIceG: reqIceG,
        reqIceConcPct: reqIceConcPct
      },
      steelCompare: {
        sameMassFinalTempC: steelFinalTempC,
        sameMassDropC: steelDropC,
        iceDropC: iceDropC,
        equivMassG: steelEquivG
      },
      tone: tone,
      verdictTitle: verdictTitle
    };
  }

  function buildSuggestions(inp, cur) {
    var list = [];
    // 1. Add exact required ice to hit target temp
    if (!cur.reachedTarget && cur.target.reqIceG !== null && cur.target.reqIceG > inp.iceG + 0.5 && cur.target.reqIceG <= 5000) {
      var targetIceCeil = Math.ceil(cur.target.reqIceG);
      var afterAdd = solveEquilibrium(inp, targetIceCeil);
      list.push({
        id: 'add_ice_to_target',
        title: '加冰至 ' + targetIceCeil + ' g（刚好拉到 ' + inp.targetTempC + ' °C 目标）',
        summary: '按当前热液初温与杯体热容，至少需 ' + cur.target.reqIceG.toFixed(1) + ' g 冰才能压到 ' + inp.targetTempC + ' °C；届时原液浓度保留率将变为 ' + afterAdd.origConcPct.toFixed(1) + '%。',
        patch: { iceG: targetIceCeil }
      });
    }

    // 2. Pre-cool hot liquid to 40°C before adding ice (dramatically cuts dilution!)
    if (inp.liquidTempC > 45) {
      var preCool = solveEquilibrium(Object.assign(cloneInput(inp), { liquidTempC: 40 }));
      var preReq = preCool.target.reqIceG !== null ? Math.ceil(preCool.target.reqIceG) : null;
      list.push({
        id: 'precool_to_40',
        title: '先晾到 40 °C 再加冰（同量冰终温直降 ' + (cur.finalTempC - preCool.finalTempC).toFixed(1) + ' °C）',
        summary: '先把热液自然放凉到 40 °C 再投同样 ' + inp.iceG + ' g 冰，终温会降到 ' + preCool.finalTempC.toFixed(1) + ' °C' + (preReq !== null ? ('；若想达标 ' + inp.targetTempC + ' °C 也只需 ' + preReq + ' g 冰，少化一大半水') : '') + '。',
        patch: { liquidTempC: 40 }
      });
    }

    // 3. Pre-chill cup (ignore warm cup heat load by setting cupG=0) if cup is heavy & liquid hot
    if (inp.cupG >= 150 && inp.cupCp > 0.2 && inp.liquidTempC > 35) {
      var chilledCup = solveEquilibrium(Object.assign(cloneInput(inp), { cupG: 0 }));
      var diffT = cur.finalTempC - chilledCup.finalTempC;
      if (diffT >= 1.5) {
        list.push({
          id: 'prechill_cup',
          title: '先冰杯（去掉温热杯壁放热，终温再降 ' + diffT.toFixed(1) + ' °C）',
          summary: '当前 ' + inp.cupG + ' g 热杯壁自身就会释放 ' + ((inp.cupG / 1000) * inp.cupCp * (inp.liquidTempC - cur.finalTempC)).toFixed(1) + ' kJ 热量；提前冰杯（按杯体零放热计）终温可降至 ' + chilledCup.finalTempC.toFixed(1) + ' °C。',
          patch: { cupG: 0 }
        });
      }
    }

    return list;
  }

  function analyze(rawInput) {
    var val = validateInput(rawInput);
    if (!val.ok) {
      return { ok: false, errors: val.errors };
    }
    var inp = val.input;
    var cur = solveEquilibrium(inp);

    // Ice mass gradient scan (6 strictly increasing steps within [5, 5000])
    var baseSteps = [40, 80, 120, 180, 260, 360];
    if (inp.liquidG >= 1000) {
      var maxStep = Math.min(5000, Math.max(600, Math.round(inp.liquidG * 0.6)));
      var fracs = [0.12, 0.25, 0.40, 0.58, 0.78, 1.0];
      baseSteps = fracs.map(function (f) {
        return Math.min(5000, Math.max(5, Math.round((maxStep * f) / 10) * 10));
      });
    }
    var iceScan = baseSteps.map(function (g) {
      var r = solveEquilibrium(inp, g);
      return {
        iceG: g,
        finalTempC: r.finalTempC,
        meltedG: r.meltedG,
        remainingIceG: r.remainingIceG,
        origConcPct: r.origConcPct,
        phaseLabel: r.phaseLabel,
        reachedTarget: r.reachedTarget
      };
    });

    var suggestions = buildSuggestions(inp, cur);

    return {
      ok: true,
      input: inp,
      current: cur,
      iceScan: iceScan,
      suggestions: suggestions
    };
  }

  return {
    C_WATER: C_WATER,
    C_ICE: C_ICE,
    L_FUSION: L_FUSION,
    C_STEEL: C_STEEL,
    DEFAULT_INPUT: DEFAULT_INPUT,
    PRESETS: PRESETS,
    cloneInput: cloneInput,
    validateInput: validateInput,
    solveEquilibrium: solveEquilibrium,
    analyze: analyze
  };
}));
