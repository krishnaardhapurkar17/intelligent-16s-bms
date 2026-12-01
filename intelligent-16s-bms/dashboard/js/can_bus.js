
/**
 * INTELLIGENT 16S BMS
 * CAN Communication Monitor
 *
 * PASSIVE CAN MONITOR.
 *
 * NO SYNTHETIC CAN FRAMES.
 * NO SIMULATED BUS LOAD.
 * NO ASSUMED NODE AVAILABILITY.
 * NO FABRICATED CAN DECODING.
 *
 * Data source:
 *   - Actual CAN frames received from an external
 *     hardware interface or backend adapter.
 *
 * Network:
 *   - Classic CAN
 *   - Nominal configured bitrate: 500 kbit/s
 *
 * CAN predictions and monitoring do not control
 * physical BMS protection hardware.
 */

class BMSCANBusMonitor {

    constructor(engine, options = {}) {

        this.engine = engine || null;

        // Configured design bitrate, not a measured value.
        this.baudRate = options.baudRate || 500000;

        // Actual bus load is unavailable until supplied
        // by the hardware interface.
        this.busLoadPercent = null;

        // Bus state must be reported by the real interface.
        this.busStatus = "UNKNOWN";

        this.history = [];
        this.maxHistory = options.maxHistory || 500;

        this.filterId = "ALL";
        this.paused = false;

        this.totalReceivedFrames = 0;
        this.rejectedFrames = 0;

        this.lastFrameTimestamp = null;
        this.lastError = null;

        // Message identifiers and names are protocol
        // metadata from the existing project definition.
        // They do not imply that traffic is being received.

        this.messageDefinitions = {
            0x100: "BMS_Pack_Summary",
            0x101: "BMS_Cell_Voltages_1_4",
            0x102: "BMS_Cell_Voltages_5_8",
            0x103: "BMS_Cell_Voltages_9_12",
            0x104: "BMS_Cell_Voltages_13_16",
            0x105: "BMS_Temperatures",
            0x106: "BMS_Power_Limits_SOP",
            0x107: "BMS_BDU_Contactors",
            0x108: "BMS_Diagnostics_DTC",
            0x180: "VCU_Heartbeat_Rx"
        };

        // Node states begin UNKNOWN.
        // A node becomes ONLINE only after an actual
        // received frame explicitly identifies that sender.

        this.nodes = [
            {
                id: "NODE_CMU",
                name: "CMU",
                type: "Sensor Node",
                status: "UNKNOWN",
                rxCount: 0,
                lastSeen: null
            },
            {
                id: "NODE_PMU",
                name: "PMU",
                type: "Measurement",
                status: "UNKNOWN",
                rxCount: 0,
                lastSeen: null
            },
            {
                id: "NODE_BMU",
                name: "BMU",
                type: "Supervisory Master",
                status: "UNKNOWN",
                rxCount: 0,
                lastSeen: null
            },
            {
                id: "NODE_BDU",
                name: "BDU",
                type: "Actuator Node",
                status: "UNKNOWN",
                rxCount: 0,
                lastSeen: null
            },
            {
                id: "NODE_VCU",
                name: "VCU",
                type: "Vehicle Controller",
                status: "UNKNOWN",
                rxCount: 0,
                lastSeen: null
            }
        ];
    }

    // ======================================================
    // FRAME IDENTIFIER NORMALIZATION
    // ======================================================

    _normalizeId(id) {

        let numericId;

        if (typeof id === "number") {

            numericId = id;

        } else if (typeof id === "string") {

            const value = id.trim();

            if (/^0x[0-9a-f]+$/i.test(value)) {
                numericId = Number.parseInt(value, 16);
            } else if (/^\d+$/.test(value)) {
                numericId = Number(value);
            } else {
                throw new Error("Invalid CAN identifier.");
            }

        } else {

            throw new TypeError(
                "CAN identifier must be a number or string."
            );
        }

        if (
            !Number.isInteger(numericId) ||
            numericId < 0 ||
            numericId > 0x1FFFFFFF
        ) {
            throw new Error("CAN identifier is out of range.");
        }

        const extended = numericId > 0x7FF;

        return {
            numeric: numericId,
            extended,
            hex: "0x" + numericId
                .toString(16)
                .toUpperCase()
                .padStart(extended ? 8 : 3, "0")
        };
    }

