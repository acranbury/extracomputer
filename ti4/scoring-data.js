/* TI4 public decks and the Codex IV Liberation of Ordinian objective (both sides).
 * Reprints use the same ID when the card's name, stage and VP value are unchanged.
 * Publisher rules and Codices: https://www.fantasyflightgames.com/product/twilight-imperium-fourth-edition/
 */
const publicObjectiveCatalog = [
    ["amass-wealth", "Amass Wealth", 1, "Prophecy of Kings"],
    ["build-defenses", "Build Defenses", 1, "Prophecy of Kings"],
    ["corner-the-market", "Corner the Market", 1, "Base game"],
    ["develop-weaponry", "Develop Weaponry", 1, "Base game"],
    ["discover-lost-outposts", "Discover Lost Outposts", 1, "Prophecy of Kings"],
    ["diversify-research", "Diversify Research", 1, "Base game"],
    ["engineer-a-marvel", "Engineer a Marvel", 1, "Prophecy of Kings"],
    ["erect-a-monument", "Erect a Monument", 1, "Base game"],
    ["expand-borders", "Expand Borders", 1, "Base game"],
    ["explore-deep-space", "Explore Deep Space", 1, "Prophecy of Kings"],
    ["found-research-outposts", "Found Research Outposts", 1, "Base game"],
    ["improve-infrastructure", "Improve Infrastructure", 1, "Prophecy of Kings"],
    ["intimidate-council", "Intimidate Council", 1, "Base game"],
    ["lead-from-the-front", "Lead From the Front", 1, "Base game"],
    ["liberate-ordinian", "Liberate Ordinian", 1, "Codex IV"],
    ["make-history", "Make History", 1, "Prophecy of Kings"],
    ["negotiate-trade-routes", "Negotiate Trade Routes", 1, "Base game"],
    ["populate-the-outer-rim", "Populate the Outer Rim", 1, "Prophecy of Kings"],
    ["push-boundaries", "Push Boundaries", 1, "Prophecy of Kings"],
    ["raise-a-fleet", "Raise a Fleet", 1, "Prophecy of Kings"],
    ["sway-the-council", "Sway the Council", 1, "Base game"],
    ["achieve-supremacy", "Achieve Supremacy", 2, "Prophecy of Kings"],
    ["become-a-legend", "Become a Legend", 2, "Prophecy of Kings"],
    ["centralize-galactic-trade", "Centralize Galactic Trade", 2, "Base game"],
    ["command-an-armada", "Command an Armada", 2, "Prophecy of Kings"],
    ["conquer-the-weak", "Conquer the Weak", 2, "Base game"],
    ["construct-massive-cities", "Construct Massive Cities", 2, "Prophecy of Kings"],
    ["control-ordinian", "Control Ordinian", 2, "Codex IV"],
    ["control-the-borderlands", "Control the Borderlands", 2, "Prophecy of Kings"],
    ["form-galactic-brain-trust", "Form Galactic Brain Trust", 2, "Base game"],
    ["found-a-golden-age", "Found a Golden Age", 2, "Base game"],
    ["galvanize-the-people", "Galvanize the People", 2, "Base game"],
    ["hold-vast-reserves", "Hold Vast Reserves", 2, "Prophecy of Kings"],
    ["manipulate-galactic-law", "Manipulate Galactic Law", 2, "Base game"],
    ["master-the-sciences", "Master the Sciences", 2, "Base game"],
    ["patrol-vast-territories", "Patrol Vast Territories", 2, "Prophecy of Kings"],
    ["protect-the-border", "Protect the Border", 2, "Prophecy of Kings"],
    ["reclaim-ancient-monuments", "Reclaim Ancient Monuments", 2, "Prophecy of Kings"],
    ["revolutionize-warfare", "Revolutionize Warfare", 2, "Base game"],
    ["rule-distant-lands", "Rule Distant Lands", 2, "Prophecy of Kings"],
    ["subdue-the-galaxy", "Subdue the Galaxy", 2, "Base game"],
    ["unify-the-colonies", "Unify the Colonies", 2, "Base game"],
].map(([id, name, stage, set]) => ({id, name, stage, set}));

const scoringPhases = [PHASE_ACTION, PHASE_STATUS, PHASE_AGENDA];
const actionOnly = [PHASE_ACTION];
const statusOnly = [PHASE_STATUS];
const agendaOnly = [PHASE_AGENDA];
const actionOrAgenda = [PHASE_ACTION, PHASE_AGENDA];
const victoryPointSources = {
    "Mecatol Rex": [
        ["Custodians token", actionOnly],
        ["Imperial — Mecatol Rex", actionOnly],
        ["Imperial via The Reclamation (Winnu hero)", actionOnly],
        ["Imperial via Overrule", actionOnly],
        ["Aeterna — Mecatol Rex (Twilight’s Fall)", actionOnly],
        ["Aeterna via Sins of the Father (Twilight’s Fall)", actionOnly],
    ],
    "Promissory note": [["Support for the Throne", actionOrAgenda, true]],
    "Agendas": [
        ["Mutiny", agendaOnly, true],
        ["Seed of an Empire", agendaOnly],
        ["Political Censure", agendaOnly, true],
        // These laws can transfer their point after the election.
        ["Holy Planet of Ixth", actionOrAgenda, true],
        ["Shard of the Throne (agenda)", actionOrAgenda, true],
        ["The Crown of Emphidia (agenda)", actionOrAgenda, true],
    ],
    "Action cards": [["Imperial Rider", agendaOnly], ["Unravel", actionOnly]],
    "Relics": [
        ["Shard of the Throne (relic)", actionOrAgenda, true],
        ["The Crown of Emphidia (relic)", statusOnly],
        ["Book of Latvinia", actionOnly],
        ["The Silver Flame", actionOnly],
    ],
    "Planets and scenarios": [
        ["Styx — A Song Like Marrow", actionOrAgenda, true],
        ["Coatl (Ordinian scenario)", actionOnly, true],
    ],
    "Galactic Events": [
        ["Total War", actionOnly],
        ["Monuments to the Ages", scoringPhases, true],
        ["Zealous Orthodoxy", scoringPhases],
    ],
};
// Match the English name in the localized secret-objective catalog.
const actionSecretObjectiveNames = new Set([
    "Become a Martyr", "Betray a Friend", "Brave the Void", "Darken the Skies",
    "Demonstrate Your Power", "Destroy Their Greatest Ship", "Fight With Precision",
    "Make an Example of Their World", "Prove Endurance", "Spark a Rebellion",
    "Turn Their Fleets to Dust", "Unveil Flagship",
]);

const agendaSecretObjectiveNames = new Set(["Dictate Policy", "Drive the Debate"]);
