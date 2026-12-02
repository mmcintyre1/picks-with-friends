import { describe, expect, it } from "vitest";

import { LegResult, Market, Side, TeamSide } from "@/app/generated/prisma/enums";

import { resolveLeg } from "./resolveLeg";
import type { BoxScore } from "./types";

function box(overrides: Partial<BoxScore> = {}): BoxScore {
  return {
    status: { state: "in", completed: false, detail: "" },
    homeScore: null,
    awayScore: null,
    playerStats: new Map(),
    ...overrides,
  };
}

const baseLeg = {
  market: Market.TOTAL,
  side: Side.OVER,
  teamSide: null as TeamSide | null,
  lineAtPick: null as number | null,
  playerName: null as string | null,
  propType: null as string | null,
};

describe("resolveLeg -- TOTAL", () => {
  it("clinches OVER early once the combined score exceeds the line", () => {
    const result = resolveLeg(
      { ...baseLeg, side: Side.OVER, lineAtPick: 45.5 },
      box({ homeScore: 24, awayScore: 22, status: { state: "in", completed: false, detail: "Q3" } }),
      "NFL",
    );
    expect(result).toEqual({ result: LegResult.WIN });
  });

  it("clinches UNDER (the other side of that same crossed line) as a loss at the same moment", () => {
    const result = resolveLeg(
      { ...baseLeg, side: Side.UNDER, lineAtPick: 45.5 },
      box({ homeScore: 24, awayScore: 22, status: { state: "in", completed: false, detail: "Q3" } }),
      "NFL",
    );
    expect(result).toEqual({ result: LegResult.LOSS });
  });

  it("stays pending pre-final when the current total is still below the line", () => {
    const result = resolveLeg(
      { ...baseLeg, side: Side.OVER, lineAtPick: 45.5 },
      box({ homeScore: 10, awayScore: 7, status: { state: "in", completed: false, detail: "Q2" } }),
      "NFL",
    );
    expect(result).toEqual({ result: undefined, reason: "pending" });
  });

  it("stays pending pre-final when the current total sits exactly on the line (could still push or cross)", () => {
    const result = resolveLeg(
      { ...baseLeg, side: Side.UNDER, lineAtPick: 45 },
      box({ homeScore: 20, awayScore: 25, status: { state: "in", completed: false, detail: "Q4" } }),
      "NFL",
    );
    expect(result).toEqual({ result: undefined, reason: "pending" });
  });

  it("resolves OVER/UNDER/PUSH correctly once final", () => {
    const final = (home: number, away: number) =>
      box({ homeScore: home, awayScore: away, status: { state: "post", completed: true, detail: "Final" } });

    expect(resolveLeg({ ...baseLeg, side: Side.OVER, lineAtPick: 45 }, final(20, 30), "NFL")).toEqual({
      result: LegResult.WIN,
    });
    expect(resolveLeg({ ...baseLeg, side: Side.UNDER, lineAtPick: 45 }, final(20, 30), "NFL")).toEqual({
      result: LegResult.LOSS,
    });
    expect(resolveLeg({ ...baseLeg, side: Side.OVER, lineAtPick: 45 }, final(20, 20), "NFL")).toEqual({
      result: LegResult.LOSS,
    });
    expect(resolveLeg({ ...baseLeg, side: Side.UNDER, lineAtPick: 45 }, final(20, 20), "NFL")).toEqual({
      result: LegResult.WIN,
    });
    expect(resolveLeg({ ...baseLeg, side: Side.OVER, lineAtPick: 40 }, final(20, 20), "NFL")).toEqual({
      result: LegResult.PUSH,
    });
  });
});

