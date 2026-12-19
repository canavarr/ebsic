import { describe, it, expect } from 'vitest';
import { simulateYear } from '../simulation/yearSimulator';
import { runSimulation } from '../simulation/engine';
import { ASSET_CATALOG } from '../simulation/assets';
import { createSeededRandom } from '../simulation/seed';
import { checkAchievements } from '../simulation/achievements';
import { calculateScore } from '../simulation/scoring';
import { getResearchHint, generateScenarioTimeline } from '../simulation/scenarioTimeline';
import { ASSET_DATA, getAssetDisplay as getClassicAssetDisplay } from '../../data/classicAssets';
import { T } from '../../contexts/translations';
import type { YearScenario } from '../simulation/scenarios';

const CRISIS_SCENARIO_ZERO_BONUS: YearScenario = {
  year: 2028,
  macroState: 'CRISIS',
  title: 'Test Crisis',
  description: 'Test crisis scenario',
  keyForces: [],
  headlines: [],
  sectorBonuses: {},
  baseReturnRange: { min: -0.20, max: -0.05 },
};

const RECESSION_SCENARIO_ZERO_BONUS: YearScenario = {
  year: 2029,
  macroState: 'RECESSION',
  title: 'Test Recession',
  description: 'Test recession scenario',
  keyForces: [],
  headlines: [],
  sectorBonuses: {},
  baseReturnRange: { min: -0.08, max: -0.02 },
};

