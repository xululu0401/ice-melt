'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Independent enthalpy balance relative to 0°C liquid water.
function independentSolve(x, iceOverrideG = x.iceG) {
  const ml = x.liquidG / 1000;
  const mi = iceOverrideG / 1000;
  const mc = x.cupG / 1000;
  const cWarm = ml * x.liquidCp + mc * x.cupCp;
  const qWarm = cWarm * x.liquidTempC + x.heatLeakKJ;
  const qIceToZero = mi * Core.C_ICE * -x.iceTempC;
  const qMeltAll = mi * Core.L_FUSION;
  if (qWarm > qIceToZero + qMeltAll + 1e-12) {
    const t = (qWarm - qIceToZero - qMeltAll) / (cWarm + mi * Core.C_WATER);
    return { phase: 'all_melted', t, meltedG: iceOverrideG, remainingIceG: 0 };
  }
  if (qWarm >= qIceToZero - 1e-12) {
    const meltedG = Math.max(0, Math.min(iceOverrideG, ((qWarm - qIceToZero) / Core.L_FUSION) * 1000));
    return { phase: 'ice_water', t: 0, meltedG, remainingIceG: iceOverrideG - meltedG };
  }
  const excessCold = qIceToZero - qWarm;
  const qFreezeAll = ml * Core.L_FUSION;
  if (excessCold <= qFreezeAll + 1e-12) {
    const frozenG = Math.min(x.liquidG, (excessCold / Core.L_FUSION) * 1000);
    return { phase: 'partial_freeze', t: 0, meltedG: 0, remainingIceG: iceOverrideG + frozenG, frozenLiquidG: frozenG };
  }
  const t = -(excessCold - qFreezeAll) / ((ml + mi) * Core.C_ICE + mc * x.cupCp);
  return { phase: 'all_frozen', t, meltedG: 0, remainingIceG: iceOverrideG + x.liquidG, frozenLiquidG: x.liquidG };
}

test('1. Default scenario matches exact hand-derived energy and concentration numbers', () => {
  const res = Core.analyze(Core.DEFAULT_INPUT);
  assert.equal(res.ok, true);
  const c = res.current;
  assert.equal(c.phase, 'all_melted');
  const qWarm = (0.3 * 4.184 + 0.25 * 0.84) * 85;
  const qIceSens = 0.08 * 2.09 * 18;
  const qLatent = 0.08 * 333.55;
  const cAll = 0.3 * 4.184 + 0.25 * 0.84 + 0.08 * 4.184;
  const expectedT = (qWarm - qIceSens - qLatent) / cAll;
  assert.ok(Math.abs(expectedT - 52.6959) < 0.01);
  assert.ok(Math.abs(c.finalTempC - expectedT) < 1e-9);
  assert.equal(c.meltedG, 80);
  assert.equal(c.remainingIceG, 0);
  assert.ok(Math.abs(c.origConcPct - (300 / 380 * 100)) < 1e-9);
  assert.ok(Math.abs(c.target.reqIceG - 266.071) < 0.01);
  assert.equal(c.reachedTarget, false);
});

test('2. Three phase regimes are explicit: all melted, ice-water coexistence, and partial freezing', () => {
  const hot = Core.solveEquilibrium({ ...Core.DEFAULT_INPUT, iceG: 20 });
  assert.equal(hot.phase, 'all_melted');
  assert.ok(hot.finalTempC > 0);

  const coexist = Core.solveEquilibrium({ ...Core.DEFAULT_INPUT, liquidG: 250, liquidTempC: 15, cupG: 0, iceG: 100, iceTempC: -18 });
  assert.equal(coexist.phase, 'ice_water');
  assert.equal(coexist.finalTempC, 0);
  assert.ok(coexist.meltedG > 0 && coexist.meltedG < 100);
  assert.ok(coexist.remainingIceG > 0);

  const frozen = Core.solveEquilibrium({ ...Core.DEFAULT_INPUT, liquidG: 50, liquidTempC: 1, cupG: 0, iceG: 1000, iceTempC: -30 });
  assert.ok(frozen.phase === 'partial_freeze' || frozen.phase === 'all_frozen');
  assert.ok(frozen.frozenLiquidG > 0);
});

