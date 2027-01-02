// Independent test integration for SignalRGB and the Govee H6004 / H619Z.
// H6004: uniform LAN color. H619Z: the stock-style DreamView/Razer frame format.
// No account or API key required.
// No explicit power-on command is ever sent.

const MODELS = {
    H6004: { label: "Govee H6004 (Power Aware)", pixels: 20, sample: 10, kind: "Bulb" },
    H619Z: { label: "Govee H619Z (Power Aware)", pixels: 12, sample: 6, kind: "Strip" }
};
const TAG = "[Govee PA 0.9]";
// Match the stock strip streaming heartbeat and reduce excessive polling.
// devStatus remains the primary power query; status is a second read-only probe.
const STRIP_POLL_MS = 500;
const STRIP_HEARTBEAT_MS = 1000;
const STRIP_QUERY_GAP_MS = 150;
const STRIP_DIAGNOSTIC_MS = 5000;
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
const BULB_FRAME_MS = 125;
const BULB_RETRY_MS = 1500;
const DISCOVERY_MS = 15000;

export function Name() { return "Govee H6004 Power Aware"; }
export function Version() { return "0.9.0"; }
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
let lastBulbColorSent = null;
let bulbStale = false;
// Snapshot the bulb's own visible color before the first SignalRGB write in
// each ON session. Only the H6004 uses this state.
let bulbRestoreColor = null;
let bulbWroteColor = false;
let bulbBlackLogged = false;
let lastDiagnostic = -Infinity;
let started = 0;
let warned = false;
let profile = null;

// Strip renderer and read-only heartbeat state.
let streamActive = false;
let streamReadyAt = 0;
let streamLastFrame = null;
let streamLastWrite = -Infinity;
let streamLastLog = -Infinity;
let stripLastHeartbeat = -Infinity;
let stripLastWaitLog = -Infinity;

function report(message) {
    device.log("[" + (profile ? controller.sku : "Govee") + " PA 0.9] " + message);
}

function normalizeRgb(values) {
    return [values[0], values[1], values[2]].map(value => Math.max(0, Math.min(255, Math.round(Number(value)))));
}

function rgbKey(values) {
    return values.length === 3 && values.every(Number.isFinite) ? values.join(",") : null;
}

