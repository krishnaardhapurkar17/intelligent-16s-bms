/**
 * Industry-Grade 16S BMS Digital Twin - High-Performance Canvas Charts
 * ====================================================================
 * 
 * Zero-dependency, lightweight, high-refresh-rate Canvas plotting engine
 * optimized for real-time battery electrical and thermal telemetry.
 */

class BMSRealtimeChart {
    constructor(canvasId, options = {}) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext("2d");

        this.title = options.title || "";
        this.yUnit = options.yUnit || "";
        this.series = options.series || [{ key: "value", color: "#3b82f6", label: "Value" }];
        this.maxPoints = options.maxPoints || 120;
        this.yMinAuto = options.yMinAuto !== undefined ? options.yMinAuto : true;
        this.yMaxAuto = options.yMaxAuto !== undefined ? options.yMaxAuto : true;
        this.fixedYMin = options.yMin || 0;
        this.fixedYMax = options.yMax || 100;

        this.data = []; // array of { time: number, [seriesKey]: number }

        this._setupCanvas();
    }

    _setupCanvas() {
        if (!this.canvas) return;
        // High DPI handling
        const dpr = window.devicePixelRatio || 1;
        const rect = this.canvas.getBoundingClientRect();
        this.width = rect.width || this.canvas.width;
        this.height = rect.height || this.canvas.height;

        this.canvas.width = this.width * dpr;
        this.canvas.height = this.height * dpr;
        this.ctx.scale(dpr, dpr);
    }

    pushData(point) {
        this.data.push(point);
        if (this.data.length > this.maxPoints) {
            this.data.shift();
        }
    }

    clear() {
        this.data = [];
        this.render();
    }

    render() {
        if (!this.canvas || !this.ctx) return;
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;

        ctx.clearRect(0, 0, w, h);

        const padLeft = 45;
        const padRight = 15;
        const padTop = 22;
        const padBottom = 22;
        const plotW = w - padLeft - padRight;
        const plotH = h - padTop - padBottom;

        // Determine Y bounds
        let yMin = this.fixedYMin;
        let yMax = this.fixedYMax;

        if (this.yMinAuto || this.yMaxAuto) {
            let allVals = [];
            this.data.forEach(d => {
                this.series.forEach(s => {
                    const v = d[s.key];
                    if (v !== undefined && !isNaN(v)) allVals.push(v);
                });
            });

            if (allVals.length > 0) {
                const dataMin = Math.min(...allVals);
                const dataMax = Math.max(...allVals);
                const margin = (dataMax - dataMin) * 0.1 || 1.0;

                if (this.yMinAuto) yMin = dataMin - margin;
                if (this.yMaxAuto) yMax = dataMax + margin;
            }
        }

        if (yMax <= yMin) yMax = yMin + 1.0;

        // Draw Background & Grid Lines
        ctx.fillStyle = "rgba(15, 23, 42, 0.4)";
        ctx.fillRect(padLeft, padTop, plotW, plotH);

        ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
        ctx.lineWidth = 1;

        // 4 horizontal grid lines
        const gridSteps = 4;
        ctx.font = "10px Inter, monospace, sans-serif";
        ctx.fillStyle = "rgba(148, 163, 184, 0.7)";
        ctx.textAlign = "right";

        for (let i = 0; i <= gridSteps; i++) {
            const y = padTop + (plotH / gridSteps) * i;
            ctx.beginPath();
            ctx.moveTo(padLeft, y);
            ctx.lineTo(padLeft + plotW, y);
            ctx.stroke();

            const val = yMax - (i / gridSteps) * (yMax - yMin);
            ctx.fillText(`${val.toFixed(1)}${this.yUnit}`, padLeft - 6, y + 3);
        }

        // Draw Title & Legend
        ctx.textAlign = "left";
        ctx.fillStyle = "#e2e8f0";
        ctx.font = "bold 11px Inter, sans-serif";
        ctx.fillText(this.title, padLeft, 14);

        let legendX = padLeft + ctx.measureText(this.title).width + 20;
        this.series.forEach(s => {
            ctx.fillStyle = s.color;
            ctx.fillRect(legendX, 6, 8, 8);
            ctx.fillStyle = "#94a3b8";
            ctx.font = "10px Inter, sans-serif";
            ctx.fillText(s.label, legendX + 12, 14);
            legendX += ctx.measureText(s.label).width + 24;
        });

        if (this.data.length < 2) return;

        // Plot Each Series
        this.series.forEach(s => {
            ctx.strokeStyle = s.color;
            ctx.lineWidth = 1.8;
            ctx.beginPath();

            let firstPoint = true;
            for (let i = 0; i < this.data.length; i++) {
                const d = this.data[i];
                const val = d[s.key];
                if (val === undefined || isNaN(val)) continue;

                const x = padLeft + (i / (this.maxPoints - 1)) * plotW;
                const normY = (val - yMin) / (yMax - yMin);
                const y = padTop + plotH - (normY * plotH);

                if (firstPoint) {
                    ctx.moveTo(x, y);
                    firstPoint = false;
                } else {
                    ctx.lineTo(x, y);
                }
            }
            ctx.stroke();

            // Gradient Fill under curve for primary series
            if (s === this.series[0]) {
                const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
                grad.addColorStop(0, s.color + "33"); // 20% opacity
                grad.addColorStop(1, s.color + "00");

                ctx.lineTo(padLeft + ((this.data.length - 1) / (this.maxPoints - 1)) * plotW, padTop + plotH);
                ctx.lineTo(padLeft, padTop + plotH);
                ctx.closePath();
                ctx.fillStyle = grad;
                ctx.fill();
            }
        });
    }
}

// Export for Node and Browser environments
if (typeof module !== "undefined" && module.exports) {
    module.exports = { BMSRealtimeChart };
}
if (typeof window !== "undefined") {
    window.BMSRealtimeChart = BMSRealtimeChart;
}