describe("resolveLeg -- TEAM_TOTAL", () => {
  it("clinches OVER early once the picked team's own score alone exceeds the line, ignoring the other team's score", () => {
    const leg = { ...baseLeg, market: Market.TEAM_TOTAL, side: Side.OVER, teamSide: TeamSide.HOME, lineAtPick: 20.5 };
    // Home has already crossed 20.5 on its own -- away's huge score is irrelevant to this leg.
    const result = resolveLeg(leg, box({ homeScore: 24, awayScore: 40, status: { state: "in", completed: false, detail: "Q3" } }), "NFL");
    expect(result).toEqual({ result: LegResult.WIN });
  });

  it("reads the away team's score, not home's, when teamSide is AWAY", () => {
    const leg = { ...baseLeg, market: Market.TEAM_TOTAL, side: Side.OVER, teamSide: TeamSide.AWAY, lineAtPick: 20.5 };
    // Away hasn't crossed the line even though home (the other team) has -- must stay pending.
    const result = resolveLeg(leg, box({ homeScore: 24, awayScore: 10, status: { state: "in", completed: false, detail: "Q3" } }), "NFL");
    expect(result).toEqual({ result: undefined, reason: "pending" });
  });

  it("stays pending pre-final when under the line, resolves OVER/UNDER/PUSH correctly once final", () => {
    const leg = { ...baseLeg, market: Market.TEAM_TOTAL, side: Side.UNDER, teamSide: TeamSide.HOME, lineAtPick: 24 };
    expect(
      resolveLeg(leg, box({ homeScore: 10, awayScore: 30, status: { state: "in", completed: false, detail: "Q2" } }), "NFL"),
    ).toEqual({ result: undefined, reason: "pending" });

    const final = (home: number, away: number) =>
      box({ homeScore: home, awayScore: away, status: { state: "post", completed: true, detail: "Final" } });
    expect(resolveLeg({ ...leg, side: Side.UNDER }, final(20, 30), "NFL")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg({ ...leg, side: Side.OVER }, final(20, 30), "NFL")).toEqual({ result: LegResult.LOSS });
    expect(resolveLeg({ ...leg, side: Side.OVER }, final(24, 30), "NFL")).toEqual({ result: LegResult.PUSH });
  });

  it("stays pending when teamSide is missing (shouldn't happen in practice, but never crashes)", () => {
    const leg = { ...baseLeg, market: Market.TEAM_TOTAL, side: Side.OVER, teamSide: null, lineAtPick: 20.5 };
    const result = resolveLeg(leg, box({ homeScore: 30, awayScore: 30, status: { state: "post", completed: true, detail: "Final" } }), "NFL");
    expect(result).toEqual({ result: undefined, reason: "pending" });
  });
});

