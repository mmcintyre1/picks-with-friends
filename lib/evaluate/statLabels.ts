// Maps the canonical propType strings suggested in lib/rosters/propTypes.ts to the
// ESPN box-score stat(s) that determine them, built from REAL fetched box scores (NFL:
// event 401873286, MLB: event 401816617) during implementation -- not guessed. A propType
// with no entry here (either free-typed outside the suggested list, or a suggested one
// ESPN just doesn't expose cleanly, e.g. "Longest Completion" has no matching stat key)
// always resolves as "unmappable" in resolveLeg -- stays manual-only, never a guess.
//
// Each mapping is a list of {group, key} stat references, both drawn from ESPN's own
// stable `keys` array (not its free-text display labels, which are more likely to drift).
// A single-entry list is a direct numeric read. A multi-entry list means: for a
// PLAYER_PROP (numeric over/under), SUM the entries (e.g. "Rush + Rec Yards"); for a
// PLAYER_PROP_YESNO, the entries are OR'd -- clinches YES the moment any one is nonzero
// (e.g. "Anytime TD" checking every way a player can score across position groups).
export type StatRef = { group: string; key: string; extract?: "numerator" | "denominator" };
export type PropStatMapping = StatRef[];

// NFL and MLB were verified against real box scores first (event ids above); NBA was added
// 2026-12-02 against a real completed game (event 401910068). NHL is still unmapped --
// add once a real box score confirms its `keys`, never guessed.
const NFL: Record<string, PropStatMapping> = {
  "Passing Yards": [{ group: "passing", key: "passingYards" }],
  "Passing TDs": [{ group: "passing", key: "passingTouchdowns" }],
  Completions: [{ group: "passing", key: "completions/passingAttempts", extract: "numerator" }],
  "Pass Attempts": [{ group: "passing", key: "completions/passingAttempts", extract: "denominator" }],
  "Interceptions Thrown": [{ group: "passing", key: "interceptions" }],
  "Rushing Yards": [{ group: "rushing", key: "rushingYards" }],
  "Rushing Attempts": [{ group: "rushing", key: "rushingAttempts" }],
  "Longest Rush": [{ group: "rushing", key: "longRushing" }],
  Receptions: [{ group: "receiving", key: "receptions" }],
  "Receiving Yards": [{ group: "receiving", key: "receivingYards" }],
  "Longest Reception": [{ group: "receiving", key: "longReception" }],
  "Rush + Rec Yards": [
    { group: "rushing", key: "rushingYards" },
    { group: "receiving", key: "receivingYards" },
  ],
  // Confirmed real via SportsGameOdds (a QB's own combined passing+rushing yards market,
  // no SharpAPI equivalent) -- same multi-entry-sum convention as "Rush + Rec Yards" above.
  "Pass + Rush Yards": [
    { group: "passing", key: "passingYards" },
    { group: "rushing", key: "rushingYards" },
  ],
  "Kicking Points": [{ group: "kicking", key: "totalKickingPoints" }],
  "Field Goals Made": [{ group: "kicking", key: "fieldGoalsMade/fieldGoalAttempts", extract: "numerator" }],
  "Longest Field Goal": [{ group: "kicking", key: "longFieldGoalMade" }],
  "Extra Points Made": [{ group: "kicking", key: "extraPointsMade/extraPointAttempts", extract: "numerator" }],
  Sacks: [{ group: "defensive", key: "sacks" }],
  "Total Tackles": [{ group: "defensive", key: "totalTackles" }],
  "Tackles For Loss": [{ group: "defensive", key: "tacklesForLoss" }],
  "QB Hits": [{ group: "defensive", key: "QBHits" }],
  "Passes Defended": [{ group: "defensive", key: "passesDefended" }],
  Interceptions: [{ group: "interceptions", key: "interceptions" }],
  "Anytime TD": [
    { group: "rushing", key: "rushingTouchdowns" },
    { group: "receiving", key: "receivingTouchdowns" },
    { group: "defensive", key: "defensiveTouchdowns" },
    { group: "interceptions", key: "interceptionTouchdowns" },
    { group: "kickReturns", key: "kickReturnTouchdowns" },
    { group: "puntReturns", key: "puntReturnTouchdowns" },
  ],
  // Same real stat as "Anytime TD" above (a player's total touchdown count, from any way of
  // scoring) -- kept as its own canonical propType rather than reusing that string because
  // the two are genuinely different BETS on the same number: "Anytime TD" asks yes/no did
  // it happen at all, "Total TDs" asks over/under a specific count. The display-label
  // disambiguation between these (and 1st/Last TD Scorer) was deliberate -- see
  // lib/research/marketUtils.ts's PROP_TYPE_LABELS comment.
  "Total TDs": [
    { group: "rushing", key: "rushingTouchdowns" },
    { group: "receiving", key: "receivingTouchdowns" },
    { group: "defensive", key: "defensiveTouchdowns" },
    { group: "interceptions", key: "interceptionTouchdowns" },
    { group: "kickReturns", key: "kickReturnTouchdowns" },
    { group: "puntReturns", key: "puntReturnTouchdowns" },
  ],
};

