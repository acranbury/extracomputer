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