describe("resolveLeg -- PLAYER_PROP", () => {
  const propBox = (yards: string, completed = false) =>
    box({
      status: { state: completed ? "post" : "in", completed, detail: "" },
      playerStats: new Map([["patrick mahomes", new Map([["passing.passingYards", yards]])]]),
    });

  it("clinches OVER early once the stat exceeds the line", () => {
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.OVER, lineAtPick: 249.5, playerName: "Patrick Mahomes", propType: "Passing Yards" };
    expect(resolveLeg(leg, propBox("310"), "NFL")).toEqual({ result: LegResult.WIN });
  });

  it("stays pending below the line even at final if that specific case weren't final -- and resolves once final", () => {
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.UNDER, lineAtPick: 249.5, playerName: "Patrick Mahomes", propType: "Passing Yards" };
    expect(resolveLeg(leg, propBox("200"), "NFL")).toEqual({ result: undefined, reason: "pending" });
    expect(resolveLeg(leg, propBox("200", true), "NFL")).toEqual({ result: LegResult.WIN });
  });

  it("sums a multi-stat mapping (Rush + Rec Yards)", () => {
    const combo = box({
      status: { state: "post", completed: true, detail: "Final" },
      playerStats: new Map([
        [
          "christian mccaffrey",
          new Map([
            ["rushing.rushingYards", "80"],
            ["receiving.receivingYards", "45"],
          ]),
        ],
      ]),
    });
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.OVER, lineAtPick: 100.5, playerName: "Christian McCaffrey", propType: "Rush + Rec Yards" };
    expect(resolveLeg(leg, combo, "NFL")).toEqual({ result: LegResult.WIN });
  });

  it("sums a multi-stat mapping for MLB (Hits + Runs + RBIs)", () => {
    const combo = box({
      status: { state: "post", completed: true, detail: "Final" },
      playerStats: new Map([
        [
          "ronald acuna jr.",
          new Map([
            ["batting.hits", "2"],
            ["batting.runs", "1"],
            ["batting.RBIs", "1"],
          ]),
        ],
      ]),
    });
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.OVER, lineAtPick: 2.5, playerName: "Ronald Acuna Jr.", propType: "Hits + Runs + RBIs" };
    expect(resolveLeg(leg, combo, "MLB")).toEqual({ result: LegResult.WIN });
  });

  it("extracts a numerator from a compound completions/attempts stat", () => {
    const b = box({
      status: { state: "post", completed: true, detail: "Final" },
      playerStats: new Map([["patrick mahomes", new Map([["passing.completions/passingAttempts", "26/34"]])]]),
    });
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.OVER, lineAtPick: 22.5, playerName: "Patrick Mahomes", propType: "Completions" };
    expect(resolveLeg(leg, b, "NFL")).toEqual({ result: LegResult.WIN });
  });

  it("returns unmappable for a propType with no mapping (free-typed or unsupported)", () => {
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.OVER, lineAtPick: 5, playerName: "Someone", propType: "Made-up Stat" };
    expect(resolveLeg(leg, propBox("10", true), "NFL")).toEqual({ result: undefined, reason: "unmappable" });
  });

  it("returns unmappable for a league with no verified stat mapping (NHL)", () => {
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.OVER, lineAtPick: 0.5, playerName: "Someone", propType: "Goals" };
    expect(resolveLeg(leg, propBox("1", true), "NHL")).toEqual({ result: undefined, reason: "unmappable" });
  });

  it("stays pending (not unmappable, not a confident zero) when the player isn't found in the box score at all, even at final", () => {
    const leg = { ...baseLeg, market: Market.PLAYER_PROP, side: Side.OVER, lineAtPick: 10, playerName: "Nobody Here", propType: "Passing Yards" };
    expect(resolveLeg(leg, propBox("999", true), "NFL")).toEqual({ result: undefined, reason: "pending" });
  });
});

describe("resolveLeg -- PLAYER_PROP_YESNO", () => {
  const tdBox = (rushingTds: string, completed = false) =>
    box({
      status: { state: completed ? "post" : "in", completed, detail: "" },
      playerStats: new Map([["isiah pacheco", new Map([["rushing.rushingTouchdowns", rushingTds]])]]),
    });

  it("clinches YES the instant the stat occurs, pre-final", () => {
    const leg = { ...baseLeg, market: Market.PLAYER_PROP_YESNO, side: Side.YES, playerName: "Isiah Pacheco", propType: "Anytime TD" };
    expect(resolveLeg(leg, tdBox("1"), "NFL")).toEqual({ result: LegResult.WIN });
  });

  it("clinches NO as a loss at that same instant", () => {
    const leg = { ...baseLeg, market: Market.PLAYER_PROP_YESNO, side: Side.NO, playerName: "Isiah Pacheco", propType: "Anytime TD" };
    expect(resolveLeg(leg, tdBox("1"), "NFL")).toEqual({ result: LegResult.LOSS });
  });

  it("stays pending pre-final while it hasn't happened yet, resolves NO/YES correctly once final", () => {
    const yesLeg = { ...baseLeg, market: Market.PLAYER_PROP_YESNO, side: Side.YES, playerName: "Isiah Pacheco", propType: "Anytime TD" };
    const noLeg = { ...baseLeg, market: Market.PLAYER_PROP_YESNO, side: Side.NO, playerName: "Isiah Pacheco", propType: "Anytime TD" };
    expect(resolveLeg(yesLeg, tdBox("0"), "NFL")).toEqual({ result: undefined, reason: "pending" });
    expect(resolveLeg(yesLeg, tdBox("0", true), "NFL")).toEqual({ result: LegResult.LOSS });
    expect(resolveLeg(noLeg, tdBox("0", true), "NFL")).toEqual({ result: LegResult.WIN });
  });
});