const MLB: Record<string, PropStatMapping> = {
  Hits: [{ group: "batting", key: "hits" }],
  "Home Runs": [{ group: "batting", key: "homeRuns" }],
  RBIs: [{ group: "batting", key: "RBIs" }],
  "Runs Scored": [{ group: "batting", key: "runs" }],
  // Real DK/FD market ("H+R+RBI") -- summed from the same three already-verified keys
  // above, same multi-entry-sum convention as NFL's "Rush + Rec Yards".
  "Hits + Runs + RBIs": [
    { group: "batting", key: "hits" },
    { group: "batting", key: "runs" },
    { group: "batting", key: "RBIs" },
  ],
  Strikeouts: [{ group: "pitching", key: "strikeouts" }],
  "Earned Runs Allowed": [{ group: "pitching", key: "earnedRuns" }],
  "Hits Allowed": [{ group: "pitching", key: "hits" }],
  "Walks Allowed": [{ group: "pitching", key: "walks" }],
};

// NBA's single unnamed stat group (see lib/evaluate/espnProvider.ts). Threes come as
// "made-attempted" ("3-6") under a hyphen-joined key, read via extract: "numerator".
const nba = (key: string, extract?: "numerator"): StatRef => ({ group: "players", key, extract });
const PTS = nba("points");
const REB = nba("rebounds");
const AST = nba("assists");
const STL = nba("steals");
const BLK = nba("blocks");
const NBA: Record<string, PropStatMapping> = {
  Points: [PTS],
  Rebounds: [REB],
  Assists: [AST],
  Steals: [STL],
  Blocks: [BLK],
  Turnovers: [nba("turnovers")],
  "Three-Pointers Made": [nba("threePointFieldGoalsMade-threePointFieldGoalsAttempted", "numerator")],
  "Pts + Reb + Ast": [PTS, REB, AST],
  "Pts + Reb": [PTS, REB],
  "Pts + Ast": [PTS, AST],
  "Reb + Ast": [REB, AST],
  "Steals + Blocks": [STL, BLK],
};

const MAPPINGS: Record<string, Record<string, PropStatMapping>> = { NFL, MLB, NBA };

// Yes/no props that mean "at least `need` of these categories reached 10" -- a different rule
// from the OR'd "did it happen at all" yes/no props above, so they're kept separately.
export type DoubleDigitRule = { need: number; categories: StatRef[] };
const DOUBLE_DIGIT: Record<string, Record<string, DoubleDigitRule>> = {
  NBA: {
    "Double-Double": { need: 2, categories: [PTS, REB, AST, STL, BLK] },
    "Triple-Double": { need: 3, categories: [PTS, REB, AST, STL, BLK] },
  },
};

export function resolveDoubleDigitRule(league: string, propType: string): DoubleDigitRule | undefined {
  return DOUBLE_DIGIT[league]?.[propType];
}

export function resolvePropStatMapping(league: string, propType: string): PropStatMapping | undefined {
  return MAPPINGS[league]?.[propType];
}
