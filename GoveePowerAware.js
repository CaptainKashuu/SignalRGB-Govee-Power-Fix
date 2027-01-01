// Independent test integration for SignalRGB and the Govee H6004 / H619Z.
// H6004: uniform LAN color. H619Z: the stock-style DreamView/Razer frame format.
// No account or API key required.
// No explicit power-on command is ever sent.

const MODELS = {
    H6004: { label: "Govee H6004 (Power Aware)", pixels: 20, sample: 10, kind: "Bulb" },
    H619Z: { label: "Govee H619Z (Power Aware)", pixels: 12, sample: 6, kind: "Strip" }
};
const TAG = "[Govee PA 0.6]";
const STRIP_POLL_MS = 150;
// SignalRGB may propagate LAN replies to the renderer about once per second.
const STRIP_FRESH_MS = 2000;
// A short stale interval pauses frames, but does not re-enter DreamView.
// A longer outage may mean the strip has rebooted or changed modes.
const STRIP_REARM_MS = 5000;
const STRIP_FRAME_MS = 33;
const STRIP_KEEPALIVE_MS = 250;
const STRIP_READY_MS = 30;

function supported(sku) {
    return Object.prototype.hasOwnProperty.call(MODELS, sku);
}
const POLL_MS = 500;
const FRESH_MS = 1000;
const DISCOVERY_MS = 15000;

export function Name() { return "Govee H6004 Power Aware"; }
export function Version() { return "0.6.0"; }
export function Type() { return "network"; }
export function Publisher() { return "Independent test integration"; }
export function Size() { return [20, 1]; }
export function DefaultPosition() { return [50, 50]; }
export function DefaultScale() { return 8; }
export function SubdeviceController() { return false; }

let lastPoll = -Infinity;
let handledStatus = 0;
let modeSeen = null;
let requestedColor = null;
let attempts = 0;
let lastSend = -Infinity;
let lastDiagnostic = -Infinity;
let started = 0;
let warned = false;
let profile = null;

// Strip renderer only. The H6004 retains its existing power gate.
let streamActive = false;
let streamReadyAt = 0;
let streamLastFrame = null;
let streamLastWrite = -Infinity;
let streamLastLog = -Infinity;

function report(message) {
    device.log("[" + (profile ? controller.sku : "Govee") + " PA 0.6] " + message);
}

function normalizeRgb(values) {
    return [values[0], values[1], values[2]].map(value => Math.max(0, Math.min(255, Math.round(Number(value)))));
}

function rgbKey(values) {
    return values.length === 3 && values.every(Number.isFinite) ? values.join(",") : null;
}

function transmit(command, data) {
    return udp.send(controller.ip, 4003, { msg: { cmd: command, data: data } });
}

export function Initialize() {
    profile = supported(controller.sku) ? MODELS[controller.sku] : null;
    if (!profile) return;
    device.addFeature("udp");
    device.setName(profile.label);
    if (controller.sku === "H619Z") device.addFeature("base64");
    // The bulb samples its center. The strip samples all twelve segments.
    const names = [];
    const positions = [];
    for (let x = 0; x < profile.pixels; x++) {
        names.push(profile.kind + " pixel " + (x + 1));
        positions.push([x, 0]);
    }
    device.setSize([profile.pixels, 1]);
    device.setControllableLeds(names, positions);
    lastPoll = -Infinity;
    handledStatus = 0;
    modeSeen = null;
    requestedColor = null;
    attempts = 0;
    lastSend = -Infinity;
    lastDiagnostic = -Infinity;
    started = Date.now();
    warned = false;
    streamActive = false;
    streamReadyAt = 0;
    streamLastFrame = null;
    streamLastWrite = -Infinity;
    streamLastLog = -Infinity;
    report("Active; waiting for LAN power status." +
        (controller.sku === "H619Z" ? " 12-segment stream, max 30 fps." : ""));
}

// Uses the existing H619Z DreamView packet format from the stock plugin:
// header, all 12 RGB triples, XOR checksum, Base64 in the razer LAN command.
function transmitStripFrame(colors) {
    const packet = [0xBB, 0x00, 0x20, 0xB0, 0x01, profile.pixels].concat(colors);
    let checksum = 0;
    for (const byte of packet) checksum ^= byte;
    packet.push(checksum);
    return udp.send(controller.ip, 4003, JSON.stringify({
        msg: { cmd: "razer", data: { pt: base64.Encode(packet) } }
    }));
}

