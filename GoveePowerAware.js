// Independent test integration for SignalRGB and the Govee H6004.
// Uses the documented Govee LAN commands; no account or API key required.
// No explicit power-on command is ever sent.

const MODEL = "H6004";
const TAG = "[H6004 PA 0.2]";
const POLL_MS = 500;
const FRESH_MS = 1000;
const DISCOVERY_MS = 15000;

export function Name() { return "Govee H6004 Power Aware"; }
export function Version() { return "0.2.0"; }
export function Type() { return "network"; }
export function Publisher() { return "Independent test integration"; }
export function Size() { return [1, 1]; }
export function DefaultPosition() { return [50, 50]; }
export function DefaultScale() { return 8; }
export function SubdeviceController() { return false; }

let lastPoll = -Infinity;
let handledStatus = 0;
let modeSeen = null;
let sentColor = null;
let started = 0;
let warned = false;

function report(message) {
    device.log(TAG + " " + message);
}

function normalizeRgb(values) {
    return values.map(value => Math.max(0, Math.min(255, Math.round(Number(value)))));
}

function rgbKey(values) {
    return values.length === 3 && values.every(Number.isFinite) ? values.join(",") : null;
}

function transmit(command, data) {
    udp.send(controller.ip, 4003, { msg: { cmd: command, data: data } });
}

export function Initialize() {
    device.addFeature("udp");
    device.setName("Govee H6004 (Power Aware)");
    device.setSize([1, 1]);
    device.setControllableLeds(["Bulb"], [[0, 0]]);
    lastPoll = -Infinity;
    handledStatus = 0;
    modeSeen = null;
    sentColor = null;
    started = Date.now();
    warned = false;
    report("Active; waiting for LAN power status.");
}

export function Render() {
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
            sentColor = null;
        }
        if (power === 1) {
            const rgb = normalizeRgb(device.color(0, 0));
            const desired = rgbKey(rgb);
            // The returned color also prevents redundant sends after a reload.
            const alreadyMatches = controller.reportedRgb === desired &&
                Number(controller.reportedTemperature) === 0;
            if (desired !== null && desired !== sentColor && !alreadyMatches) {
                transmit("colorwc", {
                    color: { r: rgb[0], g: rgb[1], b: rgb[2] },
                    colorTemInKelvin: 0
                });
                sentColor = desired;
            } else if (alreadyMatches) {
                sentColor = desired;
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
    report("Stopped; no power command sent.");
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
        sku: MODEL,
        name: "Govee H6004 (Power Aware)",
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
        service.log(TAG + " discovery ready; searching for H6004.");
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
            if (record.sku === MODEL && !record.announced) {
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
            if (data.sku !== MODEL || typeof data.ip !== "string" || !event.id) return;
            const record = findRecord(event);
            if (!record) {
                service.addController(newRecord(event, data));
                service.log(TAG + " H6004 discovered.");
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
        if (!record || record.sku !== MODEL) {
            if (!unmatchedLogged) {
                unmatchedLogged = true;
                service.log(TAG + " received a status response without a matched H6004 sender.");
            }
            return;
        }
        if (record.power !== data.onOff) {
            service.log(TAG + " LAN returned " + (data.onOff === 1 ? "ON" : "OFF"));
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
