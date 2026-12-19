'use strict';

function createDraftMap(container, factions, editable = false) {
    container.querySelector('.map-content').append(document.getElementById('map-template').content.cloneNode(true));
    const board = container.querySelector('.map-tiles');
    const title = container.querySelector('.map-system-name');
    const detail = container.querySelector('.map-system-detail');
    const worldList = container.querySelector('.map-world-list');
    const legendaryDetail = container.querySelector('.map-legendary-detail');
    const tooltip = container.querySelector('.map-legendary-tooltip');
    const legendaryTemplate = document.getElementById('legendary-planet-template');
    tooltip.id = container.id + '-legendary-tooltip';
    const editor = container.querySelector('.map-editor');
    const input = editor.querySelector('input');
    const buttons = new Map();
    let selected;
    let seats = [];
    let tooltipTile;
    let hideTimer;

    function worldsFor(id) {
        const lookup = Object.hasOwn(draftMapWorldAliases, id) ? draftMapWorldAliases[id] : id;
        const entries = Object.hasOwn(draftMapWorlds, lookup) ? draftMapWorlds[lookup]
            : (Object.hasOwn(mapTilePlanets, id) ? mapTilePlanets[id].map(name => [name]) : []);
        return entries.map(([name, resources, influence, type]) => ({name, resources, influence, type}));
    }

    function describe(tile) {
        if (tile.seat !== undefined) {
            const seat = seats[tile.seat];
            const faction = factions.get(seat?.faction);
            const ids = factionMapHomes[seat?.faction] ?? [];
            return {
                kind: 'home', name: faction?.name ?? 'Unassigned home system', faction,
                ...describeWorlds(ids),
                caption: ['Seat ' + (tile.seat + 1), seat?.name?.trim()].filter(Boolean).join(' · '),
                color: seat?.color,
            };
        }
        if (!tile.label) return {kind: 'open', name: 'Open position', worlds: [], wormholes: [], caption: ''};
        const [id, rotation = 0] = tile.label.toLowerCase().split('@');
        const {worlds, wormholes, anomalies, legendary} = describeWorlds([id]);
        const lanes = Object.hasOwn(mapHyperlanes, id) ? mapHyperlanes[id] : null;
        const kind = id === '18' || id === '112' ? 'center'
            : lanes ? 'hyperlane' : anomalies.length ? 'anomaly' : worlds.length ? 'system' : 'space';
        const name = worlds.map(world => world.name).join(' · ') || anomalies.join(' · ') ||
            (lanes ? 'Hyperlane' : Object.hasOwn(mapTilePlanets, id) ? 'Empty space' : 'System ' + id.toUpperCase());
        const caption = ['Tile ' + tile.label.split('@')[0], Number(rotation) ? rotation + '°' : '',
            ...wormholes.map(([type]) => type + ' wormhole'), ...(worlds.length ? anomalies : [])]
            .filter(Boolean).join(' · ');
        return {kind, name, worlds, caption, lanes, rotation: Number(rotation), wormholes, legendary};
    }

    function describeWorlds(ids) {
        const worlds = ids.flatMap(worldsFor);
        const abilityId = ids.find(id => Object.hasOwn(legendaryMapPlanets, id));
        const ability = legendaryMapPlanets[abilityId];
        const planet = worlds.find(world => world.name === ability?.name);
        const features = mapSystemFeatures.filter(([, , keys]) => keys.split(' ').some(key => ids.includes(key)));
        return {
            worlds,
            legendary: planet ? {...planet, ...ability} : null,
            wormholes: features.filter(([, symbol]) => symbol),
            anomalies: features.filter(([, symbol]) => !symbol).map(([name]) => name),
        };
    }

    function worldValues({resources, influence}) {
        const values = document.createElement('span');
        values.className = 'map-value-pair';
        for (const [key, value] of [['resources', resources], ['influence', influence]]) {
            const number = document.createElement('span');
            number.className = 'map-' + key;
            number.textContent = value ?? '–';
            values.append(number);
        }
        return values;
    }

    function worldLabel(world) {
        const name = world.name + (world.type === 'station' ? ' (space station)' : '');
        return world.resources === undefined ? name : name + ', resources ' + world.resources + ', influence ' + world.influence;
    }

    function drawWorlds(system) {
        const worlds = document.createElement('span');
        worlds.className = 'map-worlds';
        for (const world of system.worlds) {
            const entry = document.createElement('span');
            entry.className = 'map-world';
            const marker = document.createElement('span');
            marker.className = world.type === 'station' ? 'map-station' : 'map-planet';
            if (world.name === system.legendary?.name) {
                marker.classList.add('legendary-orb');
                marker.style.setProperty('--planet-accent', system.legendary.color);
            }
            entry.title = worldLabel(world);
            entry.append(marker, worldValues(world));
            worlds.append(entry);
        }
        return worlds;
    }

    function drawWormholes(wormholes) {
        const group = document.createElement('span');
        group.className = 'map-wormholes';
        for (const [type, symbol] of wormholes) {
            const portal = document.createElement('span');
            portal.className = 'map-wormhole';
            portal.dataset.type = type.toLowerCase();
            portal.title = type + ' wormhole';
            portal.textContent = symbol;
            group.append(portal);
        }
        return group;
    }

    function drawLanes(lanes, rotation) {
        const shape = document.createElement('span');
        shape.className = 'map-lanes';
        const edges = [[0, -.433], [.375, -.2165], [.375, .2165], [0, .433], [-.375, .2165], [-.375, -.2165]];
        for (const [from, to] of lanes) {
            const turn = rotation / 60;
            const [x, y] = edges[(from + turn) % 6];
            const [endX, endY] = edges[(to + turn) % 6];
            const line = document.createElement('span');
            line.style.left = (50 + x * 100) + '%';
            line.style.top = (50 + y / .866 * 100) + '%';
            line.style.width = Math.hypot(endX - x, endY - y) * 100 + '%';
            line.style.transform = 'rotate(' + Math.atan2(endY - y, endX - x) + 'rad)';
            shape.append(line);
        }
        return shape;
    }

    function draw(button, tile, system) {
        button.dataset.kind = system.kind;
        button.classList.toggle('map-legendary', Boolean(system.legendary));
        button.classList.toggle('map-portal-only', !system.worlds.length && system.wormholes.length > 0);
        button.style.setProperty('--home-color', system.color || '#758399');
        const description = [system.name, system.legendary && 'Legendary planet', system.caption,
            ...system.worlds.map(worldLabel), 'Map position ' + tile.x + ', ' + tile.y]
            .filter(Boolean).join(', ');
        button.setAttribute('aria-label', description);
        button.title = system.legendary ? '' : description;
        const face = document.createElement('span');
        face.className = 'map-face';
        face.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.className = 'map-tile-label';
        if (system.kind === 'home') {
            if (system.faction) {
                const icon = document.createElement('img');
                icon.src = system.faction.icon;
                icon.alt = '';
                face.append(icon);
            }
            label.textContent = 'Seat ' + (tile.seat + 1);
        } else if (system.lanes) {
            face.append(drawLanes(system.lanes, system.rotation));
            label.textContent = tile.label.split('@')[0];
        } else if (system.kind === 'open') {
            label.textContent = '–';
        } else {
            label.textContent = system.kind === 'space' ? '' : system.name;
            const markers = document.createElement('span');
            markers.className = 'map-tile-markers';
            markers.textContent = tile.label.split('@')[0];
            face.append(markers);
        }
        if (system.worlds.length) face.append(drawWorlds(system));
        if (system.wormholes.length) face.append(drawWormholes(system.wormholes));
        face.append(label);
        button.replaceChildren(face);
    }

    function renderLegendaryDetails(target, planet) {
        target.hidden = !planet;
        if (!planet) return;
        const content = legendaryTemplate.content.cloneNode(true);
        content.querySelector('.legendary-orb').style.setProperty('--planet-accent', planet.color);
        content.querySelector('.legendary-name').textContent = planet.name + ' · Legendary';
        content.querySelector('.legendary-values').textContent =
            'Resources ' + planet.resources + ' · Influence ' + planet.influence;
        content.querySelector('.legendary-ability').textContent = planet.ability;
        content.querySelector('.legendary-effect').textContent = planet.effect;
        target.replaceChildren(content);
    }

    function hideTooltip() {
        clearTimeout(hideTimer);
        tooltipTile?.removeAttribute('aria-describedby');
        tooltipTile = null;
        tooltip.hidden = true;
    }

    function showTooltip(button, tile) {
        const planet = describe(tile).legendary;
        if (!planet) return;
        hideTooltip();
        renderLegendaryDetails(tooltip, planet);
        const anchor = button.getBoundingClientRect();
        const inset = 8;
        const width = document.documentElement.clientWidth;
        const height = document.documentElement.clientHeight;
        const left = anchor.left + (anchor.width - tooltip.offsetWidth) / 2;
        const below = anchor.bottom + inset;
        const above = anchor.top - tooltip.offsetHeight - inset;
        const top = below + tooltip.offsetHeight <= height - inset ? below : above;
        tooltip.style.left = Math.max(inset, Math.min(left, width - tooltip.offsetWidth - inset)) + 'px';
        tooltip.style.top = Math.max(inset, top) + 'px';
        button.setAttribute('aria-describedby', tooltip.id);
        tooltipTile = button;
    }

    function scheduleTooltipHide() {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
            if (!tooltipTile?.matches(':hover, :focus-visible') && !tooltip.matches(':hover')) hideTooltip();
        }, 180);
    }

    tooltip.addEventListener('pointerleave', scheduleTooltipHide);
    container.addEventListener('toggle', () => {
        if (!container.open) hideTooltip();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && tooltipTile) hideTooltip();
    });
    window.addEventListener('scroll', hideTooltip, {passive: true});
    window.addEventListener('resize', hideTooltip);

    function describeSelection(system) {
        title.textContent = system.name;
        detail.textContent = [system.caption, ...(system.kind === 'home' ? system.wormholes.map(([type]) => type + ' wormhole') : [])]
            .filter(Boolean).join(' · ');
        detail.hidden = !detail.textContent;
        worldList.hidden = !system.worlds.length;
        worldList.replaceChildren(...system.worlds.map(world => {
            const row = document.createElement('li');
            const name = document.createElement('span');
            name.textContent = world.name + (world.type === 'station' ? ' · Space station' : '');
            row.setAttribute('aria-label', worldLabel(world));
            row.append(name, worldValues(world));
            return row;
        }));
        renderLegendaryDetails(legendaryDetail, system.legendary);
    }

    function select(record) {
        if (!record || (editable && !editor.hidden && !input.reportValidity())) return;
        if (selected) {
            selected.button.tabIndex = -1;
            selected.button.setAttribute('aria-pressed', 'false');
        }
        selected = record;
        selected.button.tabIndex = 0;
        selected.button.setAttribute('aria-pressed', 'true');
        describeSelection(describe(selected.tile));
        editor.hidden = !editable || selected.tile.seat !== undefined;
        input.disabled = editor.hidden;
        input.value = selected.tile.label ?? '';
    }

    input.addEventListener('input', () => {
        if (!input.validity.valid) return;
        const {button, tile} = selected;
        tile.label = input.value;
        const system = describe(tile);
        draw(button, tile, system);
        describeSelection(system);
    });
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            if (input.reportValidity()) selected.button.focus();
        }
    });
    input.addEventListener('invalid', () => { container.open = true; });

    const directions = new Map([
        ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]], ['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]],
    ]);
    board.addEventListener('keydown', event => {
        const direction = directions.get(event.key);
        if (!direction || !selected) return;
        event.preventDefault();
        const {x, y} = selected.tile;
        const [dx, dy] = direction;
        select(buttons.get((x + dx) + ',' + (y + dy)));
        if (input.validity.valid) selected.button.focus();
    });

    function updateSeats(assignments) {
        seats = assignments;
        for (const {tile, button} of buttons.values()) {
            if (tile.seat === undefined) continue;
            const system = describe(tile);
            draw(button, tile, system);
            if (selected?.button === button) describeSelection(system);
        }
    }

    function render(map, assignments) {
        seats = assignments;
        container.hidden = !map?.length;
        buttons.clear();
        selected = null;
        hideTooltip();
        editor.hidden = true;
        input.disabled = true;
        input.value = '';
        board.replaceChildren();
        if (container.hidden) {
            container.open = false;
            return;
        }

        const columns = Math.max(...map.map(tile => Math.abs(tile.x)));
        const rows = Math.max(...map.map(tile => Math.abs(tile.y + tile.x / 2)));
        board.style.setProperty('--map-width', 1 + columns * 1.5);
        board.style.setProperty('--map-height', 1 + rows * 2);
        for (const tile of map) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'map-tile';
            button.tabIndex = -1;
            button.setAttribute('aria-pressed', 'false');
            button.style.setProperty('--x', tile.x);
            button.style.setProperty('--y', tile.y + tile.x / 2);
            draw(button, tile, describe(tile));
            const record = {tile, button};
            buttons.set(tile.x + ',' + tile.y, record);
            button.addEventListener('pointerenter', event => {
                if (event.pointerType !== 'touch') showTooltip(button, tile);
            });
            button.addEventListener('pointerleave', scheduleTooltipHide);
            button.addEventListener('focus', () => {
                if (button.matches(':focus-visible')) showTooltip(button, tile);
            });
            button.addEventListener('blur', scheduleTooltipHide);
            button.addEventListener('click', () => {
                hideTooltip();
                select(record);
            });
            board.append(button);
        }
        select(buttons.get('0,0') ?? buttons.values().next().value);
    }

    return {render, updateSeats};
}
