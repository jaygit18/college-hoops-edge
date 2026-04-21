const DEFAULT_PRIOR_PROBABILITY = 0.5;

export const PROFILE_PRESETS = {
  conservative: {
    label: "Conservative",
    description: "Prefers bets with stronger hit probability and steadier distributions.",
    weights: { hit: 0.5, expectedValue: 0.32, payout: 0.18 },
  },
  balanced: {
    label: "Balanced",
    description: "Balances edge, hit rate, and upside.",
    weights: { hit: 0.38, expectedValue: 0.37, payout: 0.25 },
  },
  aggressive: {
    label: "Aggressive",
    description: "Leans harder into longshots that still carry measurable edge.",
    weights: { hit: 0.23, expectedValue: 0.32, payout: 0.45 },
  },
};

export function americanToImpliedProbability(americanOdds) {
  if (americanOdds > 0) {
    return 100 / (americanOdds + 100);
  }

  return Math.abs(americanOdds) / (Math.abs(americanOdds) + 100);
}

export function americanToDecimalOdds(americanOdds) {
  if (americanOdds > 0) {
    return 1 + americanOdds / 100;
  }

  return 1 + 100 / Math.abs(americanOdds);
}

export function profitOn100Stake(americanOdds) {
  if (americanOdds > 0) {
    return americanOdds;
  }

  return (100 * 100) / Math.abs(americanOdds);
}

export function decimalToAmericanOdds(decimalOdds) {
  if (decimalOdds >= 2) {
    return Math.round((decimalOdds - 1) * 100);
  }

  return Math.round(-100 / (decimalOdds - 1));
}

