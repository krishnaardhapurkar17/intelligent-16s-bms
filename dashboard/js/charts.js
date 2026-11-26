
/**
 * Industry-Grade 16S BMS - Measurement Visualization
 * ===================================================
 *
 * Responsibilities:
 * 1. Plot timestamped measurement data.
 * 2. Preserve missing-data gaps.
 * 3. Avoid duplicate points during UI refreshes.
 * 4. Display an illustrative battery-cell cross-section.
 *
 * IMPORTANT:
 * Charts display supplied data only.
 * The cell chemistry illustration is conceptual, not a
 * physics-based electrochemical simulation.
 */

class BMSRealtimeChart {
    constructor(canvasId, options = {}) {
        this.canvas = document.getElementById(canvasId);

        if (!this.canvas) {
            console.warn(`Chart canvas not found: ${canvasId}`);
            return;
        }

        this.ctx = this.canvas.getContext("2d");

        if (!this.ctx) {
            console.warn(`Unable to initialize chart: ${canvasId}`);
            return;
        }

        this.title = options.title || "";
        this.yUnit = options.yUnit || "";

        this.series = options.series || [
            {
                key: "value",
                color: "#3b82f6",
                label: "Value"
            }
        ];

        this.maxPoints = Number.isInteger(options.maxPoints) &&
            options.maxPoints > 1
            ? options.maxPoints
            : 120;

        this.yMinAuto = options.yMinAuto !== undefined
            ? options.yMinAuto
            : options.yMin === undefined;

        this.yMaxAuto = options.yMaxAuto !== undefined
            ? options.yMaxAuto
            : options.yMax === undefined;

        this.fixedYMin = options.yMin ?? 0;
        this.fixedYMax = options.yMax ?? 100;

        this.data = [];

        this.width = 0;
        this.height = 0;

        this._resizeHandler = () => {
            this._setupCanvas();
            this.render();
        };

        this._setupCanvas();

        window.addEventListener("resize", this._resizeHandler);
    }

    // ---------------------------------------------------------
    // CANVAS INITIALIZATION
    // ---------------------------------------------------------

    _setupCanvas() {
        if (!this.canvas || !this.ctx) return;

        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const rect = this.canvas.getBoundingClientRect();

        this.width = rect.width || this.canvas.clientWidth || 600;
        this.height = rect.height || this.canvas.clientHeight || 240;

        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);

        // Reset the transform instead of accumulating scale.
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // ---------------------------------------------------------
    // MEASUREMENT INPUT
    // ---------------------------------------------------------

    pushData(point) {
        if (!point || typeof point !== "object") {
            return false;
        }

        if (
            typeof point.time !== "number" ||
            !Number.isFinite(point.time)
        ) {
            return false;
        }

        const normalizedPoint = {
            time: point.time
        };

        let hasMeasurement = false;

        for (const series of this.series) {
            const value = point[series.key];

            if (
                typeof value === "number" &&
                Number.isFinite(value)
            ) {
                normalizedPoint[series.key] = value;
                hasMeasurement = true;
            } else {
                normalizedPoint[series.key] = null;
            }
        }

        if (!hasMeasurement) {
            return false;
        }

        const lastPoint = this.data[this.data.length - 1];

        // Replace the last point if this is a refresh of the
        // same measurement timestamp.
        if (lastPoint && point.time === lastPoint.time) {
            this.data[this.data.length - 1] = normalizedPoint;
            return true;
        }

        // Do not silently reorder historical measurements.
        if (lastPoint && point.time < lastPoint.time) {
            return false;
        }

        this.data.push(normalizedPoint);

        if (this.data.length > this.maxPoints) {
            this.data.shift();
        }

        return true;
    }

    clear() {
        this.data = [];
        this.render();
    }

    destroy() {
        if (this._resizeHandler) {
            window.removeEventListener(
                "resize",
                this._resizeHandler
            );
        }

        this.data = [];
    }

    // ---------------------------------------------------------
    // Y-AXIS CALCULATION
    // ---------------------------------------------------------