    // ======================================================
    // PAYLOAD VALIDATION
    // ======================================================

    _normalizePayload(data) {

        if (
            !Array.isArray(data) &&
            !(data instanceof Uint8Array)
        ) {
            throw new TypeError(
                "CAN frame data must be a byte array."
            );
        }

        const payload = Array.from(data);

        if (payload.length > 8) {
            throw new Error(
                "Classic CAN payload cannot exceed 8 bytes."
            );
        }

        for (const byte of payload) {

            if (
                !Number.isInteger(byte) ||
                byte < 0 ||
                byte > 255
            ) {
                throw new Error(
                    "CAN payload contains an invalid byte."
                );
            }
        }

        return payload;
    }

    // ======================================================
    // HEX REPRESENTATION
    // ======================================================

    _toHex(bytes) {

        return bytes
            .map(byte =>
                byte.toString(16)
                    .padStart(2, "0")
                    .toUpperCase()
            )
            .join(" ");
    }

    // ======================================================
    // RECEIVE ACTUAL CAN FRAME
    // ======================================================

    ingestFrame(frame) {

        try {

            if (
                !frame ||
                typeof frame !== "object" ||
                Array.isArray(frame)
            ) {
                throw new TypeError(
                    "A valid CAN frame object is required."
                );
            }

            if (this.paused) {
                return {
                    accepted: false,
                    reason: "CAN monitor is paused."
                };
            }

            const identifier =
                this._normalizeId(frame.id);

            const payload =
                this._normalizePayload(
                    frame.data !== undefined
                        ? frame.data
                        : frame.payload
                );

            const dlc =
                frame.dlc === undefined
                    ? payload.length
                    : frame.dlc;

            if (
                !Number.isInteger(dlc) ||
                dlc < 0 ||
                dlc > 8 ||
                dlc !== payload.length
            ) {
                throw new Error(
                    "CAN DLC does not match the payload length."
                );
            }

            const timestamp =
                frame.timestamp
                    ? new Date(frame.timestamp)
                    : new Date();

            if (Number.isNaN(timestamp.getTime())) {
                throw new Error(
                    "Invalid CAN frame timestamp."
                );
            }

            const messageName =
                frame.name ||
                this.messageDefinitions[identifier.numeric] ||
                "UNKNOWN_MESSAGE";

            const sender =
                typeof frame.sender === "string" &&
                frame.sender.trim()
                    ? frame.sender.trim()
                    : "UNKNOWN";

            const record = {

                id: identifier.hex,

                numericId: identifier.numeric,

                extended: identifier.extended,

                name: messageName,

                sender,

                dlc,

                payload,

                hex: this._toHex(payload),

                timestamp: timestamp.toISOString(),

                time_s:
                    typeof frame.time_s === "number" &&
                    Number.isFinite(frame.time_s)
                        ? frame.time_s
                        : null,

                source:
                    typeof frame.source === "string"
                        ? frame.source
                        : "EXTERNAL_CAN_INTERFACE",

                decode:
                    typeof frame.decode === "string"
                        ? frame.decode
                        : "RAW FRAME - DECODING NOT CONFIGURED"
            };

            this.history.unshift(record);

            if (this.history.length > this.maxHistory) {
                this.history.length = this.maxHistory;
            }

            this.totalReceivedFrames++;

            this.lastFrameTimestamp = record.timestamp;

            this.lastError = null;

            // Update node state only when the actual
            // incoming frame explicitly identifies its sender.

            const node = this.nodes.find(
                item => item.id === sender
            );

            if (node) {

                node.status = "ONLINE";
                node.rxCount++;
                node.lastSeen = record.timestamp;
            }

            return {
                accepted: true,
                frame: record
            };

        } catch (error) {

            this.rejectedFrames++;
            this.lastError = error.message;

            console.error(
                "[BMS CAN] Frame rejected:",
                error.message
            );

            return {
                accepted: false,
                reason: error.message
            };
        }
    }