function freshStripOn(now) {
    const stamp = Number(controller.statusAt || 0);
    return stamp > 0 && stamp >= started && now >= stamp &&
        now - stamp <= STRIP_FRESH_MS && controller.power === 1;
}

function renderStrip(now) {
    const stamp = Number(controller.statusAt || 0);
    const validStamp = stamp > 0 && stamp >= started && now >= stamp;
    const confirmedOff = validStamp && controller.power === 0;
    const allowed = freshStripOn(now);

    if (!allowed) {
        const pausedMode = confirmedOff ? 0 : -1;
        if (modeSeen !== pausedMode) {
            modeSeen = pausedMode;
            report(confirmedOff ? "OFF: stream paused." : "Power unknown/stale: frames paused.");
        }
        // A genuinely OFF strip or changed/missing device identity invalidates the mode.
        // For a brief stale-ON interval, stop sending every frame but keep mode ownership:
        // another ON reply should not cause a potentially visible DreamView mode reset.
        const briefStaleOn = validStamp && controller.power === 1 &&
            now - stamp < STRIP_REARM_MS;
        if (!briefStaleOn) streamActive = false;
        streamLastFrame = null;
        streamLastWrite = -Infinity;
    } else {
        if (modeSeen !== 1) {
            modeSeen = 1;
            report(streamActive ? "ON: segmented stream resumed without mode reset." : "ON: segmented stream allowed.");
        }
        if (!streamActive) {
            // Only enter streaming mode after a fresh confirmed ON reply.
            // No power-on command is sent.
            transmit("razer", { pt: "uwABsQEK" });
            streamActive = true;
            streamReadyAt = now + STRIP_READY_MS;
            streamLastFrame = null;
            report("DreamView stream mode requested.");
        }
        if (now >= streamReadyAt && now - streamLastWrite >= STRIP_FRAME_MS) {
            const colors = [];
            for (let x = 0; x < profile.pixels; x++) {
                colors.push(...normalizeRgb(device.color(x, 0)));
            }
            if (colors.every(Number.isFinite)) {
                const key = colors.join(",");
                if (key !== streamLastFrame || now - streamLastWrite >= STRIP_KEEPALIVE_MS) {
                    const result = transmitStripFrame(colors);
                    streamLastFrame = key;
                    streamLastWrite = now;
                    if (now - streamLastLog >= 5000) {
                        streamLastLog = now;
                        report("Stream frame: " + profile.pixels + " segments; send result: " + String(result));
                    }
                }
            }
        }
    }

    if (now - lastPoll >= STRIP_POLL_MS) {
        lastPoll = now;
        transmit("devStatus", {});
    }
}

export function Render() {
    if (!profile) return;
    const now = Date.now();
    if (controller.sku === "H619Z") {
        renderStrip(now);
        device.pause(10);
        return;
    }
    const stamp = Number(controller.statusAt || 0);
    const power = controller.power;
    const fresh = stamp > handledStatus && stamp >= started &&
        now >= stamp && now - stamp <= FRESH_MS;

    // Consume each new status once. Unknown, stale, and off states never write.
    if (fresh && (power === 0 || power === 1)) {
        handledStatus = stamp;
        if (modeSeen !== power) {
            report(power === 1 ? "ON: sync allowed." : "OFF: sync paused.");
            modeSeen = power;
            requestedColor = null;
            attempts = 0;
            lastSend = -Infinity;
        }
        if (power === 1) {
            const sample = device.color(profile.sample, 0);
            const rgb = normalizeRgb(sample);
            const desired = rgbKey(rgb);
            const observed = controller.reportedRgb;
            const temperature = Number(controller.reportedTemperature);
            const changed = desired !== requestedColor;
            if (changed) {
                requestedColor = desired;
                attempts = 0;
                lastSend = -Infinity;
            }
            if (changed || now - lastDiagnostic >= 5000) {
                lastDiagnostic = now;
                report("Canvas RGB: " + (desired || "invalid") +
                    " | " + profile.kind + " RGB: " + (observed || "unknown") +
                    " | CT: " + temperature);
            }
            const alreadyMatches = observed === desired && temperature === 0;
            // At most three writes per requested color, with a 1.5s retry
            // spacing. Every write still needs a new confirmed ON status.
            // Once the device confirms the color, stop retrying.
            if (desired !== null && !alreadyMatches && attempts < 3 &&
                now - lastSend >= 1500) {
                const result = transmit("colorwc", {
                    color: { r: rgb[0], g: rgb[1], b: rgb[2] },
                    colorTemInKelvin: 0
                });
                attempts++;
                lastSend = now;
                report("colorwc " + desired + " attempt " + attempts +
                    "; send result: " + String(result));
            } else if (alreadyMatches && attempts > 0 && attempts <= 3) {
                attempts = 4;
                report(profile.kind + " confirmed RGB " + desired);
            }
        }
    }

    if (now - lastPoll >= POLL_MS) {
        lastPoll = now;
        transmit("devStatus", {});
    }
    if (!warned && !handledStatus && now - started > 5000) {
        warned = true;
        report("No fresh status reached renderer; color output remains paused.");
    }
    device.pause(10);
}