describe("resolveLeg -- SPREAD and MONEYLINE (deliberately final-only, no early clinch)", () => {
  it("SPREAD stays pending pre-final regardless of margin, including a blowout -- no early heuristic sneaks in", () => {
    const leg = { ...baseLeg, market: Market.SPREAD, side: Side.HOME, lineAtPick: -3.5 };
    const blowout = box({ homeScore: 45, awayScore: 3, status: { state: "in", completed: false, detail: "Q4 0:30" } });
    expect(resolveLeg(leg, blowout, "NFL")).toEqual({ result: undefined, reason: "pending" });
  });

  it("SPREAD grades correctly once final (covers, doesn't cover, exact push)", () => {
    const final = (home: number, away: number) =>
      box({ homeScore: home, awayScore: away, status: { state: "post", completed: true, detail: "Final" } });
    expect(resolveLeg({ ...baseLeg, market: Market.SPREAD, side: Side.HOME, lineAtPick: -3.5 }, final(24, 20), "NFL")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg({ ...baseLeg, market: Market.SPREAD, side: Side.HOME, lineAtPick: -3.5 }, final(23, 20), "NFL")).toEqual({ result: LegResult.LOSS });
    expect(resolveLeg({ ...baseLeg, market: Market.SPREAD, side: Side.HOME, lineAtPick: -3 }, final(23, 20), "NFL")).toEqual({ result: LegResult.PUSH });
  });

  it("MONEYLINE stays pending pre-final regardless of margin", () => {
    const leg = { ...baseLeg, market: Market.MONEYLINE, side: Side.HOME, lineAtPick: null };
    const blowout = box({ homeScore: 45, awayScore: 3, status: { state: "in", completed: false, detail: "Q4 0:30" } });
    expect(resolveLeg(leg, blowout, "NFL")).toEqual({ result: undefined, reason: "pending" });
  });

  it("MONEYLINE grades correctly once final, including a tie as a push", () => {
    const final = (home: number, away: number) =>
      box({ homeScore: home, awayScore: away, status: { state: "post", completed: true, detail: "Final" } });
    expect(resolveLeg({ ...baseLeg, market: Market.MONEYLINE, side: Side.HOME, lineAtPick: null }, final(24, 20), "NFL")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg({ ...baseLeg, market: Market.MONEYLINE, side: Side.AWAY, lineAtPick: null }, final(24, 20), "NFL")).toEqual({ result: LegResult.LOSS });
    expect(resolveLeg({ ...baseLeg, market: Market.MONEYLINE, side: Side.HOME, lineAtPick: null }, final(20, 20), "NFL")).toEqual({ result: LegResult.PUSH });
  });
});

