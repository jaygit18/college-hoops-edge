import {
  PROFILE_PRESETS,
  buildDeskMemo,
  buildParlayBuckets,
  buildParlaySlipText,
  buildParlaySummary,
  buildParlays,
  buildSlateSummary,
  currency,
  formatAmericanOdds,
  marketLabel,
  percent,
  rankMarkets,
  round,
} from "./engine.js";
import { customSlateTemplate, sampleSlate } from "./sample-data.js";

const DEFAULT_ASSISTANT_MESSAGE =
  "Ask for a target parlay price, payout range, safest bet, or team-specific pick. I only use the board data currently loaded in this browser.";

const state = {
  slate: sampleSlate,
  profile: "balanced",
  sortBy: "score",
  marketView: "all",
  leagueFilter: "all",
  gameFilter: "all",
  teamFilter: "all",
  marketSearch: "",
  minProbability: 0.5,
  minExpectedValue: 0,
  stake: 10,
  currentRankedMarkets: [],
  currentFilteredMarkets: [],
  currentParlays: [],
  assistantMessages: [
    {
      role: "assistant",
      content: DEFAULT_ASSISTANT_MESSAGE,
    },
  ],
};

const elements = {
  slateBadge: document.querySelector("[data-slate-badge]"),
  slateNote: document.querySelector("[data-slate-note]"),
  profileSelect: document.querySelector("#profile-select"),
  sortSelect: document.querySelector("#sort-select"),
  marketViewSelect: document.querySelector("#market-view-select"),
  leagueFilterSelect: document.querySelector("#league-filter-select"),
  gameFilterSelect: document.querySelector("#game-filter-select"),
  teamFilterSelect: document.querySelector("#team-filter-select"),
  marketSearchInput: document.querySelector("#market-search-input"),
  minProbability: document.querySelector("#min-probability"),
  minProbabilityValue: document.querySelector("[data-min-probability]"),
  minExpectedValue: document.querySelector("#min-ev"),
  minExpectedValueValue: document.querySelector("[data-min-ev]"),
  stakeInput: document.querySelector("#stake-input"),
  summaryCards: document.querySelector("[data-summary-cards]"),
  betGrid: document.querySelector("[data-bet-grid]"),
  betSectionNote: document.querySelector("[data-bet-section-note]"),
  parlayGrid: document.querySelector("[data-parlay-grid]"),
  deskMemo: document.querySelector("[data-desk-memo]"),
  assistantCard: document.querySelector(".assistant-card"),
  assistantThread: document.querySelector("[data-assistant-thread]"),
  assistantInput: document.querySelector("#assistant-input"),
  askAssistantButton: document.querySelector("[data-ask-assistant]"),
  clearAssistantButton: document.querySelector("[data-clear-assistant]"),
  jsonInput: document.querySelector("#json-input"),
  status: document.querySelector("[data-status]"),
  loadSampleButton: document.querySelector("[data-load-sample]"),
  analyzeJsonButton: document.querySelector("[data-analyze-json]"),
  templateButton: document.querySelector("[data-load-template]"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function setStatus(message, mode = "neutral") {
  elements.status.textContent = message;
  elements.status.dataset.mode = mode;
}

function asLocalDateTime(isoString) {
  if (!isoString) {
    return "Unknown tipoff";
  }

  return new Date(isoString).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function readUiState() {
  state.profile = elements.profileSelect.value;
  state.sortBy = elements.sortSelect.value;
  state.marketView = elements.marketViewSelect.value;
  state.leagueFilter = elements.leagueFilterSelect.value;
  state.gameFilter = elements.gameFilterSelect.value;
  state.teamFilter = elements.teamFilterSelect.value;
  state.marketSearch = elements.marketSearchInput.value.trim();
  state.minProbability = Number(elements.minProbability.value) / 100;
  state.minExpectedValue = Number(elements.minExpectedValue.value);
  state.stake = Math.max(1, Number(elements.stakeInput.value) || 10);
}

function leagueOptionsFromSlate(slate) {
  return Array.from(
    new Set((slate.markets ?? []).map((market) => market.league).filter(Boolean)),
  ).sort((left, right) => left.localeCompare(right));
}

function gameOptionsFromSlate(slate) {
  const games = new Map();

  for (const market of slate.markets ?? []) {
    if (state.leagueFilter !== "all" && market.league !== state.leagueFilter) {
      continue;
    }

    if (!market.game) {
      continue;
    }

    const current = games.get(market.game);

    if (!current || (market.tipoff && market.tipoff < current.tipoff)) {
      games.set(market.game, {
        game: market.game,
        tipoff: market.tipoff ?? "",
      });
    }
  }

  return [...games.values()]
    .sort((left, right) => left.tipoff.localeCompare(right.tipoff) || left.game.localeCompare(right.game))
    .map((entry) => entry.game);
}

function teamOptionsFromSlate(slate) {
  const teams = new Set();

  for (const market of slate.markets ?? []) {
    if (state.leagueFilter !== "all" && market.league !== state.leagueFilter) {
      continue;
    }

    const [awayTeam, homeTeam] = String(market.game ?? "").split(" @ ");

    if (awayTeam) {
      teams.add(awayTeam);
    }

    if (homeTeam) {
      teams.add(homeTeam);
    }
  }

  return [...teams].sort((left, right) => left.localeCompare(right));
}

function syncLeagueFilterOptions() {
  const leagues = leagueOptionsFromSlate(state.slate);
  const currentValue = state.leagueFilter;
  elements.leagueFilterSelect.innerHTML = [
    '<option value="all">All leagues</option>',
    ...leagues.map((league) => `<option value="${escapeHtml(league)}">${escapeHtml(league)}</option>`),
  ].join("");
  elements.leagueFilterSelect.value = leagues.includes(currentValue) ? currentValue : "all";
  state.leagueFilter = elements.leagueFilterSelect.value;
}

function syncGameFilterOptions() {
  const games = gameOptionsFromSlate(state.slate);
  const currentValue = state.gameFilter;
  elements.gameFilterSelect.innerHTML = [
    '<option value="all">All games</option>',
    ...games.map((game) => `<option value="${escapeHtml(game)}">${escapeHtml(game)}</option>`),
  ].join("");
  elements.gameFilterSelect.value = games.includes(currentValue) ? currentValue : "all";
  state.gameFilter = elements.gameFilterSelect.value;
}

function syncTeamFilterOptions() {
  const teams = teamOptionsFromSlate(state.slate);
  const currentValue = state.teamFilter;
  elements.teamFilterSelect.innerHTML = [
    '<option value="all">All teams</option>',
    ...teams.map((team) => `<option value="${escapeHtml(team)}">${escapeHtml(team)}</option>`),
  ].join("");
  elements.teamFilterSelect.value = teams.includes(currentValue) ? currentValue : "all";
  state.teamFilter = elements.teamFilterSelect.value;
}

function marketSearchText(market) {
  return [
    marketLabel(market),
    market.game,
    market.league,
    market.book,
    market.player,
    market.stat,
    market.notes,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function filterMarkets(markets) {
  const search = state.marketSearch.toLowerCase();

  return markets.filter((market) => {
    if (state.leagueFilter !== "all" && market.league !== state.leagueFilter) {
      return false;
    }

    if (state.gameFilter !== "all" && market.game !== state.gameFilter) {
      return false;
    }

    if (state.teamFilter !== "all" && !String(market.game ?? "").includes(state.teamFilter)) {
      return false;
    }

    if (search && !marketSearchText(market).includes(search)) {
      return false;
    }

    return true;
  });
}

function filterParlays(parlays) {
  const search = state.marketSearch.toLowerCase();

  return parlays.filter((parlay) => {
    if (state.leagueFilter !== "all" && !parlay.legs.every((leg) => leg.league === state.leagueFilter)) {
      return false;
    }

    if (state.gameFilter !== "all" && !parlay.legs.some((leg) => leg.game === state.gameFilter)) {
      return false;
    }

    if (state.teamFilter !== "all" && !parlay.legs.some((leg) => String(leg.game ?? "").includes(state.teamFilter))) {
      return false;
    }

    if (search && !parlay.legs.some((leg) => marketSearchText(leg).includes(search))) {
      return false;
    }

    return true;
  });
}

function renderSummary(summary, parlaySummary) {
  const cards = [
    {
      label: "Top straight",
      title: summary.bestOverall
        ? `${marketLabel(summary.bestOverall)} ${formatAmericanOdds(summary.bestOverall.americanOdds)}`
        : "No bet clears filters",
      copy: summary.bestOverall
        ? `${percent(summary.bestOverall.modelProbability)} model hit rate and ${currency(summary.bestOverall.expectedValuePer100)} EV per $100.`
        : "Lower the probability or EV floor to widen the board.",
    },
    {
      label: "Plus-money look",
      title: summary.plusMoneySafe
        ? `${marketLabel(summary.plusMoneySafe)} ${formatAmericanOdds(summary.plusMoneySafe.americanOdds)}`
        : "No plus-money fit",
      copy: summary.plusMoneySafe
        ? `${percent(summary.plusMoneySafe.modelProbability)} model probability with ${percent(summary.plusMoneySafe.edge)} edge over implied.`
        : "Try the aggressive profile or relax the filters.",
    },
    {
      label: "Board depth",
      title: `${summary.count} straight bets`,
      copy: `Average edge over market price is ${percent(summary.averageEdge)} on the filtered board.`,
    },
    {
      label: "Best parlay",
      title: parlaySummary.bestOverall
        ? `${parlaySummary.bestOverall.legCount}-leg ${formatAmericanOdds(parlaySummary.bestOverall.americanOdds)}`
        : "No parlay fit",
      copy: parlaySummary.bestOverall
        ? `${percent(parlaySummary.bestOverall.modelProbability)} model hit rate and ${currency(parlaySummary.bestOverall.payoutOnStake.totalReturn)} return on ${currency(state.stake, 0)}.`
        : "Parlays need at least two qualifying bets from separate games.",
    },
  ];

  elements.summaryCards.innerHTML = cards
    .map(
      (card) => `
        <article class="summary-card">
          <span class="summary-label">${escapeHtml(card.label)}</span>
          <h3>${escapeHtml(card.title)}</h3>
          <p>${escapeHtml(card.copy)}</p>
        </article>
      `,
    )
    .join("");
}

function renderMarkets(markets) {
  if (markets.length === 0) {
    elements.betGrid.innerHTML = `
      <article class="empty-state">
        <h3>No straight bets match the current filters.</h3>
        <p>Try lowering the hit-rate floor, switching risk profiles, or clearing search filters.</p>
      </article>
    `;
    return;
  }

  elements.betGrid.innerHTML = markets
    .slice(0, 18)
    .map(
      (market, index) => `
        <article class="bet-card ${index === 0 ? "spotlight" : ""}">
          <div class="bet-topline">
            <span class="bet-rank">#${index + 1} straight</span>
            <span>${escapeHtml(market.book)} | ${escapeHtml(asLocalDateTime(market.tipoff))}</span>
          </div>
          <h3>${escapeHtml(marketLabel(market))}</h3>
          <p class="bet-subline">${escapeHtml(market.game)} | ${escapeHtml(market.league ?? "Basketball")}</p>
          <div class="chip-row">
            <div class="stat-chip accent"><span>Odds</span><strong>${formatAmericanOdds(market.americanOdds)}</strong></div>
            <div class="stat-chip"><span>Model</span><strong>${percent(market.modelProbability)}</strong></div>
            <div class="stat-chip"><span>Implied</span><strong>${percent(market.impliedProbability)}</strong></div>
            <div class="stat-chip"><span>EV / $100</span><strong>${currency(market.expectedValuePer100)}</strong></div>
            <div class="stat-chip"><span>${currency(state.stake, 0)} return</span><strong>${currency(market.payoutOnStake.totalReturn)}</strong></div>
          </div>
          <p class="bet-notes">${escapeHtml(market.notes ?? "Projection edge is driving this rank.")}</p>
          <ul class="bet-reasons">
            ${(market.whyItRatesWell.length ? market.whyItRatesWell : ["model price is better than the market"])
              .map((reason) => `<li>${escapeHtml(reason)}</li>`)
              .join("")}
          </ul>
          <footer class="bet-footer">
            <span>Confidence ${percent(market.confidence)}</span>
            <span>Edge ${percent(market.edge)}</span>
          </footer>
        </article>
      `,
    )
    .join("");
}

function renderParlays(parlays) {
  if (parlays.length === 0) {
    elements.parlayGrid.innerHTML = `
      <article class="empty-state">
        <h3>No parlays match the current filters.</h3>
        <p>Parlays are cross-game by default. Try showing all markets or lowering the EV floor.</p>
      </article>
    `;
    return;
  }

  const buckets = buildParlayBuckets(parlays, { limit: 2 });

  elements.parlayGrid.innerHTML = buckets
    .map(
      (bucket) => `
        <section class="parlay-bucket">
          <div class="bucket-header">
            <h3>${escapeHtml(bucket.label)}</h3>
            <p>${escapeHtml(bucket.note)}</p>
          </div>
          <div class="bucket-grid">
            ${bucket.parlays.map(renderParlayCard).join("")}
          </div>
        </section>
      `,
    )
    .join("");
}

function renderParlayCard(parlay) {
  return `
    <article class="bet-card parlay-card">
      <div class="bet-topline">
        <span class="bet-rank">${parlay.legCount}-leg parlay</span>
        <span>${formatAmericanOdds(parlay.americanOdds)} odds</span>
      </div>
      <h3>${currency(parlay.payoutOnStake.totalReturn)} return on ${currency(state.stake, 0)}</h3>
      <div class="chip-row">
        <div class="stat-chip accent"><span>Model hit</span><strong>${percent(parlay.modelProbability)}</strong></div>
        <div class="stat-chip"><span>Implied</span><strong>${percent(parlay.impliedProbability)}</strong></div>
        <div class="stat-chip"><span>EV / $100</span><strong>${currency(parlay.expectedValuePer100)}</strong></div>
        <div class="stat-chip"><span>Avg leg</span><strong>${percent(parlay.averageLegProbability)}</strong></div>
      </div>
      <ol class="leg-list">
        ${parlay.legs
          .map(
            (leg) => `
              <li>
                <strong>${escapeHtml(marketLabel(leg))} ${formatAmericanOdds(leg.americanOdds)}</strong>
                <span>${escapeHtml(leg.game)} | ${escapeHtml(leg.book)}</span>
              </li>
            `,
          )
          .join("")}
      </ol>
      <div class="bet-slip-box">
        <div class="bet-slip-header">
          <strong>Bet slip</strong>
          <button class="ghost-button slip-button" type="button" data-copy-slip="${escapeHtml(parlay.id)}">Copy</button>
        </div>
        <p class="bet-slip-text">${escapeHtml(buildParlaySlipText(parlay))}</p>
      </div>
    </article>
  `;
}

function scopeLabel() {
  if (state.leagueFilter !== "all") {
    return state.leagueFilter;
  }

  if (state.gameFilter !== "all") {
    return state.gameFilter;
  }

  if (state.teamFilter !== "all") {
    return state.teamFilter;
  }

  if (state.marketSearch) {
    return `"${state.marketSearch}"`;
  }

  return "";
}

function renderBoard() {
  readUiState();
  syncLeagueFilterOptions();
  syncGameFilterOptions();
  syncTeamFilterOptions();
  readUiState();

  const rankedMarkets = rankMarkets(state.slate, {
    profile: state.profile,
    sortBy: state.sortBy,
    minProbability: state.minProbability,
    minExpectedValue: state.minExpectedValue,
    stake: state.stake,
  });
  const allMarkets = rankMarkets(state.slate, {
    profile: state.profile,
    sortBy: state.sortBy,
    minProbability: 0,
    minExpectedValue: -Infinity,
    stake: state.stake,
  });
  const filteredRankedMarkets = filterMarkets(rankedMarkets);
  const displayMarkets = filterMarkets(state.marketView === "all" ? allMarkets : rankedMarkets);
  const parlays = filterParlays(
    buildParlays(filteredRankedMarkets, {
      profile: state.profile,
      sortBy: state.sortBy,
      minProbability: Math.max(state.minProbability * 0.52, 0.12),
      minExpectedValue: state.minExpectedValue,
      stake: state.stake,
      maxLegs: 3,
      poolSize: 10,
    }),
  );
  const summary = buildSlateSummary(filteredRankedMarkets);
  const parlaySummary = buildParlaySummary(parlays);
  const activeScope = scopeLabel();

  state.currentRankedMarkets = displayMarkets;
  state.currentFilteredMarkets = filteredRankedMarkets;
  state.currentParlays = parlays;

  elements.slateBadge.textContent = state.slate.slateName;
  elements.slateNote.textContent = state.slate.disclaimer ?? "Static sample/custom data loaded.";
  elements.minProbabilityValue.textContent = `${Math.round(state.minProbability * 100)}%`;
  elements.minExpectedValueValue.textContent = `${state.minExpectedValue}`;
  elements.betSectionNote.textContent = activeScope
    ? `Showing ${displayMarkets.length} straight markets for ${activeScope}.`
    : `Showing ${displayMarkets.length} straight markets on the board.`;
  elements.deskMemo.textContent = buildDeskMemo(state.slate, filteredRankedMarkets, parlays, {
    profile: state.profile,
  });

  renderSummary(summary, parlaySummary);
  renderMarkets(displayMarkets);
  renderParlays(parlays);
}

function loadSampleSlate() {
  state.slate = sampleSlate;
  state.leagueFilter = "all";
  state.gameFilter = "all";
  state.teamFilter = "all";
  state.marketSearch = "";
  elements.leagueFilterSelect.value = "all";
  elements.gameFilterSelect.value = "all";
  elements.teamFilterSelect.value = "all";
  elements.marketSearchInput.value = "";
  elements.jsonInput.value = "";
  setStatus("Sample college board loaded.", "success");
  renderBoard();
}

function loadTemplate() {
  elements.jsonInput.value = JSON.stringify(customSlateTemplate, null, 2);
  setStatus("Template inserted. Replace the sample values with your own feed.", "neutral");
}

function analyzeJson() {
  try {
    const parsed = JSON.parse(elements.jsonInput.value);

    if (!parsed || !Array.isArray(parsed.markets)) {
      throw new Error("The JSON must include a top-level markets array.");
    }

    state.slate = parsed;
    state.leagueFilter = "all";
    state.gameFilter = "all";
    state.teamFilter = "all";
    elements.leagueFilterSelect.value = "all";
    elements.gameFilterSelect.value = "all";
    elements.teamFilterSelect.value = "all";
    setStatus(`Analyzed ${parsed.markets.length} markets from pasted JSON.`, "success");
    renderBoard();
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function parseTargetOdds(query) {
  const plusMatch = query.match(/\+(\d{3,5})/);
  const aroundMatch = query.match(/(?:around|near|close to)\s+(\d{3,5})/i);
  const value = plusMatch?.[1] ?? aroundMatch?.[1];

  return value ? Number(value) : null;
}

function parseTargetReturn(query) {
  const match = query.match(/\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:return|back|payout|pays?|dollars?)/i);

  return match ? Number(match[1]) : null;
}

function findTeamMention(query) {
  const lower = query.toLowerCase();

  for (const team of teamOptionsFromSlate(state.slate)) {
    if (lower.includes(team.toLowerCase())) {
      return team;
    }

    const nickname = team.toLowerCase().split(" ").at(-1);

    if (nickname && lower.includes(nickname)) {
      return team;
    }
  }

  return null;
}

function nearestMatches(source, target, getter, limit = 3) {
  return [...source]
    .sort((left, right) => Math.abs(getter(left) - target) - Math.abs(getter(right) - target))
    .slice(0, limit);
}

function formatMarketRecommendation(market) {
  return [
    `${marketLabel(market)} at ${formatAmericanOdds(market.americanOdds)} (${market.book})`,
    `${market.game}. Model ${percent(market.modelProbability)} vs implied ${percent(market.impliedProbability)}.`,
    `${currency(state.stake, 0)} stake returns ${currency(market.payoutOnStake.totalReturn)} with ${currency(market.expectedValuePer100)} EV per $100.`,
  ].join(" ");
}

function formatParlayRecommendation(parlay) {
  return [
    `${parlay.legCount}-leg parlay at ${formatAmericanOdds(parlay.americanOdds)}.`,
    `${currency(state.stake, 0)} stake returns ${currency(parlay.payoutOnStake.totalReturn)}.`,
    `Model hit rate ${percent(parlay.modelProbability)} vs ${percent(parlay.impliedProbability)} implied.`,
    "Legs:",
    ...parlay.legs.map((leg, index) => `${index + 1}. ${marketLabel(leg)} at ${formatAmericanOdds(leg.americanOdds)} (${leg.book})`),
  ].join("\n");
}

function buildAssistantReply(query) {
  const lower = query.toLowerCase();
  const wantsParlay = /\bparlay|parlays|leg\b/.test(lower);
  const targetOdds = parseTargetOdds(query);
  const targetReturn = parseTargetReturn(query);
  const team = findTeamMention(query);
  const marketPool = team
    ? state.currentRankedMarkets.filter((market) => String(market.game ?? "").includes(team))
    : state.currentRankedMarkets;
  const parlayPool = team
    ? state.currentParlays.filter((parlay) => parlay.legs.some((leg) => String(leg.game ?? "").includes(team)))
    : state.currentParlays;

  if (wantsParlay) {
    let candidates = parlayPool;

    if (targetOdds !== null) {
      candidates = nearestMatches(candidates, targetOdds, (parlay) => parlay.americanOdds);
    } else if (targetReturn !== null) {
      candidates = nearestMatches(
        candidates,
        targetReturn,
        (parlay) => parlay.payoutOnStake.totalReturn,
      );
    } else if (lower.includes("safe") || lower.includes("safest")) {
      candidates = [...candidates].sort((left, right) => right.modelProbability - left.modelProbability);
    }

    if (!candidates.length) {
      return "I do not have a matching parlay under the current filters. Clear filters or lower the probability/EV floors to widen the board.";
    }

    return formatParlayRecommendation(candidates[0]);
  }

  let candidates = marketPool;

  if (targetReturn !== null) {
    candidates = nearestMatches(candidates, targetReturn, (market) => market.payoutOnStake.totalReturn);
  } else if (targetOdds !== null) {
    candidates = nearestMatches(candidates, targetOdds, (market) => market.americanOdds);
  } else if (lower.includes("safe") || lower.includes("safest") || lower.includes("likely")) {
    candidates = [...candidates].sort((left, right) => right.modelProbability - left.modelProbability);
  }

  if (!candidates.length) {
    return "I do not have a matching straight bet under the current filters. Try clearing the search or lowering the filter floors.";
  }

  return formatMarketRecommendation(candidates[0]);
}

function renderAssistantThread() {
  elements.assistantThread.innerHTML = state.assistantMessages
    .map(
      (message) => `
        <article class="assistant-message assistant-${message.role}">
          <span class="assistant-role">${message.role === "assistant" ? "Board assistant" : "You"}</span>
          <p>${escapeHtml(message.content).replaceAll("\n", "<br>")}</p>
        </article>
      `,
    )
    .join("");
  elements.assistantThread.scrollTop = elements.assistantThread.scrollHeight;
}

function askAssistant(promptOverride = null) {
  const prompt = (promptOverride ?? elements.assistantInput.value).trim();

  if (!prompt) {
    return;
  }

  state.assistantMessages.push({ role: "user", content: prompt });
  state.assistantMessages.push({ role: "assistant", content: buildAssistantReply(prompt) });
  elements.assistantInput.value = "";
  renderAssistantThread();
  setStatus("Assistant answered from the current board.", "success");
}

function clearAssistantChat() {
  state.assistantMessages = [{ role: "assistant", content: DEFAULT_ASSISTANT_MESSAGE }];
  renderAssistantThread();
}

async function copyBetSlip(parlayId) {
  const parlay = state.currentParlays.find((candidate) => candidate.id === parlayId);

  if (!parlay) {
    setStatus("That parlay is no longer on the current board.", "error");
    return;
  }

  try {
    await navigator.clipboard.writeText(buildParlaySlipText(parlay));
    setStatus("Parlay bet slip copied to the clipboard.", "success");
  } catch (_error) {
    setStatus("Clipboard copy failed. You can still copy the bet slip manually.", "error");
  }
}

function wireEvents() {
  [
    elements.profileSelect,
    elements.sortSelect,
    elements.marketViewSelect,
    elements.leagueFilterSelect,
    elements.gameFilterSelect,
    elements.teamFilterSelect,
    elements.minProbability,
    elements.minExpectedValue,
    elements.stakeInput,
  ].forEach((element) => {
    element.addEventListener("input", renderBoard);
    element.addEventListener("change", renderBoard);
  });

  elements.marketSearchInput.addEventListener("input", renderBoard);
  elements.loadSampleButton.addEventListener("click", loadSampleSlate);
  elements.analyzeJsonButton.addEventListener("click", analyzeJson);
  elements.templateButton.addEventListener("click", loadTemplate);
  elements.askAssistantButton.addEventListener("click", () => askAssistant());
  elements.clearAssistantButton.addEventListener("click", clearAssistantChat);
  elements.parlayGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-copy-slip]");

    if (button) {
      copyBetSlip(button.dataset.copySlip);
    }
  });
  elements.assistantCard.addEventListener("click", (event) => {
    const suggestion = event.target.closest("[data-assistant-suggestion]");

    if (suggestion) {
      askAssistant(suggestion.dataset.assistantSuggestion);
    }
  });
  elements.assistantInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      askAssistant();
    }
  });
}

function seedControls() {
  elements.profileSelect.innerHTML = Object.entries(PROFILE_PRESETS)
    .map(
      ([value, profile]) =>
        `<option value="${value}" ${value === state.profile ? "selected" : ""}>${profile.label}</option>`,
    )
    .join("");
  elements.sortSelect.value = state.sortBy;
  elements.marketViewSelect.value = state.marketView;
  elements.minProbability.value = String(Math.round(state.minProbability * 100));
  elements.minExpectedValue.value = String(state.minExpectedValue);
  elements.stakeInput.value = String(state.stake);
}

seedControls();
wireEvents();
renderBoard();
renderAssistantThread();