    _getYBounds() {
        let yMin = this.fixedYMin;
        let yMax = this.fixedYMax;

        const values = [];

        this.data.forEach(point => {
            this.series.forEach(series => {
                const value = point[series.key];

                if (
                    typeof value === "number" &&
                    Number.isFinite(value)
                ) {
                    values.push(value);
                }
            });
        });

        if (values.length > 0) {
            const dataMin = Math.min(...values);
            const dataMax = Math.max(...values);

            const margin =
                (dataMax - dataMin) * 0.1 ||
                Math.max(Math.abs(dataMax) * 0.05, 0.1);

            if (this.yMinAuto) {
                yMin = dataMin - margin;
            }

            if (this.yMaxAuto) {
                yMax = dataMax + margin;
            }
        }

        if (
            !Number.isFinite(yMin) ||
            !Number.isFinite(yMax) ||
            yMax <= yMin
        ) {
            return { min: 0, max: 1 };
        }

        return {
            min: yMin,
            max: yMax
        };
    }

    // ---------------------------------------------------------
    // RENDERING
    // ---------------------------------------------------------

    render() {
        if (!this.canvas || !this.ctx) return;

        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;

        if (w <= 0 || h <= 0) return;

        ctx.clearRect(0, 0, w, h);

        const padLeft = 55;
        const padRight = 15;
        const padTop = 28;
        const padBottom = 25;

        const plotW = w - padLeft - padRight;
        const plotH = h - padTop - padBottom;

        if (plotW <= 0 || plotH <= 0) return;

        const bounds = this._getYBounds();
        const yMin = bounds.min;
        const yMax = bounds.max;

        const firstTime = this.data.length
            ? this.data[0].time
            : 0;

        const lastTime = this.data.length
            ? this.data[this.data.length - 1].time
            : 1;

        const timeRange = lastTime - firstTime;

        // Background.
        ctx.fillStyle = "rgba(15, 23, 42, 0.4)";
        ctx.fillRect(padLeft, padTop, plotW, plotH);

        // Grid.
        ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
        ctx.lineWidth = 1;

        ctx.font = "10px Inter, monospace, sans-serif";
        ctx.fillStyle = "rgba(148, 163, 184, 0.8)";
        ctx.textAlign = "right";

        const gridSteps = 4;

        for (let i = 0; i <= gridSteps; i++) {
            const y = padTop + (plotH / gridSteps) * i;

            ctx.beginPath();
            ctx.moveTo(padLeft, y);
            ctx.lineTo(padLeft + plotW, y);
            ctx.stroke();

            const value =
                yMax - (i / gridSteps) * (yMax - yMin);

            ctx.fillText(
                `${value.toFixed(2)}${this.yUnit}`,
                padLeft - 7,
                y + 3
            );
        }

        // Chart title.
        ctx.textAlign = "left";
        ctx.fillStyle = "#e2e8f0";
        ctx.font = "bold 11px Inter, sans-serif";
        ctx.fillText(this.title, padLeft, 15);

        // Legend.
        let legendX =
            padLeft + ctx.measureText(this.title).width + 20;

        this.series.forEach(series => {
            ctx.fillStyle = series.color;
            ctx.fillRect(legendX, 7, 8, 8);

            ctx.fillStyle = "#94a3b8";
            ctx.font = "10px Inter, sans-serif";
            ctx.fillText(series.label, legendX + 12, 15);

            legendX +=
                ctx.measureText(series.label).width + 30;
        });

        // No measurement data.
        if (this.data.length === 0) {
            ctx.fillStyle = "#94a3b8";
            ctx.font = "12px Inter, sans-serif";
            ctx.textAlign = "center";

            ctx.fillText(
                "Waiting for measurements",
                padLeft + plotW / 2,
                padTop + plotH / 2
            );

            return;
        }

        // Time axis labels.
        ctx.fillStyle = "#94a3b8";
        ctx.font = "9px Inter, sans-serif";
        ctx.textAlign = "center";

        ctx.fillText(
            `${firstTime.toFixed(1)} s`,
            padLeft,
            h - 7
        );

        ctx.fillText(
            `${lastTime.toFixed(1)} s`,
            padLeft + plotW,
            h - 7
        );

        // Draw each measurement series.
        this.series.forEach(series => {
            ctx.strokeStyle = series.color;
            ctx.fillStyle = series.color;
            ctx.lineWidth = 1.8;

            ctx.beginPath();

            let segmentStarted = false;

            this.data.forEach(point => {
                const value = point[series.key];

                // Missing values create a visible gap.
                // Never connect across missing measurements.
                if (
                    typeof value !== "number" ||
                    !Number.isFinite(value)
                ) {
                    segmentStarted = false;
                    return;
                }

                const x = timeRange > 0
                    ? padLeft +
                        ((point.time - firstTime) / timeRange) * plotW
                    : padLeft + plotW / 2;

                const normalizedY =
                    (value - yMin) / (yMax - yMin);

                const y =
                    padTop + plotH -
                    normalizedY * plotH;

                if (!segmentStarted) {
                    ctx.moveTo(x, y);
                    segmentStarted = true;
                } else {
                    ctx.lineTo(x, y);
                }
            });

            ctx.stroke();

            // Draw the latest valid measurement point.
            const latest = [...this.data]
                .reverse()
                .find(point =>
                    typeof point[series.key] === "number" &&
                    Number.isFinite(point[series.key])
                );

            if (latest) {
                const x = timeRange > 0
                    ? padLeft +
                        ((latest.time - firstTime) / timeRange) * plotW
                    : padLeft + plotW / 2;

                const y =
                    padTop + plotH -
                    ((latest[series.key] - yMin) /
                        (yMax - yMin)) * plotH;

                ctx.beginPath();
                ctx.arc(x, y, 3, 0, Math.PI * 2);
                ctx.fill();
            }
        });
    }
}