describe('Bug Investigation Regression Tests', () => {
  it('C1: CRISIS penalizes high-risk crypto much more than safe-haven gold', () => {
    const sol = ASSET_CATALOG.find(a => a.id === 'crypto-sol')!;
    const gold = ASSET_CATALOG.find(a => a.id === 'comm-gold')!;

    let solSum = 0;
    let goldSum = 0;
    const runs = 200;

    for (let seed = 1; seed <= runs; seed++) {
      const out = simulateYear({
        year: 2028,
        holdings: [
          { assetId: sol.id, shares: 10, valueAtStart: 5000 },
          { assetId: gold.id, shares: 66, valueAtStart: 5000 },
        ],
        cashBalance: 0,
        previousMacro: 'NEUTRAL',
        rng: createSeededRandom(seed),
        assets: ASSET_CATALOG,
        scenario: CRISIS_SCENARIO_ZERO_BONUS,
      });
      const solRet = out.yearResult.assetReturns.find(r => r.assetId === sol.id)!.finalReturn;
      const goldRet = out.yearResult.assetReturns.find(r => r.assetId === gold.id)!.finalReturn;
      solSum += solRet;
      goldSum += goldRet;
    }

    const solAvg = solSum / runs;
    const goldAvg = goldSum / runs;
    expect(solAvg).toBeLessThan(-0.15);
    expect(goldAvg).toBeGreaterThan(solAvg + 0.15);
  });

  it('H3: simulateYear includes forced liquidation losses in totalPortfolioReturn and sets startValue', () => {
    const out = simulateYear({
      year: 2028,
      holdings: [{ assetId: 'comm-gold', shares: 100, valueAtStart: 10000 }],
      cashBalance: 0,
      previousMacro: 'NEUTRAL',
      rng: createSeededRandom(42),
      assets: ASSET_CATALOG,
      scenario: CRISIS_SCENARIO_ZERO_BONUS,
    });

    expect(out.yearResult.liquidationEvents?.length).toBeGreaterThan(0);
    expect(out.yearResult.startValue).toBe(10000);
    const expectedReturn = (out.yearResult.totalPortfolioValue - 10000) / 10000;
    expect(out.yearResult.totalPortfolioReturn).toBeCloseTo(expectedReturn, 10);
  });

  it('H4: runSimulation computes non-zero totalPortfolioReturn and populates sectorWeights', () => {
    const out = runSimulation(
      {
        holdings: [
          { assetId: 'stock-aapl', shares: 10, valueAtStart: 2270 },
          { assetId: 'etf-semi', shares: 10, valueAtStart: 1100 },
        ],
        cashBalance: 500,
        seed: 42,
      },
      ASSET_CATALOG,
    );

    const nonZeroReturns = out.years.filter(y => Math.abs(y.totalPortfolioReturn) > 1e-6);
    expect(nonZeroReturns.length).toBeGreaterThan(5);
    for (const yr of out.years) {
      expect(yr.sectorWeights).toBeDefined();
      expect(Object.keys(yr.sectorWeights).length).toBe(2);
      expect(yr.startValue).toBeGreaterThan(0);
      const expected = (yr.totalPortfolioValue - yr.startValue!) / yr.startValue!;
      expect(yr.totalPortfolioReturn).toBeCloseTo(expected, 10);
    }
  });

  it('M5: single-sector concentration penalty is never bypassed by floating-point sum < 1.0', () => {
    const out = simulateYear({
      year: 2029,
      holdings: [
        { assetId: 'stock-aapl', shares: 1, valueAtStart: 100 },
        { assetId: 'stock-msft', shares: 1, valueAtStart: 107 },
      ],
      cashBalance: 0,
      previousMacro: 'NEUTRAL',
      rng: createSeededRandom(42),
      assets: ASSET_CATALOG,
      scenario: RECESSION_SCENARIO_ZERO_BONUS,
    });

    // Should apply both single sector > 80% (-0.05) AND 1 sector only (-0.08) = -0.13
    expect(out.yearResult.diversificationPenalty).toBeCloseTo(-0.13, 10);
  });

  it('L1: 100% cash portfolio cannot earn risk-manager or survivor achievements', () => {
    const timeline = generateScenarioTimeline(createSeededRandom(11));
    const rng = createSeededRandom(10);
    const years = [];
    let cash = 10000;
    let prevMacro = null;
    for (let y = 2026; y <= 2035; y++) {
      if (y > 2026) cash += 1000;
      const out = simulateYear({
        year: y,
        holdings: [],
        cashBalance: cash,
        previousMacro: prevMacro,
        rng,
        assets: ASSET_CATALOG,
        scenario: timeline.get(y),
      });
      years.push(out.yearResult);
      cash = out.updatedCash;
      prevMacro = out.macroState;
    }

    const earned = checkAchievements(years, cash, 19000).filter(a => a.earned).map(a => a.id);
    expect(earned).not.toContain('risk-manager');
    expect(earned).not.toContain('survivor');
  });

  it('L2: English localization for achievements, scoring ranks, research hints, and liquidation reasons', () => {
    const out = simulateYear({
      year: 2028,
      holdings: [{ assetId: 'comm-gold', shares: 100, valueAtStart: 10000 }],
      cashBalance: 0,
      previousMacro: 'NEUTRAL',
      rng: createSeededRandom(42),
      assets: ASSET_CATALOG,
      scenario: CRISIS_SCENARIO_ZERO_BONUS,
    });
    expect(out.yearResult.liquidationEvents?.[0].reasonEn).toContain('Margin call');

    const scoreEn = calculateScore([out.yearResult], 10000, 10000, 'en');
    expect(['Beginner Investor', 'Rising Trader', 'Experienced Investor', 'Market Shark', 'Fund Manager King']).toContain(scoreEn.rank);

    const achEn = checkAchievements([out.yearResult], 10000, 10000, 'en');
    expect(achEn.find(a => a.id === 'survivor')?.title).toBe('Survivor');
    expect(achEn.find(a => a.id === 'risk-manager')?.title).toBe('Risk Manager');

    const hintEn = getResearchHint(CRISIS_SCENARIO_ZERO_BONUS, 'en');
    expect(hintEn).toContain('Crisis looming');
  });

  it('M7: Classic Bitcoin display does not show Advanced mBTC fractional copy', () => {
    const classicBtc = ASSET_DATA.find(a => a.id === 'btc')!;
    const et = getClassicAssetDisplay(classicBtc, 'et');
    const en = getClassicAssetDisplay(classicBtc, 'en');
    expect(et.name).toBe('Bitcoin');
    expect(et.description).not.toContain('0,001');
    expect(en.name).toBe('Bitcoin');
    expect(en.description).not.toContain('0.001');
  });

  it('L4: translations have advDiversificationPenalty in both languages', () => {
    expect(T.et.advDiversificationPenalty).toBeTruthy();
    expect(T.en.advDiversificationPenalty).toBeTruthy();
  });
});