// H6004 can become visually dark while remaining logically ON after a
// colorwc black frame. Keep pure black out of the bulb's LAN color stream.
function visibleBulbColor(rgb, temperature) {
    const ct = Number(temperature);
    const channels = typeof rgb === "string" && rgb.length ? rgb.split(",").map(Number) : [];
    const validRgb = channels.length === 3 &&
        channels.every(value => Number.isInteger(value) && value >= 0 && value <= 255);
    if (Number.isFinite(ct) && ct > 0 && Number.isInteger(ct)) {
        return {
            color: validRgb && channels.some(value => value > 0) ? { r: channels[0], g: channels[1], b: channels[2] } : { r: 255, g: 255, b: 255 },
            colorTemInKelvin: ct
        };
    }
    if (!validRgb || channels.every(value => value === 0)) return null;
    return { color: { r: channels[0], g: channels[1], b: channels[2] }, colorTemInKelvin: 0 };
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
    lastBulbColorSent = null;
    bulbStale = false;
    bulbRestoreColor = null;
    bulbWroteColor = false;
    bulbBlackLogged = false;
    lastDiagnostic = -Infinity;
    started = Date.now();
    warned = false;
    streamActive = false;
    streamReadyAt = 0;
    streamLastFrame = null;
    streamLastWrite = -Infinity;
    streamLastLog = -Infinity;
    stripLastHeartbeat = -Infinity;
    stripLastWaitLog = -Infinity;
    report("Active; waiting for LAN power status." +
        (controller.sku === "H619Z" ? " 12-segment stream, max 30 fps." : " Uniform color, max 8 updates/sec."));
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
    const age = validStamp ? Math.round(now - stamp) + " ms" : "never";

    if (!allowed) {
        const pausedMode = confirmedOff ? 0 : -1;
        if (modeSeen !== pausedMode) {
            modeSeen = pausedMode;
            report(confirmedOff ? "OFF: stream paused." :
                "Power unknown/stale: frames paused (status age " + age + ").");
            stripLastWaitLog = now;
        }
        // A genuinely OFF strip or changed/missing device identity invalidates the mode.
        // For a brief stale-ON interval, stop sending every frame but keep mode ownership:
        // another ON reply should not cause a potentially visible DreamView mode reset.
        const briefStaleOn = validStamp && controller.power === 1 &&
            now - stamp < STRIP_REARM_MS;
        if (!briefStaleOn) streamActive = false;
        streamLastFrame = null;
        streamLastWrite = -Infinity;
        if (!confirmedOff && now - stripLastWaitLog >= STRIP_DIAGNOSTIC_MS) {
            stripLastWaitLog = now;
            report("Waiting for genuine power response; devStatus/status probes continuing; status age " + age + ".");
        }
    } else {
        if (modeSeen !== 1) {
            modeSeen = 1;
            report((streamActive ? "ON: segmented stream resumed without mode reset." : "ON: segmented stream allowed.") +
                " Reply: " + (controller.statusSource || "LAN status") + "; age " + age + ".");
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
                        report("Stream frame: " + profile.pixels + " segments; send result: " + String(result) +
                            "; power reply age " + age + "; source " + (controller.statusSource || "LAN status"));
                    }
                }
            }
        }
    }

    // Two read-only queries, staggered to avoid bursting. The original
    // DreamView sender includes a periodic "status" heartbeat alongside frames.
    // Continue probing after a stale response so streaming can recover.
    // A successful send NEVER counts as a confirmed power reply.
    if (now - lastPoll >= STRIP_POLL_MS &&
        now - stripLastHeartbeat >= STRIP_QUERY_GAP_MS) {
        lastPoll = now;
        transmit("devStatus", {});
    } else if (now - stripLastHeartbeat >= STRIP_HEARTBEAT_MS &&
        now - lastPoll >= STRIP_QUERY_GAP_MS) {
        stripLastHeartbeat = now;
        transmit("status", {});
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
    const validStamp = stamp > 0 && stamp >= started && now >= stamp;
    const newStatus = validStamp && stamp > handledStatus && (power === 0 || power === 1);
    const allowed = validStamp && now - stamp <= FRESH_MS && power === 1;

    // Only a real LAN power transition resets the bulb state. A brief stale
    // status pauses writes, but does not discard the static retry history.
    if (newStatus) {
        handledStatus = stamp;
        if (modeSeen !== power) {
            modeSeen = power;
            requestedColor = null;
            lastBulbColorSent = null;
            bulbRestoreColor = null;
            bulbWroteColor = false;
            bulbBlackLogged = false;
            attempts = 0;
            lastSend = -Infinity;
            report(power === 1 ? "ON: color updates allowed." : "OFF: color updates paused.");
        }
    }
    if (allowed) {
        if (bulbStale) report("Fresh ON status: color updates resumed.");
        bulbStale = false;
        // Sample animation every render, not just when a new status arrives.
        // Keep the original one-second power gate; no color commands are
        // sent when status is OFF, unknown or stale.
        const rgb = normalizeRgb(device.color(profile.sample, 0));
        const desired = rgbKey(rgb);
        const observed = controller.reportedRgb;
        const temperature = Number(controller.reportedTemperature);
        // Capture only a genuine, fresh ON reply before changing the bulb.
        if (!bulbWroteColor && !bulbRestoreColor) {
            bulbRestoreColor = visibleBulbColor(observed, temperature);
        }
        // Never turn a logically ON bulb invisibly black, even if SignalRGB
        // sends a final blackout frame before Shutdown() is called.
        // Treat a black canvas as a hold-last-visible-color instruction.
        if (desired === "0,0,0") {
            if (!bulbBlackLogged) {
                report("Black canvas frame suppressed; preserving visible bulb state.");
                bulbBlackLogged = true;
            }
        } else {
            bulbBlackLogged = false;
        }
        if (desired !== requestedColor) {
            requestedColor = desired;
            attempts = 0;
            // Do not reset lastSend here: enforce pacing across color changes.
        }
        if (now - lastDiagnostic >= 5000) {
            lastDiagnostic = now;
            report("Canvas RGB: " + (desired || "invalid") +
                " | Bulb RGB: " + (observed || "unknown") + " | CT: " + temperature);
        }

        // A status older than the last write cannot confirm the latest color.
        const confirmedMatches = desired !== null && observed === desired &&
            temperature === 0 && stamp > lastSend;
        if (confirmedMatches && attempts > 0 && attempts <= 3) {
            attempts = 4;
            report("Bulb confirmed RGB " + desired);
        }
        const nextFrame = desired !== lastBulbColorSent && !confirmedMatches;
        const retry = desired === lastBulbColorSent && !confirmedMatches &&
            newStatus && stamp > lastSend && now - lastSend >= BULB_RETRY_MS;

        // Send only changed colors at up to 8 updates/sec. For a static color,
        // retry only on a subsequent status, at most three writes in total.
        // All writes remain conditional on a recent affirmative ON response.
        if (desired !== null && desired !== "0,0,0" && attempts < 3 &&
            now - lastSend >= BULB_FRAME_MS && (nextFrame || retry)) {
            const result = transmit("colorwc", {
                color: { r: rgb[0], g: rgb[1], b: rgb[2] },
                colorTemInKelvin: 0
            });
            lastBulbColorSent = desired;
            bulbWroteColor = true;
            attempts++;
            lastSend = now;
            if (retry) report("colorwc retry " + attempts + "; send result: " + String(result));
        }
    } else if (validStamp && power === 1 && !bulbStale) {
        bulbStale = true;
        report("Power status stale: bulb color updates paused.");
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
    // H6004 has no strip-style streaming mode to release. Restore its
    // captured visible scene only after confirming it remains ON.
    if (profile && controller.sku === "H6004" && bulbWroteColor) {
        const now = Date.now();
        const stamp = Number(controller.statusAt || 0);
        const freshOn = stamp > 0 && stamp >= started && now >= stamp &&
            now - stamp <= FRESH_MS && controller.power === 1;
        if (freshOn && bulbRestoreColor) {
            const result = transmit("colorwc", bulbRestoreColor);
            report("Restored pre-SignalRGB bulb color; send result: " + String(result));
        } else {
            report(freshOn ? "No visible pre-SignalRGB color to restore; leaving last visible color." :
                "Bulb power OFF/unknown/stale; no restore command sent.");
        }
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
        reportedTemperature: -1,
        statusSource: "",
        statusReplies: 0
    };
}

export function DiscoveryService() {
    this.UdpBroadcastAddress = "239.255.255.250";
    this.UdpBroadcastPort = 4001;
    this.UdpListenPort = 4002;
    let nextScan = 0;
    let unmatchedLogged = false;
    const stripLastServiceLog = Object.create(null);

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
            if (record.sku === "H619Z" && record.statusAt > 0 &&
                now - record.statusAt > STRIP_FRESH_MS &&
                now - (stripLastServiceLog[record.id] || 0) >= STRIP_DIAGNOSTIC_MS) {
                stripLastServiceLog[record.id] = now;
                service.log(TAG + " H619Z discovery has no fresh power reply; age " +
                    (now - record.statusAt) + " ms; replies " + (record.statusReplies || 0) + ".");
            }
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
        record.statusSource = message.cmd;
        record.statusReplies = (record.statusReplies || 0) + 1;
        if (record.sku === "H619Z" &&
            record.statusAt - (stripLastServiceLog[record.id] || 0) >= STRIP_DIAGNOSTIC_MS) {
            stripLastServiceLog[record.id] = record.statusAt;
            service.log(TAG + " H619Z received power=" + data.onOff +
                "; response=" + message.cmd + "; replies=" + record.statusReplies + ".");
        }
        record.reportedRgb = data.color ?
            rgbKey(normalizeRgb([data.color.r, data.color.g, data.color.b])) || "" : "";
        record.reportedTemperature = Number(data.colorTemInKelvin === undefined ? -1 : data.colorTemInKelvin);
        service.updateController(record);
    };
    this.Removal = function() {};
    this.Shutdown = function() {};
}
