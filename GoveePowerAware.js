// Independent test integration for SignalRGB and the Govee H6004 / H619Z.
// Uses the documented Govee LAN commands; no account or API key required.
// No explicit power-on command is ever sent.

const MODELS = {
    H6004: { label: "Govee H6004 (Power Aware)", pixels: 20, sample: 10, kind: "Bulb" },
    H619Z: { label: "Govee H619Z (Power Aware)", pixels: 12, sample: 6, kind: "Strip" }
};
const TAG = "[Govee PA 0.4]";

function supported(sku) {
    return Object.prototype.hasOwnProperty.call(MODELS, sku);
}
const POLL_MS = 500;
const FRESH_MS = 1000;
const DISCOVERY_MS = 15000;

export function Name() { return "Govee H6004 Power Aware"; }
export function Version() { return "0.4.0"; }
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

function report(message) {
    device.log("[" + (profile ? controller.sku : "Govee") + " PA 0.4] " + message);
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
    // Both devices use one safe uniform LAN color. The center of the
    // virtual footprint is sampled; per-segment streaming is not enabled.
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
    report("Active; waiting for LAN power status.");
}

export function Render() {
    if (!profile) return;
    const now = Date.now();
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
    // Leave the power and color state to Google Home or the Govee app.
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