test('3. Independent enthalpy solver agrees over 300 randomized physically valid mixtures', () => {
  const rnd = mulberry32(20261213236);
  for (let i = 0; i < 300; i++) {
    const x = {
      liquidG: 20 + rnd() * 3000,
      liquidTempC: 0.2 + rnd() * 99,
      liquidCp: 1.5 + rnd() * 3,
      iceG: 5 + rnd() * 2000,
      iceTempC: -30 + rnd() * 30,
      targetTempC: rnd() * 60,
      cupG: rnd() * 1000,
      cupCp: rnd() * 1.5,
      heatLeakKJ: rnd() * 30
    };
    const actual = Core.solveEquilibrium(x);
    const ref = independentSolve(x);
    assert.equal(actual.phase, ref.phase, `phase mismatch case ${i}`);
    assert.ok(Math.abs(actual.finalTempC - ref.t) < 1e-8, `temperature mismatch case ${i}`);
    assert.ok(Math.abs(actual.meltedG - ref.meltedG) < 1e-7, `melt mismatch case ${i}`);
    assert.ok(Math.abs(actual.remainingIceG - ref.remainingIceG) < 1e-7, `remaining ice mismatch case ${i}`);
  }
});

test('4. More ice monotonically lowers equilibrium temperature and reduces concentration', () => {
  let prevTemp = Infinity;
  let prevConc = 101;
  for (const iceG of [10, 30, 60, 100, 150, 250, 400]) {
    const r = Core.solveEquilibrium(Core.DEFAULT_INPUT, iceG);
    assert.ok(r.finalTempC <= prevTemp + 1e-9);
    assert.ok(r.origConcPct <= prevConc + 1e-9);
    prevTemp = r.finalTempC;
    prevConc = r.origConcPct;
  }
});

test('5. Target-ice closed-form backsolve returns target temperature within rounding tolerance', () => {
  const res = Core.analyze(Core.DEFAULT_INPUT);
  const g = Math.ceil(res.current.target.reqIceG * 10) / 10;
  const back = Core.solveEquilibrium(Core.DEFAULT_INPUT, g);
  assert.ok(Math.abs(back.finalTempC - 10) < 0.02);
  const oneStepLess = Core.solveEquilibrium(Core.DEFAULT_INPUT, g - 0.1);
  assert.ok(oneStepLess.finalTempC >= back.finalTempC - 1e-9);
});

test('6. Stainless steel ice comparison conserves sensible heat and cannot outperform same mass water ice', () => {
  const r = Core.solveEquilibrium(Core.DEFAULT_INPUT);
  assert.ok(r.steelCompare.sameMassFinalTempC > r.finalTempC);
  assert.ok(r.steelCompare.equivMassG > Core.DEFAULT_INPUT.iceG * 10);
});

test('7. Cup heat capacity and ambient leak have expected monotonic thermal effects', () => {
  const coldCup = Core.solveEquilibrium({ ...Core.DEFAULT_INPUT, cupG: 0 });
  const warmCup = Core.solveEquilibrium(Core.DEFAULT_INPUT);
  assert.ok(warmCup.finalTempC > coldCup.finalTempC);

  const noLeak = Core.solveEquilibrium({ ...Core.DEFAULT_INPUT, heatLeakKJ: 0 });
  const leak = Core.solveEquilibrium({ ...Core.DEFAULT_INPUT, heatLeakKJ: 15 });
  assert.ok(leak.finalTempC > noLeak.finalTempC);
});

test('8. Invalid inputs are rejected cleanly', () => {
  const bads = [
    null,
    { ...Core.DEFAULT_INPUT, liquidG: 0 },
    { ...Core.DEFAULT_INPUT, liquidG: 20000 },
    { ...Core.DEFAULT_INPUT, liquidTempC: 0 },
    { ...Core.DEFAULT_INPUT, liquidCp: 0 },
    { ...Core.DEFAULT_INPUT, iceG: 0 },
    { ...Core.DEFAULT_INPUT, iceTempC: 5 },
    { ...Core.DEFAULT_INPUT, targetTempC: -1 },
    { ...Core.DEFAULT_INPUT, cupG: -1 },
    { ...Core.DEFAULT_INPUT, cupCp: 3 },
    { ...Core.DEFAULT_INPUT, heatLeakKJ: -5 }
  ];
  for (const b of bads) {
    const r = Core.analyze(b);
    assert.equal(r.ok, false);
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  }
});

test('9. Applying actionable suggestions updates the computed state as advertised', () => {
  const res = Core.analyze(Core.DEFAULT_INPUT);
  const addIce = res.suggestions.find(s => s.id === 'add_ice_to_target');
  const precool = res.suggestions.find(s => s.id === 'precool_to_40');
  assert.ok(addIce && precool);
  const afterIce = Core.analyze({ ...Core.DEFAULT_INPUT, ...addIce.patch });
  assert.ok(afterIce.current.finalTempC <= Core.DEFAULT_INPUT.targetTempC + 0.05);
  const afterPrecool = Core.analyze({ ...Core.DEFAULT_INPUT, ...precool.patch });
  assert.ok(afterPrecool.current.finalTempC < res.current.finalTempC);
});