/**
 * Conceptual Li-Ion Cell Structure Illustration
 * ==============================================
 *
 * This is an educational diagram, not a live electrochemical
 * simulation or a digital twin of internal cell chemistry.
 *
 * No particle motion, lithium plating prediction, or
 * electrochemical behavior is fabricated.
 *
 * Actual available measurements are displayed separately.
 */

class BMSCellChemistryAnimator {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);

        if (!this.canvas) return;

        this.ctx = this.canvas.getContext("2d");

        if (!this.ctx) return;

        this.current_a = null;
        this.temp_c = null;
        this.soc = null;

        this.isKidMode = false;

        this._resizeHandler = () => {
            this._setupCanvas();
            this.render();
        };

        this._setupCanvas();

        window.addEventListener("resize", this._resizeHandler);
    }

    _setupCanvas() {
        if (!this.canvas || !this.ctx) return;

        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const rect = this.canvas.getBoundingClientRect();

        this.width = rect.width || 700;
        this.height = rect.height || 260;

        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);

        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    _valid(value) {
        return typeof value === "number" &&
            Number.isFinite(value);
    }

    _format(value, decimals, suffix) {
        return this._valid(value)
            ? `${value.toFixed(decimals)}${suffix}`
            : "--";
    }

    updateState(telemetry, isKidMode = false) {
        const pack = telemetry?.pack || {};

        this.current_a = this._valid(pack.current_a)
            ? pack.current_a
            : null;

        this.temp_c = this._valid(pack.avgTemp_c)
            ? pack.avgTemp_c
            : null;

        this.soc = this._valid(pack.soc_percent)
            ? pack.soc_percent
            : null;

        this.isKidMode = isKidMode;
    }

    render() {
        if (!this.canvas || !this.ctx) return;

        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;

        if (w <= 0 || h <= 0) return;

        ctx.clearRect(0, 0, w, h);

        // Conceptual illustration background.
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, w, h);

        const electrodeW = w * 0.22;
        const separatorW = w * 0.08;
        const separatorX = (w - separatorW) / 2;

        // Cathode.
        const cathodeGradient =
            ctx.createLinearGradient(0, 0, electrodeW, 0);

        cathodeGradient.addColorStop(0, "#1e1b4b");
        cathodeGradient.addColorStop(1, "#312e81");

        ctx.fillStyle = cathodeGradient;
        ctx.fillRect(0, 0, electrodeW, h);

        ctx.strokeStyle = "#6366f1";
        ctx.lineWidth = 1;

        for (let y = 20; y < h; y += 30) {
            ctx.beginPath();
            ctx.moveTo(10, y);
            ctx.lineTo(electrodeW - 10, y);
            ctx.stroke();
        }

        // Anode.
        const anodeX = w - electrodeW;

        const anodeGradient =
            ctx.createLinearGradient(anodeX, 0, w, 0);

        anodeGradient.addColorStop(0, "#1f2937");
        anodeGradient.addColorStop(1, "#111827");

        ctx.fillStyle = anodeGradient;
        ctx.fillRect(anodeX, 0, electrodeW, h);

        ctx.strokeStyle = "#475569";

        for (let y = 20; y < h; y += 26) {
            ctx.beginPath();
            ctx.moveTo(anodeX + 10, y);
            ctx.lineTo(w - 10, y);
            ctx.stroke();
        }

        // Separator.
        ctx.fillStyle = "rgba(56, 189, 248, 0.12)";
        ctx.fillRect(separatorX, 0, separatorW, h);

        ctx.strokeStyle = "rgba(56, 189, 248, 0.6)";
        ctx.setLineDash([4, 5]);

        ctx.beginPath();
        ctx.moveTo(separatorX, 0);
        ctx.lineTo(separatorX, h);

        ctx.moveTo(separatorX + separatorW, 0);
        ctx.lineTo(separatorX + separatorW, h);

        ctx.stroke();
        ctx.setLineDash([]);

        // Static illustrative separator pores.
        ctx.fillStyle = "rgba(56, 189, 248, 0.4)";

        for (let y = 18; y < h - 35; y += 25) {
            ctx.beginPath();
            ctx.arc(
                separatorX + separatorW / 2,
                y,
                2.5,
                0,
                Math.PI * 2
            );
            ctx.fill();
        }

        // Cathode label.
        ctx.fillStyle = "#c7d2fe";
        ctx.font = "bold 11px system-ui, sans-serif";

        ctx.fillText(
            this.isKidMode
                ? "Cathode (+)"
                : "CATHODE (+) [LiFePO4]",
            12,
            24
        );

        ctx.fillStyle = "#818cf8";
        ctx.font = "10px system-ui, sans-serif";

        ctx.fillText(
            "Olivine crystal structure",
            12,
            42
        );

        // Anode label.
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "bold 11px system-ui, sans-serif";

        ctx.fillText(
            this.isKidMode
                ? "Anode (-)"
                : "ANODE (-) [GRAPHITE]",
            anodeX + 10,
            24
        );

        ctx.fillStyle = "#94a3b8";
        ctx.font = "10px system-ui, sans-serif";

        ctx.fillText(
            "Graphite structure",
            anodeX + 10,
            42
        );

        // Separator label.
        ctx.textAlign = "center";
        ctx.fillStyle = "#7dd3fc";
        ctx.font = "bold 10px system-ui, sans-serif";

        ctx.fillText(
            "SEPARATOR",
            separatorX + separatorW / 2,
            h - 30
        );

        ctx.textAlign = "left";

        // Measurement readout.
        const readoutY = h - 15;

        ctx.fillStyle = "#e2e8f0";
        ctx.font = "10px system-ui, sans-serif";

        ctx.fillText(
            `Current: ${this._format(this.current_a, 2, " A")}`,
            12,
            readoutY
        );

        ctx.fillText(
            `Temperature: ${this._format(this.temp_c, 1, " °C")}`,
            w * 0.34,
            readoutY
        );

        ctx.fillText(
            `SOC: ${this._format(this.soc, 1, "%")}`,
            w * 0.69,
            readoutY
        );

        // Explicitly distinguish the illustration from
        // measured electrochemical behavior.
        ctx.fillStyle = "#fbbf24";
        ctx.font = "9px system-ui, sans-serif";
        ctx.textAlign = "right";

        ctx.fillText(
            "CONCEPTUAL ILLUSTRATION",
            w - 10,
            h - 4
        );

        ctx.textAlign = "left";
    }

    destroy() {
        if (this._resizeHandler) {
            window.removeEventListener(
                "resize",
                this._resizeHandler
            );
        }
    }
}

// ---------------------------------------------------------
// EXPORTS
// ---------------------------------------------------------

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        BMSRealtimeChart,
        BMSCellChemistryAnimator
    };
}

if (typeof window !== "undefined") {
    window.BMSRealtimeChart = BMSRealtimeChart;
    window.BMSCellChemistryAnimator = BMSCellChemistryAnimator;
}
