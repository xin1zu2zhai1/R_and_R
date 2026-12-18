const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const defaultHtml = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');

// Run the actual game script with a minimal DOM, deterministic RNG and fake clock.
function createGame(seed, html = defaultHtml) {
    // Execute the same ordered scripts referenced by the HTML. Older standalone
    // HTML files remain supported for the historical balance comparisons.
    const scripts = [...html.matchAll(/<script(?:\s+src="([^"]+)")?>([\s\S]*?)<\/script>/g)];
    if (!scripts.length) throw Error('No game scripts in HTML');
    const elements = new Map();
    const createElement = () => {
        const handlers = new Map();
        const classes = new Set();
        return {
            style: {}, children: [], disabled: false,
            classList: {
                add(...names) { names.forEach(name => classes.add(name)); },
                remove(...names) { names.forEach(name => classes.delete(name)); },
                contains(name) { return classes.has(name); }
            },
            addEventListener(type, fn) { handlers.set(type, fn); },
            appendChild(child) { this.children.push(child); },
            querySelector() { return null; },
            click() { if (!this.disabled) handlers.get('click')?.(); },
            set innerHTML(value) { this.html = value; this.children = []; },
            get innerHTML() { return this.html; }
        };
    };
    const documentHandlers = new Map();
    const document = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, createElement());
            return elements.get(id);
        },
        createElement,
        addEventListener(type, fn) { documentHandlers.set(type, fn); }
    };
    const math = Object.create(Math);
    math.random = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 2 ** 32;
    };

    let now = 0;
    let timerId = 0;
    const timers = new Map();
    const clock = {
        advance(ms) {
            const target = now + ms;
            while (true) {
                const next = [...timers].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
                if (!next || next[1].at > target) break;
                const [id, event] = next;
                now = event.at;
                timers.delete(id);
                event.callback();
            }
            now = target;
        },
        pending() { return timers.size; }
    };
    const stored = new Map();
    const storage = {
        getItem(key) { return stored.get(key) ?? null; },
        setItem(key, value) { stored.set(key, String(value)); },
        removeItem(key) { stored.delete(key); }
    };
    const context = vm.createContext({
        document, Math: math, window: { localStorage: storage, confirm: () => true }, // No Web Audio in the test DOM.
        setTimeout(callback, delay) {
            const id = ++timerId;
            timers.set(id, { at: now + delay, callback });
            return id;
        },
        clearTimeout(id) { timers.delete(id); }
    });
    for (const [, src, inline] of scripts) {
        vm.runInContext(src ? readFileSync(join(__dirname, '..', src), 'utf8') : inline,
            context, { filename: src || 'index.html' });
    }
    return {
        context, document, clock, storage,
        resetRandom(nextSeed) { seed = nextSeed >>> 0; },
        state: vm.runInContext('gameState', context),
        run: code => vm.runInContext(code, context),
        keydown(key, repeat = false) {
            documentHandlers.get('keydown')({ key, repeat, preventDefault() {} });
        },
        click(id) { document.getElementById(id).click(); }
    };
}

const key = ({ x, y }) => `${x},${y}`;

// Independent four-direction BFS: stricter than the game's eight-direction BFS.
function findPath(grid, start, end, blocked = new Set()) {
    const queue = [[start]];
    const seen = new Set([key(start)]);
    for (let i = 0; i < queue.length; i++) {
        const path = queue[i];
        const current = path.at(-1);
        if (key(current) === key(end)) return path;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const next = { x: current.x + dx, y: current.y + dy };
            if (!grid[next.y]?.[next.x] || grid[next.y][next.x] === 'wall' ||
                blocked.has(key(next)) || seen.has(key(next))) continue;
            seen.add(key(next));
            queue.push([...path, next]);
        }
    }
    return null;
}

module.exports = { createGame, key, findPath };
