// Official tile IDs and planet names from the AsyncTI4 system catalog.
// https://github.com/AsyncTI4/TI4_map_generator_bot/tree/master/src/main/resources/systems
const mapTilePlanets = {
    "1": ["Jord"],
    "2": ["Moll Primus"],
    "3": ["Darien"],
    "4": ["Muaat"],
    "5": ["Nestphar"],
    "6": ["[0.0.0]"],
    "7": ["Winnu"],
    "8": ["Mordai II"],
    "9": ["Maaluuk", "Druaa"],
    "10": ["Arc Prime", "Wren Terra"],
    "11": ["Lisis II", "Ragh"],
    "12": ["Nar", "Jol"],
    "13": ["Tren'Lak", "Quinarra"],
    "14": ["Archon Ren", "Archon Tau"],
    "15": ["Retillion", "Shalloq"],
    "16": ["Hercant", "Arretze", "Kamdorn"],
    "17": ["Creuss"],
    "18": ["Mecatol Rex"],
    "19": ["Wellon"],
    "20": ["Vefut II"],
    "21": ["Thibah"],
    "22": ["Tar'Mann"],
    "23": ["Saudor"],
    "24": ["Mehar Xull"],
    "25": ["Quann"],
    "26": ["Lodor"],
    "27": ["New Albion", "Starpoint"],
    "28": ["Tequ'ran", "Torkan"],
    "29": ["Quecen'n", "Rarron"],
    "30": ["Mellon", "Zohbat"],
    "31": ["Lazar", "Sakulag"],
    "32": ["Dal Bootha", "XXehan"],
    "33": ["Coorneeq", "Resculon"],
    "34": ["Centauri", "Gral"],
    "35": ["Bereg", "Lirta IV"],
    "36": ["Arnor", "Lor"],
    "37": ["Arinam", "Meer"],
    "38": ["Abyz", "Fria"],
    "39": [],
    "40": [],
    "41": [],
    "42": [],
    "43": [],
    "44": [],
    "45": [],
    "46": [],
    "47": [],
    "48": [],
    "49": [],
    "50": [],
    "51": ["Creuss"],
    "52": ["Ixth"],
    "53": ["Arcturus"],
    "54": ["Acheron"],
    "55": ["Elysium"],
    "56": ["The Dark"],
    "57": ["Naazir", "Rokha"],
    "58": ["Valk", "Ylir", "Avar"],
    "59": ["Archon Vail"],
    "60": ["Perimeter"],
    "61": ["Ang"],
    "62": ["Sem-Lore"],
    "63": ["Vorhal"],
    "64": ["Atlas"],
    "65": ["Primor"],
    "66": ["Hope's End"],
    "67": ["Cormund"],
    "68": ["Everra"],
    "69": ["Accoen", "Jeol Ir"],
    "70": ["Kraag", "Siig"],
    "71": ["Ba'kal", "Alio Prima"],
    "72": ["Lisis", "Velnor"],
    "73": ["Cealdri", "Xanhact"],
    "74": ["Vega Major", "Vega Minor"],
    "75": ["Loki", "Abaddon", "Ashtroth"],
    "76": ["Rigel III", "Rigel II", "Rigel I"],
    "77": [],
    "78": [],
    "79": [],
    "80": [],
    "81": [],
    "82a": ["Mallice"],
    "82b": ["Mallice"],
    "83a": [],
    "83b": [],
    "84a": [],
    "84b": [],
    "85a": [],
    "85b": [],
    "86a": [],
    "86b": [],
    "87a": [],
    "87b": [],
    "88a": [],
    "88b": [],
    "89a": [],
    "89b": [],
    "90a": [],
    "90b": [],
    "91a": [],
    "91b": [],
    "92": ["Ordinian"],
    "93": ["Mez Lo Orz Fei Zsha", "Rep Lo Orz Qet"],
    "94": ["Ahk Creuxx"],
    "95": ["Ikatena"],
    "96a": ["Cronos", "Tallin"],
    "96b": ["Cronos Hollow", "Tallin Hollow"],
    "97": ["Faunus"],
    "98": ["Garbozia"],
    "99": ["Emelpar"],
    "100": ["Tempesta"],
    "101": ["Olergodt"],
    "102": ["Andeara"],
    "103": ["Vira-Pics III"],
    "104": ["Lesab"],
    "105": ["New Terra", "Tinnes"],
    "106": ["Cresius", "Lazul Rex"],
    "107": ["Tiamat", "Hercalor"],
    "108": ["Kostboth", "Capha"],
    "109": ["Bellatrix"],
    "110": ["Horizon", "El'Nath", "Luthien VI"],
    "111": ["Tarana"],
    "112": ["Mecatol Rex"],
    "113": [],
    "114": [],
    "115": ["Industrex"],
    "116": ["Lemox"],
    "117": [],
    "118": ["Ahk Creuxx"],
    "82": ["Mallice"],
    "96": ["Cronos", "Tallin"],
    "92new": ["Archon Ren", "Archon Tau"],
    "93new": ["Valk", "Ylir", "Avar"],
    "94new": ["Moll Primus"]
};