export function Shutdown() {
    // Release strip streaming mode only if the light is still confirmed ON.
    // Never send a mode or color command to an OFF or unknown light.
    if (profile && controller.sku === "H619Z" && streamActive && freshStripOn(Date.now())) {
        transmit("razer", { pt: "uwABsQAL" });
    }
    streamActive = false;
    if (profile) report("Stopped; no power command sent.");
}

// SignalRGB's network service listens on the Govee reply port.
// Scanner messages identify supported bulbs; power replies update their
// associated controller records. Match by sender identity, never by guess.
function findRecord(event) {
    const direct = event.id ? service.getController(event.id) : null;
    if (direct) return direct.obj || direct;
    const knownAddresses = [
        event.ip, event.address, event.host, event.remoteAddress, event.id
    ].filter(value => typeof value === "string" && value.length);
    for (const entry of service.controllers) {
        const record = entry.obj || entry;
        if (knownAddresses.includes(record.ip) || knownAddresses.includes(record.id)) {
            return record;
        }
    }
    return null;
}

function newRecord(event, data) {
    return {
        id: event.id,
        port: event.port,
        device: data.device,
        ip: data.ip,
        sku: data.sku,
        name: MODELS[data.sku].label,
        announced: false,
        power: -1,
        statusAt: 0,
        reportedRgb: "",
        reportedTemperature: -1
    };
}

export function DiscoveryService() {
    this.UdpBroadcastAddress = "239.255.255.250";
    this.UdpBroadcastPort = 4001;
    this.UdpListenPort = 4002;
    let nextScan = 0;
    let unmatchedLogged = false;

    this.Initialize = function() {
        service.log(TAG + " discovery ready; searching for H6004 and H619Z.");
    };

    this.Update = function() {
        const now = Date.now();
        if (now >= nextScan) {
            nextScan = now + DISCOVERY_MS;
            service.broadcast(JSON.stringify({
                msg: { cmd: "scan", data: { account_topic: "reserve" } }
            }));
        }
        for (const entry of service.controllers) {
            const record = entry.obj || entry;
            if (supported(record.sku) && !record.announced) {
                record.announced = true;
                service.updateController(record);
                service.announceController(record);
            }
        }
    };

    this.Discovered = function(event) {
        let message;
        try {
            message = JSON.parse(event.response).msg;
        } catch (_) {
            return;
        }
        if (!message || !message.data) return;
        const data = message.data;

        if (message.cmd === "scan") {
            if (!supported(data.sku) || typeof data.ip !== "string" || !event.id) return;
            const record = findRecord(event);
            if (!record) {
                service.addController(newRecord(event, data));
                service.log(TAG + " " + data.sku + " discovered.");
            } else if (record.ip !== data.ip) {
                record.ip = data.ip;
                record.statusAt = 0;
                record.power = -1;
                service.updateController(record);
            }
            return;
        }

        if (message.cmd !== "devStatus" && message.cmd !== "status") return;
        if (data.onOff !== 0 && data.onOff !== 1) return;
        const record = findRecord(event);
        if (!record || !supported(record.sku)) {
            if (!unmatchedLogged) {
                unmatchedLogged = true;
                service.log(TAG + " received a status response without a matched supported sender.");
            }
            return;
        }
        if (record.power !== data.onOff) {
            service.log(TAG + " " + record.sku + " LAN returned " + (data.onOff === 1 ? "ON" : "OFF"));
        }
        record.power = data.onOff;
        record.statusAt = Date.now();
        record.reportedRgb = data.color ?
            rgbKey(normalizeRgb([data.color.r, data.color.g, data.color.b])) || "" : "";
        record.reportedTemperature = Number(data.colorTemInKelvin === undefined ? -1 : data.colorTemInKelvin);
        service.updateController(record);
    };
    this.Removal = function() {};
    this.Shutdown = function() {};
}