    // ======================================================
    // RECEIVE MULTIPLE ACTUAL CAN FRAMES
    // ======================================================

    ingestFrames(frames) {

        if (!Array.isArray(frames)) {
            throw new TypeError(
                "CAN frames must be supplied as an array."
            );
        }

        return frames.map(frame =>
            this.ingestFrame(frame)
        );
    }

    // ======================================================
    // EXTERNAL BUS STATUS
    // ======================================================

    setBusStatus(status) {

        const allowedStates = [
            "UNKNOWN",
            "OPERATIONAL",
            "ERROR_WARNING",
            "ERROR_PASSIVE",
            "BUS_OFF"
        ];

        if (!allowedStates.includes(status)) {
            throw new Error(
                "Invalid externally reported CAN bus state."
            );
        }

        this.busStatus = status;

        return this.busStatus;
    }

    setBusLoad(loadPercent) {

        if (
            loadPercent !== null &&
            (
                typeof loadPercent !== "number" ||
                !Number.isFinite(loadPercent) ||
                loadPercent < 0 ||
                loadPercent > 100
            )
        ) {
            throw new Error(
                "CAN bus load must be between 0 and 100 percent."
            );
        }

        this.busLoadPercent = loadPercent;

        return this.busLoadPercent;
    }

    // ======================================================
    // EXTERNAL NODE STATUS
    // ======================================================

    setNodeStatus(nodeId, status) {

        const allowedStates = [
            "UNKNOWN",
            "ONLINE",
            "OFFLINE",
            "ERROR"
        ];

        if (!allowedStates.includes(status)) {
            throw new Error(
                "Invalid CAN node status."
            );
        }

        const node = this.nodes.find(
            item => item.id === nodeId
        );

        if (!node) {
            throw new Error(
                `Unknown CAN node: ${nodeId}`
            );
        }

        node.status = status;

        return node;
    }

    // ======================================================
    // COMPATIBILITY METHOD
    // ======================================================

    /**
     * Retained for compatibility with existing dashboard code.
     *
     * It deliberately generates no frames and does not
     * advance simulation time.
     */
    update() {
        return this.getStatus();
    }

    // ======================================================
    // PAUSE / RESUME
    // ======================================================

    setPaused(paused) {

        if (typeof paused !== "boolean") {
            throw new TypeError(
                "Pause state must be boolean."
            );
        }

        this.paused = paused;

        return this.paused;
    }

    // ======================================================
    // MESSAGE FILTERING
    // ======================================================

    getMessages() {

        if (this.filterId === "ALL") {
            return [...this.history];
        }

        const normalized =
            this._normalizeId(this.filterId).hex;

        return this.history.filter(
            message => message.id === normalized
        );
    }

    setFilter(identifier) {

        if (identifier === "ALL") {
            this.filterId = "ALL";
            return;
        }

        this.filterId =
            this._normalizeId(identifier).hex;
    }

    // ======================================================
    // CAN MONITOR STATUS
    // ======================================================

    getStatus() {

        return {

            baudRate: this.baudRate,

            baudRateSource: "CONFIGURED_DESIGN_VALUE",

            busStatus: this.busStatus,

            busLoadPercent: this.busLoadPercent,

            receivedFrames: this.totalReceivedFrames,

            rejectedFrames: this.rejectedFrames,

            historyLength: this.history.length,

            lastFrameTimestamp: this.lastFrameTimestamp,

            paused: this.paused,

            nodes: this.nodes.map(node => ({
                ...node
            })),

            lastError: this.lastError,

            dataSource: "EXTERNAL_CAN_FRAMES",

            syntheticTraffic: false
        };
    }

    // ======================================================
    // CLEAR DISPLAY HISTORY
    // ======================================================

    clear() {

        // Clears the local display history only.
        // Lifetime counters and external bus state remain intact.

        this.history = [];

        return true;
    }
}

// ==========================================================
// EXPORTS
// ==========================================================

if (
    typeof module !== "undefined" &&
    module.exports
) {
    module.exports = {
        BMSCANBusMonitor
    };
}

if (typeof window !== "undefined") {
    window.BMSCANBusMonitor =
        BMSCANBusMonitor;
}
