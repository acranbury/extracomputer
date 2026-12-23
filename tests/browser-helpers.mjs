import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export {waitFor, connect, choose, enter};

async function waitFor(check, description) {
    for (let attempt = 0; attempt < 100; attempt++) {
        const value = await check();
        if (value) return value;
        await delay(50);
    }
    assert.fail('Timed out waiting for ' + description);
}

async function connect(target) {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = reject;
    });
    let id = 0;
    const pending = new Map();
    const events = new Map();
    const errors = [];
    socket.onmessage = ({data}) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') {
            errors.push(message.params.exceptionDetails.text);
        }
        if (events.has(message.method)) {
            events.get(message.method)(message.params);
            events.delete(message.method);
        }
        const request = pending.get(message.id);
        if (!request) return;
        pending.delete(message.id);
        if (message.error) request.reject(new Error(message.error.message));
        else request.resolve(message.result);
    };
    function send(method, params = {}) {
        return new Promise((resolve, reject) => {
            pending.set(++id, {resolve, reject});
            socket.send(JSON.stringify({id, method, params}));
        });
    }
    async function run(expression) {
        const {result, exceptionDetails} = await send('Runtime.evaluate', {expression, returnByValue: true, userGesture: true});
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
    }
    const nextEvent = method => new Promise(resolve => events.set(method, resolve));
    return {run, send, nextEvent, errors, close: () => socket.close()};
}

function choose(selector, text) {
    return `{
        const select = document.querySelector(${JSON.stringify(selector)});
        const option = [...select.options].find(option => option.textContent === ${JSON.stringify(text)});
        if (!option) throw new Error('Option missing: ' + ${JSON.stringify(text)});
        select.value = option.value;
        select.dispatchEvent(new Event('change', {bubbles: true}));
    }`;
}

function enter(selector, value) {
    return `{
        const input = document.querySelector(${JSON.stringify(selector)});
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event('input', {bubbles: true}));
    }`;
}