export function formatAmericanOdds(americanOdds) {
  return americanOdds > 0 ? `+${americanOdds}` : `${americanOdds}`;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function percent(value, digits = 1) {
  return `${round(value * 100, digits)}%`;
}

export function currency(value, digits = 2) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

export function calculatePayoutFromDecimalOdds(decimalOdds, stake = 10) {
  const totalReturn = decimalOdds * stake;

  return {
    stake,
    decimalOdds,
    totalReturn,
    profit: totalReturn - stake,
  };
}

export function calculatePayoutFromAmericanOdds(americanOdds, stake = 10) {
  return calculatePayoutFromDecimalOdds(americanToDecimalOdds(americanOdds), stake);
}

function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const absolute = Math.abs(x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1 / (1 + p * absolute);
  const y =
    1 -
    (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) *
      Math.exp(-absolute * absolute);

  return sign * y;
}

function normalCdf(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

function normalizedPayout(profitPer100) {
  return clamp(Math.log1p(profitPer100) / Math.log1p(300), 0, 1);
}

function normalizedExpectedValue(expectedValuePer100) {
  return clamp((expectedValuePer100 + 30) / 95, 0, 1);
}

function probabilityFromDistribution({ direction = "over", line, projection, stdDev }) {
  if (
    typeof line !== "number" ||
    typeof projection !== "number" ||
    typeof stdDev !== "number" ||
    stdDev <= 0
  ) {
    return DEFAULT_PRIOR_PROBABILITY;
  }

  const zScore = (line - projection) / stdDev;

  if (direction === "under") {
    return clamp(normalCdf(zScore), 0.02, 0.98);
  }

  return clamp(1 - normalCdf(zScore), 0.02, 0.98);
}

function calculateProjectionProbability(market) {
  if (typeof market.winProbability === "number") {
    return clamp(market.winProbability, 0.02, 0.98);
  }

  if (
    market.marketType === "moneyline" &&
    typeof market.projectionMargin === "number" &&
    typeof market.stdDev === "number"
  ) {
    const homeWinProbability = probabilityFromDistribution({
      direction: "over",
      line: 0,
      projection: market.projectionMargin,
      stdDev: market.stdDev,
    });

    return market.side === "away"
      ? clamp(1 - homeWinProbability, 0.02, 0.98)
      : homeWinProbability;
  }

  if (
    market.marketType === "spread" &&
    typeof market.projectionMargin === "number" &&
    typeof market.stdDev === "number" &&
    typeof market.line === "number"
  ) {
    const coverThreshold =
      typeof market.coverThreshold === "number"
        ? market.coverThreshold
        : market.side === "away"
          ? Math.abs(market.line)
          : Math.abs(market.line);

    if (market.side === "away") {
      return probabilityFromDistribution({
        direction: "under",
        line: coverThreshold,
        projection: market.projectionMargin,
        stdDev: market.stdDev,
      });
    }

    return probabilityFromDistribution({
      direction: "over",
      line: coverThreshold,
      projection: market.projectionMargin,
      stdDev: market.stdDev,
    });
  }

  return probabilityFromDistribution(market);
}

function calculateHistoryProbability(market) {
  const recent = typeof market.recentHitRate === "number" ? market.recentHitRate : null;
  const season = typeof market.seasonHitRate === "number" ? market.seasonHitRate : null;

  if (recent === null && season === null) {
    return DEFAULT_PRIOR_PROBABILITY;
  }

  if (recent !== null && season === null) {
    return clamp(recent, 0.02, 0.98);
  }

  if (recent === null && season !== null) {
    return clamp(season, 0.02, 0.98);
  }

  return clamp(recent * 0.56 + season * 0.44, 0.02, 0.98);
}

function calculateContextAdjustment(market) {
  const positive =
    (market.matchupBoost ?? 0) +
    (market.paceBoost ?? 0) +
    (market.restBoost ?? 0) +
    (market.injuryBoost ?? 0);
  const negative =
    (market.minutesRisk ?? 0) +
    (market.blowoutRisk ?? 0) +
    (market.injuryRisk ?? 0);

  return positive - negative;
}

function calculateConfidenceScore(market, edge) {
  const sampleSize = market.sampleSize ?? 18;
  const sampleConfidence = clamp(Math.log10(sampleSize + 1) / 2, 0.2, 1);
  const referenceLine =
    typeof market.line === "number"
      ? Math.abs(market.line) + 6
      : typeof market.projection === "number"
        ? Math.abs(market.projection) + 6
        : 16;
  const stdDev = market.stdDev ?? referenceLine * 0.35;
  const volatilityPenalty = clamp(stdDev / referenceLine, 0, 1);
  const stability = clamp(
    1 -
      ((market.minutesRisk ?? 0) +
        (market.blowoutRisk ?? 0) +
        (market.injuryRisk ?? 0)),
    0,
    1,
  );
  const edgeSignal = clamp(Math.abs(edge) / 0.17, 0, 1);

  return clamp(
    sampleConfidence * 0.34 +
      (1 - volatilityPenalty) * 0.22 +
      stability * 0.24 +
      edgeSignal * 0.2,
    0.05,
    0.99,
  );
}

function calculateExpectedValuePer100(modelProbability, americanOdds) {
  const profit = profitOn100Stake(americanOdds);
  const loss = 100;

  return modelProbability * profit - (1 - modelProbability) * loss;
}

function calculateExpectedValueOnStake(modelProbability, decimalOdds, stake) {
  const payout = calculatePayoutFromDecimalOdds(decimalOdds, stake);

  return modelProbability * payout.profit - (1 - modelProbability) * stake;
}

function calculateKellyFraction(modelProbability, americanOdds) {
  const decimalProfit = profitOn100Stake(americanOdds) / 100;
  const loseProbability = 1 - modelProbability;
  const rawKelly = (decimalProfit * modelProbability - loseProbability) / decimalProfit;

  return clamp(rawKelly, 0, 0.35);
}

function buildWhyItRatesWell(market, analysis) {
  const reasons = [];

  if (analysis.edge >= 0.09) {
    reasons.push("big probability gap versus the sportsbook price");
  } else if (analysis.edge >= 0.05) {
    reasons.push("solid edge over the implied odds");
  }

  if (analysis.modelProbability >= 0.62) {
    reasons.push("model still gives it a strong hit rate");
  }

  if (analysis.profitPer100 >= 125) {
    reasons.push("plus-money payout keeps the upside meaningful");
  }

  if ((market.matchupBoost ?? 0) + (market.injuryBoost ?? 0) >= 0.05) {
    reasons.push("context data improves the projection");
  }

  if ((market.minutesRisk ?? 0) + (market.blowoutRisk ?? 0) <= 0.05) {
    reasons.push("risk profile is steadier than most props");
  }

  return reasons.slice(0, 3);
}

export function analyzeMarket(market, options = {}) {
  const profile =
    PROFILE_PRESETS[options.profile] ?? PROFILE_PRESETS.balanced;
  const impliedProbability = americanToImpliedProbability(market.americanOdds);
  const decimalOdds = americanToDecimalOdds(market.americanOdds);
  const projectionProbability = calculateProjectionProbability(market);
  const historyProbability = calculateHistoryProbability(market);
  const contextAdjustment = calculateContextAdjustment(market);
  const modelProbability = clamp(
    projectionProbability * 0.58 +
      historyProbability * 0.27 +
      DEFAULT_PRIOR_PROBABILITY * 0.15 +
      contextAdjustment,
    0.02,
    0.98,
  );
  const edge = modelProbability - impliedProbability;
  const confidence = calculateConfidenceScore(market, edge);
  const profitPer100 = profitOn100Stake(market.americanOdds);
  const expectedValuePer100 = calculateExpectedValuePer100(
    modelProbability,
    market.americanOdds,
  );
  const payoutScore = normalizedPayout(profitPer100);
  const expectedValueScore = normalizedExpectedValue(expectedValuePer100);
  const rawScore =
    modelProbability * profile.weights.hit +
    expectedValueScore * profile.weights.expectedValue +
    payoutScore * profile.weights.payout;
  const score = rawScore * (0.62 + confidence * 0.38) + Math.max(edge, 0) * 0.35;
  const stake = options.stake ?? 100;
  const payoutOnStake = calculatePayoutFromDecimalOdds(decimalOdds, stake);
  const payoutOn10 = calculatePayoutFromDecimalOdds(decimalOdds, 10);
  const kellyFraction = calculateKellyFraction(modelProbability, market.americanOdds);
  const whyItRatesWell = buildWhyItRatesWell(market, {
    modelProbability,
    impliedProbability,
    edge,
    profitPer100,
  });

  return {
    ...market,
    impliedProbability,
    decimalOdds,
    projectionProbability,
    historyProbability,
    contextAdjustment,
    modelProbability,
    edge,
    confidence,
    profitPer100,
    expectedValuePer100,
    expectedValueOnStake: calculateExpectedValueOnStake(
      modelProbability,
      decimalOdds,
      stake,
    ),
    expectedValueOn10: calculateExpectedValueOnStake(modelProbability, decimalOdds, 10),
    payoutOnStake,
    payoutOn10,
    kellyFraction,
    score,
    whyItRatesWell,
  };
}

export function rankMarkets(slate, options = {}) {
  const analyzed = (slate.markets ?? []).map((market) => analyzeMarket(market, options));
  const minProbability = typeof options.minProbability === "number" ? options.minProbability : 0;
  const minExpectedValue =
    typeof options.minExpectedValue === "number" ? options.minExpectedValue : -Infinity;
  const sortBy = options.sortBy ?? "score";

  const filtered = analyzed.filter(
    (market) =>
      market.modelProbability >= minProbability &&
      market.expectedValuePer100 >= minExpectedValue,
  );

  const comparator = {
    probability: (a, b) => b.modelProbability - a.modelProbability,
    expectedValue: (a, b) => b.expectedValuePer100 - a.expectedValuePer100,
    payout: (a, b) => b.profitPer100 - a.profitPer100,
    score: (a, b) => b.score - a.score,
  }[sortBy] ?? ((a, b) => b.score - a.score);

  return filtered.sort(comparator);
}

export function buildSlateSummary(rankedMarkets) {
  const bestOverall = rankedMarkets[0] ?? null;
  const plusMoneyMarkets = [...rankedMarkets].filter((market) => market.americanOdds > 0);
  const plusMoneySafe =
    [...plusMoneyMarkets]
      .filter((market) => market.modelProbability >= 0.58)
      .sort((a, b) => b.modelProbability - a.modelProbability)[0] ??
    [...plusMoneyMarkets].sort((a, b) => b.score - a.score)[0] ??
    null;
  const bestLongshot = [...rankedMarkets]
    .filter((market) => market.americanOdds >= 150)
    .sort((a, b) => b.score - a.score)[0] ?? null;
  const totalExpectedValue = rankedMarkets.reduce(
    (sum, market) => sum + market.expectedValuePer100,
    0,
  );
  const averageEdge =
    rankedMarkets.length > 0
      ? rankedMarkets.reduce((sum, market) => sum + market.edge, 0) / rankedMarkets.length
      : 0;

  return {
    bestOverall,
    plusMoneySafe,
    bestLongshot,
    totalExpectedValue,
    averageEdge,
    count: rankedMarkets.length,
  };
}

function marketsConflict(first, second, options = {}) {
  if (first.id === second.id) {
    return true;
  }

  if (!options.allowSameGameParlays && first.game === second.game) {
    return true;
  }

  if (
    first.player &&
    second.player &&
    first.player === second.player &&
    first.stat === second.stat
  ) {
    return true;
  }

  return false;
}

function buildParlayReasons(parlay) {
  const reasons = [];

  if (parlay.modelProbability >= 0.32) {
    reasons.push("combined hit rate still holds up for a parlay");
  }

  if (parlay.edge >= 0.05) {
    reasons.push("parlay probability beats the book's implied price");
  }

  if (parlay.payoutOn10.totalReturn >= 40) {
    reasons.push("a $10 stake still returns a meaningful number");
  }

  if (parlay.legs.every((leg) => leg.modelProbability >= 0.57)) {
    reasons.push("every leg clears a healthy individual hit rate");
  }

  if (parlay.crossGameOnly) {
    reasons.push("legs come from separate games, reducing unmodeled same-game correlation");
  }

  return reasons.slice(0, 3);
}

function analyzeParlay(legs, options = {}) {
  const normalizedLegs = [...legs];
  const profile =
    PROFILE_PRESETS[options.profile] ?? PROFILE_PRESETS.balanced;
  const stake = options.stake ?? 10;
  const decimalOdds = normalizedLegs.reduce(
    (product, leg) => product * leg.decimalOdds,
    1,
  );
  const impliedProbability = clamp(1 / decimalOdds, 0.001, 0.98);
  const independenceProbability = normalizedLegs.reduce(
    (product, leg) => product * leg.modelProbability,
    1,
  );
  const legCountPenalty = Math.pow(0.985, Math.max(0, normalizedLegs.length - 1));
  const modelProbability = clamp(
    independenceProbability * legCountPenalty,
    0.005,
    0.95,
  );
  const averageConfidence =
    normalizedLegs.reduce((sum, leg) => sum + leg.confidence, 0) /
    normalizedLegs.length;
  const confidence = clamp(
    averageConfidence - Math.max(0, normalizedLegs.length - 1) * 0.06,
    0.05,
    0.95,
  );
  const americanOdds = decimalToAmericanOdds(decimalOdds);
  const payoutOnStake = calculatePayoutFromDecimalOdds(decimalOdds, stake);
  const payoutOn10 = calculatePayoutFromDecimalOdds(decimalOdds, 10);
  const expectedValueOnStake = calculateExpectedValueOnStake(
    modelProbability,
    decimalOdds,
    stake,
  );
  const expectedValuePer100 = (expectedValueOnStake / stake) * 100;
  const edge = modelProbability - impliedProbability;
  const payoutScore = normalizedPayout((payoutOnStake.profit / stake) * 100);
  const expectedValueScore = normalizedExpectedValue(expectedValuePer100);
  const rawScore =
    modelProbability * profile.weights.hit +
    expectedValueScore * profile.weights.expectedValue +
    payoutScore * profile.weights.payout;
  const score = rawScore * (0.6 + confidence * 0.4) + Math.max(edge, 0) * 0.32;
  const averageLegProbability =
    normalizedLegs.reduce((sum, leg) => sum + leg.modelProbability, 0) /
    normalizedLegs.length;

  const parlay = {
    id: normalizedLegs.map((leg) => leg.id).join("__"),
    legs: normalizedLegs,
    legCount: normalizedLegs.length,
    decimalOdds,
    americanOdds,
    impliedProbability,
    modelProbability,
    averageLegProbability,
    edge,
    confidence,
    expectedValuePer100,
    expectedValueOnStake,
    expectedValueOn10: calculateExpectedValueOnStake(modelProbability, decimalOdds, 10),
    payoutOnStake,
    payoutOn10,
    totalReturnOnStake: payoutOnStake.totalReturn,
    profitOnStake: payoutOnStake.profit,
    crossGameOnly:
      new Set(normalizedLegs.map((leg) => leg.game)).size === normalizedLegs.length,
    score,
  };

  return {
    ...parlay,
    whyItRatesWell: buildParlayReasons(parlay),
  };
}

export function buildParlays(rankedMarkets, options = {}) {
  const poolSize = Math.min(options.poolSize ?? 8, rankedMarkets.length);
  const maxLegs = clamp(options.maxLegs ?? 3, 2, 4);
  const minProbability =
    typeof options.minProbability === "number" ? options.minProbability : 0.12;
  const minExpectedValue =
    typeof options.minExpectedValue === "number" ? options.minExpectedValue : 0;
  const allowSameGameParlays = options.allowSameGameParlays ?? false;
  const baseMarkets = rankedMarkets.slice(0, poolSize);
  const parlays = [];

  function backtrack(startIndex, currentLegs) {
    if (currentLegs.length >= 2) {
      parlays.push(analyzeParlay(currentLegs, options));
    }

    if (currentLegs.length === maxLegs) {
      return;
    }

    for (let index = startIndex; index < baseMarkets.length; index += 1) {
      const market = baseMarkets[index];

      if (
        currentLegs.some((existingLeg) =>
          marketsConflict(existingLeg, market, { allowSameGameParlays }),
        )
      ) {
        continue;
      }

      currentLegs.push(market);
      backtrack(index + 1, currentLegs);
      currentLegs.pop();
    }
  }

  backtrack(0, []);

  const comparator = {
    probability: (a, b) => b.modelProbability - a.modelProbability,
    expectedValue: (a, b) => b.expectedValuePer100 - a.expectedValuePer100,
    payout: (a, b) => b.payoutOnStake.profit - a.payoutOnStake.profit,
    score: (a, b) => b.score - a.score,
  }[options.sortBy ?? "score"] ?? ((a, b) => b.score - a.score);

  return parlays
    .filter(
      (parlay) =>
        parlay.modelProbability >= minProbability &&
        parlay.expectedValuePer100 >= minExpectedValue,
    )
    .sort(comparator);
}

export function buildParlaySummary(parlays) {
  const bestOverall = parlays[0] ?? null;
  const safest = [...parlays].sort((a, b) => b.modelProbability - a.modelProbability)[0] ?? null;
  const biggestPayout =
    [...parlays].sort((a, b) => b.payoutOn10.totalReturn - a.payoutOn10.totalReturn)[0] ?? null;

  return {
    bestOverall,
    safest,
    biggestPayout,
    count: parlays.length,
  };
}

function takeBucketParlays(source, limit, seenIds, predicate = () => true) {
  const picks = [];

  for (const parlay of source) {
    if (!predicate(parlay) || seenIds.has(parlay.id)) {
      continue;
    }

    picks.push(parlay);
    seenIds.add(parlay.id);

    if (picks.length >= limit) {
      return picks;
    }
  }

  return picks;
}

export function buildParlayBuckets(parlays, options = {}) {
  const limit = clamp(options.limit ?? 2, 1, 4);
  const seenIds = new Set();
  const safestSource = [...parlays].sort(
    (left, right) =>
      right.modelProbability - left.modelProbability ||
      right.edge - left.edge ||
      right.score - left.score,
  );
  const balancedSource = [...parlays].sort(
    (left, right) =>
      right.score - left.score ||
      right.modelProbability - left.modelProbability ||
      right.expectedValuePer100 - left.expectedValuePer100,
  );
  const upsideSource = [...parlays].sort(
    (left, right) =>
      right.payoutOn10.totalReturn - left.payoutOn10.totalReturn ||
      right.expectedValuePer100 - left.expectedValuePer100 ||
      right.modelProbability - left.modelProbability,
  );
  const safest = takeBucketParlays(safestSource, limit, seenIds);
  const balanced = takeBucketParlays(balancedSource, limit, seenIds);
  const upside = takeBucketParlays(
    upsideSource,
    limit,
    seenIds,
    (parlay) => parlay.edge >= -0.015 && parlay.modelProbability >= 0.07,
  );

  return [
    {
      id: "safest",
      label: "Most likely to hit",
      note: "Higher hit rate first, with cleaner model edge behind it.",
      parlays: safest,
    },
    {
      id: "balanced",
      label: "Balanced live value",
      note: "The best middle ground between hit rate, edge, and payout.",
      parlays: balanced,
    },
    {
      id: "upside",
      label: "More payout, still live",
      note: "Riskier combos that still keep a positive modeled path to hitting.",
      parlays: upside,
    },
  ].filter((bucket) => bucket.parlays.length > 0);
}

export function marketLabel(market) {
  const periodPrefix = market.period === "first_half" ? "1H " : "";

  if (market.marketType === "moneyline") {
    return `${market.selection} ${periodPrefix}moneyline`.replace("  ", " ").trim();
  }

  if (market.marketType === "spread") {
    return `${market.selection} ${periodPrefix}${market.line > 0 ? "+" : ""}${market.line}`
      .replace("  ", " ")
      .trim();
  }

  if (market.marketType === "team_total") {
    const direction = market.direction === "under" ? "under" : "over";

    return `${market.selection} ${periodPrefix}team total ${direction} ${market.line}`
      .replace("  ", " ")
      .trim();
  }

  if (market.marketType === "binary_prop") {
    return market.selection;
  }

  const subject = market.player ? `${market.player} ` : "";
  const stat = market.stat ? `${market.stat} ` : "";
  const direction = market.direction === "under" ? "under" : "over";

  return `${periodPrefix}${subject}${stat}${direction} ${market.line}`.trim();
}

export function parlayLabel(parlay) {
  return `${parlay.legCount}-leg parlay`;
}

export function buildParlaySlipText(parlay) {
  return [
    `${parlayLabel(parlay)} to place:`,
    ...parlay.legs.map(
      (leg, index) =>
        `${index + 1}. ${marketLabel(leg)} at ${formatAmericanOdds(leg.americanOdds)} (${leg.book})`,
    ),
  ].join("\n");
}

export function buildDeskMemo(slate, rankedMarkets, parlays = [], options = {}) {
  const summary = buildSlateSummary(rankedMarkets);
  const parlaySummary = buildParlaySummary(parlays);
  const topPicks = rankedMarkets.slice(0, 5);
  const profile = PROFILE_PRESETS[options.profile] ?? PROFILE_PRESETS.balanced;
  const top = summary.bestOverall;
  const safe = summary.plusMoneySafe;
  const longshot = summary.bestLongshot;
  const topParlay = parlaySummary.bestOverall;

  const lines = [
    `${slate.slateName} is being ranked with the ${profile.label.toLowerCase()} profile.`,
    top
      ? `Top straight bet: ${marketLabel(top)} at ${formatAmericanOdds(top.americanOdds)}. Model hit rate ${percent(top.modelProbability)} versus ${percent(top.impliedProbability)} implied, and a $10 stake returns ${currency(top.payoutOn10.totalReturn)}.`
      : "No markets cleared the current filter settings.",
  ];

  if (safe) {
    lines.push(
      `Top plus-money look: ${marketLabel(safe)} at ${formatAmericanOdds(
        safe.americanOdds,
      )}, with a ${percent(safe.modelProbability)} hit probability.`,
    );
  }

  if (longshot) {
    lines.push(
      `Best longshot with real edge: ${marketLabel(longshot)} at ${formatAmericanOdds(
        longshot.americanOdds,
      )}.`,
    );
  }

  if (topParlay) {
    lines.push(
      `Best cross-game parlay: ${parlayLabel(topParlay)} at ${formatAmericanOdds(
        topParlay.americanOdds,
      )}. Its modeled hit rate is ${percent(topParlay.modelProbability)}, and a $10 stake returns ${currency(
        topParlay.payoutOn10.totalReturn,
      )}.`,
    );
  }

  if (topPicks.length > 0) {
    lines.push(
      `Top five are averaging a ${percent(summary.averageEdge)} edge over market pricing.`,
    );
  }

  return lines.join(" ");
}

export function buildLlmPrompt(slate, rankedMarkets, parlays = [], options = {}) {
  const topPicks = rankedMarkets.slice(0, 5);
  const topParlays = parlays.slice(0, 3);

  return [
    "You are a local basketball betting desk assistant running on-device.",
    "Do not claim any bet is guaranteed, and do not invent stats beyond the structured data below.",
    "Explain why the top straight bets and top parlays rate well, compare hit probability vs implied probability, and mention payout tradeoffs in plain English.",
    "",
    `Slate: ${slate.slateName}`,
    `Ranking profile: ${options.profile ?? "balanced"}`,
    "",
    "Top straight bets:",
    ...topPicks.map(
      (market, index) =>
        `${index + 1}. ${marketLabel(market)} | odds ${formatAmericanOdds(
          market.americanOdds,
        )} | model ${percent(market.modelProbability)} | implied ${percent(
          market.impliedProbability,
        )} | edge ${percent(market.edge)} | $10 return ${currency(
          market.payoutOn10.totalReturn,
        )} | EV per $100 ${currency(
          market.expectedValuePer100,
        )} | confidence ${percent(market.confidence)} | reasons: ${market.whyItRatesWell.join(
          ", ",
        ) || "projection edge"}`,
    ),
    "",
    "Top parlays:",
    ...topParlays.map(
      (parlay, index) =>
        `${index + 1}. ${parlayLabel(parlay)} | odds ${formatAmericanOdds(
          parlay.americanOdds,
        )} | model ${percent(parlay.modelProbability)} | implied ${percent(
          parlay.impliedProbability,
        )} | $10 return ${currency(parlay.payoutOn10.totalReturn)} | reasons: ${
          parlay.whyItRatesWell.join(", ") || "combined probability edge"
        } | legs: ${parlay.legs.map((leg) => marketLabel(leg)).join(" + ")}`,
    ),
    "",
    "Parlay bet slips:",
    ...topParlays.map((parlay) => buildParlaySlipText(parlay)),
  ].join("\n");
}