// Shapes taken from a real completed NBA box score (event 401910068): one unnamed stat group
// ("players"), threes as "made-attempted", and DNP players listed with no stats at all.
describe("resolveLeg -- NBA", () => {
  const KEYS = ["points", "rebounds", "assists", "steals", "blocks", "turnovers", "threePointFieldGoalsMade-threePointFieldGoalsAttempted"];
  const player = (vals: (string | undefined)[]) => new Map(KEYS.map((k, i) => [`players.${k}`, vals[i]] as [string, string]).filter(([, v]) => v !== undefined));
  const finalBox = (stats: Map<string, string>, completed = true) =>
    box({ status: { state: completed ? "post" : "in", completed, detail: "" }, playerStats: new Map([["pascal siakam", stats]]) });
  // Siakam's real line: 38 pts, 2 reb, 4 ast, 1 stl, 0 blk, 1 TO, 3-6 from three.
  const siakam = player(["38", "2", "4", "1", "0", "1", "3-6"]);
  const prop = (propType: string, line: number, side: Side = Side.OVER) => ({
    ...baseLeg,
    market: Market.PLAYER_PROP,
    side,
    lineAtPick: line,
    playerName: "Pascal Siakam",
    propType,
  });

  it("grades single stats", () => {
    expect(resolveLeg(prop("Points", 24.5), finalBox(siakam), "NBA")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg(prop("Rebounds", 5.5), finalBox(siakam), "NBA")).toEqual({ result: LegResult.LOSS });
  });
  it("reads threes made out of the made-attempted value", () => {
    expect(resolveLeg(prop("Three-Pointers Made", 2.5), finalBox(siakam), "NBA")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg(prop("Three-Pointers Made", 3.5), finalBox(siakam), "NBA")).toEqual({ result: LegResult.LOSS });
  });
  it("sums combos: P+R+A 44, P+R 40, P+A 42, R+A 6, S+B 1", () => {
    expect(resolveLeg(prop("Pts + Reb + Ast", 43.5), finalBox(siakam), "NBA")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg(prop("Pts + Reb", 40), finalBox(siakam), "NBA")).toEqual({ result: LegResult.PUSH });
    expect(resolveLeg(prop("Pts + Ast", 42.5), finalBox(siakam), "NBA")).toEqual({ result: LegResult.LOSS });
    expect(resolveLeg(prop("Reb + Ast", 6.5, Side.UNDER), finalBox(siakam), "NBA")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg(prop("Steals + Blocks", 1.5, Side.UNDER), finalBox(siakam), "NBA")).toEqual({ result: LegResult.WIN });
  });
  it("clinches an over mid-game once crossed", () => {
    expect(resolveLeg(prop("Pts + Reb + Ast", 30.5), finalBox(siakam, false), "NBA")).toEqual({ result: LegResult.WIN });
  });
  it("never grades a player who didn't play (listed with no stats) -- books void those", () => {
    const dnp = finalBox(new Map());
    dnp.playerStats.set("pascal siakam", player([]));
    expect(resolveLeg(prop("Points", 9.5, Side.UNDER), dnp, "NBA")).toEqual({ result: undefined, reason: "pending" });
  });

  const yesNo = (propType: string, side: Side = Side.YES) => ({ ...baseLeg, market: Market.PLAYER_PROP_YESNO, side, playerName: "Pascal Siakam", propType });
  it("double-double needs two categories at 10+ (Siakam has only points)", () => {
    expect(resolveLeg(yesNo("Double-Double"), finalBox(siakam), "NBA")).toEqual({ result: LegResult.LOSS });
    expect(resolveLeg(yesNo("Double-Double", Side.NO), finalBox(siakam), "NBA")).toEqual({ result: LegResult.WIN });
  });
  it("double-double clinches YES mid-game; NO waits for the final", () => {
    const dd = player(["22", "11", "3", "0", "0", "2", "0-2"]);
    expect(resolveLeg(yesNo("Double-Double"), finalBox(dd, false), "NBA")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg(yesNo("Double-Double"), finalBox(siakam, false), "NBA")).toEqual({ result: undefined, reason: "pending" });
  });
  it("triple-double needs three categories at 10+", () => {
    const td = player(["25", "12", "10", "1", "0", "4", "2-5"]);
    expect(resolveLeg(yesNo("Triple-Double"), finalBox(td), "NBA")).toEqual({ result: LegResult.WIN });
    expect(resolveLeg(yesNo("Triple-Double"), finalBox(player(["25", "12", "9", "1", "0", "4", "2-5"])), "NBA")).toEqual({ result: LegResult.LOSS });
  });
});