const laterMapPlanets = [
    "Avernus", "Mirage", "Mallice", "Thunder's Edge", "Custodia Vigilia",
    "Cocytus", "Styx", "Lethe", "Phlegethon"
];
const factionMapHomes = {
    Arborec: ["5"], Letnev: ["10"], Saar: ["11"], Muaat: ["4"], Hacan: ["16"], Sol: ["1"],
    Creuss: ["51"], L1z1x: ["6"], Mentak: ["2"], Naalu: ["9"], Nekro: ["8"], Sardak: ["13"],
    Jol: ["12"], Winnu: ["7"], Xxcha: ["14"], Yin: ["3"], Yssaril: ["15"], Argent: ["58"],
    Empyrean: ["56"], Mahact: ["52"], Naaz: ["57"], Nomad: ["53"], Titans: ["55"], Vuil: ["54"],
    Bastion: ["92"], "Ral Nel": ["93"], Crimson: ["118"], Deepwrought: ["95"], Firmament: ["96a"], Obsidian: ["96b"]
};
let gameMapString = "";
let gameMapTiles = null;

function parseGameMap(value)
{
    const center = value.match(/^\{\s*([^\s{}]+)\s*\}/);
    const body = center ? value.slice(center[0].length).trim() : value;
    const tokens = body ? body.split(/\s+/) : [];
    const tiles = [center?.[1] ?? "18", ...tokens].map(token => token.toLowerCase()
        .replace(/^0+(?=\d)/, "").replace(/^((?:8[3-9]|9[01]|119|12[0-8])[ab])(?:-?[0-5])$/, "$1"));
    const unknown = tiles.find(tile => !["0", "-1"].includes(tile) &&
        !/^(?:119|12[0-8])[ab]?$/.test(tile) && !Object.hasOwn(mapTilePlanets, tile));
    if (unknown) throw new Error("Unknown map tile: " + unknown);
    if (!tokens.length) throw new Error("Paste a TTS map string with system tiles.");
    return tiles;
}

function gameMapPlanets()
{
    if (!gameMapTiles) return null;
    const planets = new Set(laterMapPlanets);
    const tiles = [...gameMapTiles];
    if (tiles.includes("0") || tiles.includes("-1")) {
        for (let seat = 0; seat < gSetupNbPlayer; seat++) {
            const faction = getPlayerFaction(seat, FACTION_SHORTNAME);
            tiles.push(...(factionMapHomes[faction] ?? []));
        }
    }
    if (tiles.includes("96a") || tiles.includes("96")) tiles.push("96b");
    for (const tile of tiles) {
        for (const planet of mapTilePlanets[tile] ?? []) planets.add(planet);
    }
    return planets;
}

function setGameMap(value)
{
    const tiles = value ? parseGameMap(value) : null;
    gameMapString = value;
    gameMapTiles = tiles;
    filterSelection("all");
    for (const form of document.querySelectorAll(".clGameMapForm")) {
        form.elements.map.value = value;
        form.elements.message.value = value ? "Map filter applied." : "";
    }
}

function submitGameMap(event)
{
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const previous = gameMapString;
    const value = fields.map.value.trim();
    try {
        setGameMap(value);
    } catch (error) {
        fields.message.value = error.message;
        return;
    }
    if (gActivePhase >= PHASE_GALAXY && !fctSaveGame()) {
        setGameMap(previous);
        fields.map.value = value;
        fields.message.value = "The map could not be saved.";
        return;
    }
    fields.message.value = value ? "Map filter applied." : "Map filter cleared.";
}
