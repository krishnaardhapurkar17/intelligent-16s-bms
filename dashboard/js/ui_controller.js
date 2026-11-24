/**
 * Industry-Grade 16S BMS Digital Twin - UI Controller & Subsystem Views
 * ====================================================================
 * 
 * Manages all interactive UI navigation, real-time telemetry rendering,
 * subsystem view models, modals, canvas charts, animations, and exports.
 */

class BMSUIController {
    constructor() {
        this.engine = new BMSSimulationEngine();
        this.aiEstimators = new BMSBatteryAIEstimators();
        this.canMonitor = new BMSCANBusMonitor(this.engine);
        this.scenarios = new BMSExaminationScenarios(this.engine, this);

        this.currentTab = "tab-overview";
        this.selectedCellIndex = 1;
        this.selectedArchBlock = "bmu";
        this.charts = {};

        // Simulation Loop
        this.simInterval = null;
        this.simSpeed = 1.0; // 1x, 2x, 5x
        this.isRunning = true;

        this.init();
    }

    async init() {
        // Load AI Models
        await this.aiEstimators.loadModels();

        // Setup DOM event listeners
        this._setupNavigation();
        this._setupControls();
        this._setupArchitectureInteractions();
        this._setupCharts();
        this._renderInitialViews();

        // Start 10 Hz Real-Time Loop (every 100 ms)
        this.startSimulationLoop();
    }

    startSimulationLoop() {
        if (this.simInterval) clearInterval(this.simInterval);
        this.simInterval = setInterval(() => {
            if (!this.isRunning) return;

            // Step simulation engine
            const telemetry = this.engine.step(0.10);

            // Step CAN monitor
            this.canMonitor.update(telemetry.time_s);

            // Update UI views
            this._updateUI(telemetry);
        }, 100);
    }

    pauseSimulation() {
        this.isRunning = !this.isRunning;
        const btn = document.getElementById("btn-sim-play-pause");
        if (btn) {
            btn.innerHTML = this.isRunning ? `<i class="icon-pause"></i> Pause` : `<i class="icon-play"></i> Resume`;
        }
    }

    /**
     * Tab navigation switching.
     */
    _setupNavigation() {
        const navLinks = document.querySelectorAll(".nav-item");
        navLinks.forEach(link => {
            link.addEventListener("click", (e) => {
                e.preventDefault();
                const targetTab = link.getAttribute("data-tab");
                this.switchTab(targetTab);
            });
        });
    }

    switchTab(tabId) {
        this.currentTab = tabId;

        // Update nav items
        document.querySelectorAll(".nav-item").forEach(item => {
            if (item.getAttribute("data-tab") === tabId) {
                item.classList.add("active");
            } else {
                item.classList.remove("active");
            }
        });

        // Update tab views
        document.querySelectorAll(".tab-pane").forEach(pane => {
            if (pane.id === tabId) {
                pane.classList.add("active");
            } else {
                pane.classList.remove("active");
            }
        });

        // Resize charts if tab has charts
        window.dispatchEvent(new Event("resize"));
    }

    /**
     * Initializes Canvas Charts.
     */
    _setupCharts() {
        // 1. Pack Electrical Chart (Overview tab)
        this.charts.packElectrical = new BMSRealtimeChart("chart-pack-electrical", {
            title: "Pack Terminal Voltage & DC Bus Voltage",
            yUnit: "V",
            series: [
                { key: "packVoltage", color: "#38bdf8", label: "Pack Voltage (V)" },
                { key: "busVoltage", color: "#10b981", label: "DC-Link Bus (V)" }
            ]
        });

        // 2. Pack Current Chart (Overview tab)
        this.charts.packCurrent = new BMSRealtimeChart("chart-pack-current", {
            title: "Pack Current Dynamics (Kelvin Shunt)",
            yUnit: "A",
            series: [
                { key: "current", color: "#f59e0b", label: "Pack Current (A)" }
            ]
        });

        // 3. Cell Voltages Spectrum Chart (Cell Monitoring tab)
        this.charts.cellVoltages = new BMSRealtimeChart("chart-cell-spectrum", {
            title: "Cell Voltage Spread (Min, Avg, Max)",
            yUnit: "V",
            yMin: 2.0,
            yMax: 3.8,
            series: [
                { key: "maxV", color: "#ef4444", label: "Max Cell (V)" },
                { key: "avgV", color: "#38bdf8", label: "Avg Cell (V)" },
                { key: "minV", color: "#34d399", label: "Min Cell (V)" }
            ]
        });

        // 4. Balancing Convergence Chart (Balancing tab)
        this.charts.balancingDelta = new BMSRealtimeChart("chart-balancing-convergence", {
            title: "Cell Voltage Delta (Delta V Convergence)",
            yUnit: "mV",
            yMin: 0,
            yMax: 60,
            series: [
                { key: "deltaMv", color: "#a855f7", label: "Delta V (mV)" }
            ]
        });

        // 5. Dynamic SOP Power Limits Chart (Battery Estimation tab)
        this.charts.sopPower = new BMSRealtimeChart("chart-sop-power", {
            title: "Dynamic State of Power Limits (SOP)",
            yUnit: "kW",
            series: [
                { key: "maxDischKw", color: "#f97316", label: "Max Discharge (kW)" },
                { key: "maxChgKw", color: "#06b6d4", label: "Max Charge (kW)" }
            ]
        });
    }

    /**
     * Connects all interactive buttons & controls.
     */
    _setupControls() {
        // Play / Pause Simulation
        const btnPlay = document.getElementById("btn-sim-play-pause");
        if (btnPlay) btnPlay.addEventListener("click", () => this.pauseSimulation());

        // Reset Simulation
        const btnReset = document.getElementById("btn-sim-reset");
        if (btnReset) btnReset.addEventListener("click", () => {
            this.engine.reset();
            this.canMonitor.clear();
            for (let k in this.charts) this.charts[k].clear();
        });

        // Mode Selector Buttons
        document.querySelectorAll("[data-bms-mode]").forEach(btn => {
            btn.addEventListener("click", () => {
                const mode = btn.getAttribute("data-bms-mode");
                this.engine.setOperatingMode(mode);
            });
        });

        // Emergency Stop Button
        const btnEStop = document.getElementById("btn-emergency-stop");
        if (btnEStop) {
            btnEStop.addEventListener("click", () => {
                this.engine.injectFault("EMERGENCY_STOP");
            });
        }

        // Recovery Request Button
        const btnRecovery = document.getElementById("btn-request-recovery");
        if (btnRecovery) {
            btnRecovery.addEventListener("click", () => {
                this.engine.requestRecovery();
            });
        }

        // Clear All Faults Button
        const btnClearFaults = document.getElementById("btn-clear-all-faults");
        if (btnClearFaults) {
            btnClearFaults.addEventListener("click", () => {
                this.engine.clearAllFaults();
            });
        }

        // Balancing Mode Toggle Buttons
        document.querySelectorAll("[data-balancing-mode]").forEach(btn => {
            btn.addEventListener("click", () => {
                const mode = btn.getAttribute("data-balancing-mode");
                this.engine.balancingMode = mode;
                document.querySelectorAll("[data-balancing-mode]").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
            });
        });

        // Fault Injection Buttons
        document.querySelectorAll("[data-fault-inject]").forEach(btn => {
            btn.addEventListener("click", () => {
                const fault = btn.getAttribute("data-fault-inject");
                const cell = parseInt(btn.getAttribute("data-fault-cell") || "7");
                this.engine.injectFault(fault, { cellIndex: cell });
            });
        });

        // CAN Bus Pause / Clear
        const btnCanPause = document.getElementById("btn-can-pause");
        if (btnCanPause) {
            btnCanPause.addEventListener("click", () => {
                this.canMonitor.paused = !this.canMonitor.paused;
                btnCanPause.textContent = this.canMonitor.paused ? "Resume Traffic" : "Pause Monitor";
            });
        }
        const btnCanClear = document.getElementById("btn-can-clear");
        if (btnCanClear) {
            btnCanClear.addEventListener("click", () => this.canMonitor.clear());
        }

        // CSV Export Button
        const btnExportCsv = document.getElementById("btn-export-csv");
        if (btnExportCsv) {
            btnExportCsv.addEventListener("click", () => this.exportTelemetryCSV());
        }

        // Examination Scenario Start Buttons
        document.querySelectorAll("[data-scenario-start]").forEach(btn => {
            btn.addEventListener("click", () => {
                const sId = btn.getAttribute("data-scenario-start");
                this.runScenario(sId);
            });
        });
        const btnStopScenario = document.getElementById("btn-stop-scenario");
        if (btnStopScenario) {
            btnStopScenario.addEventListener("click", () => {
                this.scenarios.stopScenario();
                document.getElementById("scenario-banner").style.display = "none";
            });
        }
    }

    /**
     * Architecture interactive block clicks.
     */
    _setupArchitectureInteractions() {
        document.querySelectorAll(".arch-block").forEach(block => {
            block.addEventListener("click", () => {
                const blockKey = block.getAttribute("data-arch-block");
                this.openArchitectureModal(blockKey);
            });
        });
    }

    /**
     * Main update routine invoked each simulation tick (100 ms).
     */
    _updateUI(t) {
        // 1. Top Navbar Badges
        this._updateNavbarBadges(t);

        // 2. Main KPI Cards (Overview)
        this._updateKPICards(t);

        // 3. 16-Cell Visual Rack
        this._updateCellRack(t);

        // 4. Contactor & BDU Schematic View
        this._updateBDUView(t);

        // 5. Active Balancing View
        this._updateBalancingView(t);

        // 6. Estimation & AI View
        this._updateEstimationView(t);

        // 7. CAN Communication Monitor Table
        this._updateCANMonitorView(t);

        // 8. Event Timeline Feed
        this._updateTimelineFeed(t);

        // 9. Update Real-Time Charts
        this._updateCharts(t);

        // 10. Update Cell Detail Modal if open
        this._updateCellDetailModal(t);
    }

    _updateNavbarBadges(t) {
        // System State
        const stateEl = document.getElementById("nav-system-state");
        if (stateEl) {
            stateEl.textContent = t.bdu.state;
            stateEl.className = `status-badge state-${t.bdu.state.toLowerCase()}`;
        }

        // Operating Mode
        const modeEl = document.getElementById("nav-operating-mode");
        if (modeEl) {
            modeEl.textContent = t.bdu.operatingMode;
            modeEl.className = `status-badge mode-${t.bdu.operatingMode.toLowerCase()}`;
        }

        // Safety State (SOS)
        const sosEl = document.getElementById("nav-sos-state");
        if (sosEl) {
            sosEl.textContent = `SOS: ${t.sos.state}`;
            sosEl.className = `status-badge sos-${t.sos.state.toLowerCase()}`;
        }

        // Hardware Permit Gate
        const permitEl = document.getElementById("nav-bms-permit");
        if (permitEl) {
            permitEl.textContent = t.bdu.bmsPermit ? "BMS_PERMIT: HIGH" : "BMS_PERMIT: TRIP (LOW)";
            permitEl.className = `status-pill ${t.bdu.bmsPermit ? "pill-green" : "pill-red animate-pulse"}`;
        }
    }

    _updateKPICards(t) {
        const p = t.pack;
        const b = t.bdu;

        this._setText("kpi-pack-voltage", `${p.voltage_v.toFixed(1)} V`);
        this._setText("kpi-pack-current", `${p.current_a.toFixed(1)} A`);
        this._setText("kpi-pack-power", `${(p.power_w / 1000.0).toFixed(2)} kW`);
        this._setText("kpi-soc", `${p.soc_percent.toFixed(1)}%`);
        this._setText("kpi-soh", `${p.soh_percent.toFixed(1)}%`);
        this._setText("kpi-energy", `${(p.energy_wh / 1000.0).toFixed(2)} kWh`);
        this._setText("kpi-rul", `${p.rul_cycles} cycles`);
        this._setText("kpi-cell-avg", `${p.avgCellV.toFixed(3)} V`);
        this._setText("kpi-cell-delta", `${(p.deltaCellV * 1000).toFixed(1)} mV`);
        this._setText("kpi-pack-temp", `${p.maxTemp_c.toFixed(1)} °C`);

        // Update KPI card state indicators
        const socBar = document.getElementById("bar-soc-fill");
        if (socBar) socBar.style.width = `${p.soc_percent}%`;
        const sohBar = document.getElementById("bar-soh-fill");
        if (sohBar) sohBar.style.width = `${p.soh_percent}%`;
    }

    _updateCellRack(t) {
        const container = document.getElementById("cell-rack-container");
        if (!container) return;

        // Render 16 cells if not already built
        if (container.children.length !== 16) {
            container.innerHTML = "";
            for (let i = 1; i <= 16; i++) {
                const cellCard = document.createElement("div");
                cellCard.className = "cell-card";
                cellCard.id = `cell-card-${i}`;
                cellCard.setAttribute("data-cell-index", i);
                cellCard.innerHTML = `
                    <div class="cell-header">
                        <span class="cell-num">CELL ${i}</span>
                        <span class="cell-badge" id="cell-badge-${i}">NOMINAL</span>
                    </div>
                    <div class="cell-voltage-display" id="cell-volt-${i}">3.320 V</div>
                    <div class="cell-bar-track">
                        <div class="cell-bar-fill" id="cell-bar-${i}" style="width: 85%;"></div>
                    </div>
                    <div class="cell-footer">
                        <span class="cell-temp" id="cell-temp-${i}">25.0°C</span>
                        <span class="cell-bal" id="cell-bal-${i}"><i class="icon-balance"></i></span>
                    </div>
                `;
                cellCard.addEventListener("click", () => this.openCellDetailModal(i));
                container.appendChild(cellCard);
            }
        }

        // Update each cell card
        t.cells.forEach(c => {
            const card = document.getElementById(`cell-card-${c.index}`);
            const voltEl = document.getElementById(`cell-volt-${c.index}`);
            const barEl = document.getElementById(`cell-bar-${c.index}`);
            const tempEl = document.getElementById(`cell-temp-${c.index}`);
            const badgeEl = document.getElementById(`cell-badge-${c.index}`);
            const balEl = document.getElementById(`cell-bal-${c.index}`);

            if (isNaN(c.voltage_v)) {
                voltEl.textContent = "DISCONNECT";
                card.className = "cell-card card-fault animate-pulse";
                badgeEl.textContent = "OPEN WIRE";
                badgeEl.className = "cell-badge badge-red";
            } else {
                voltEl.textContent = `${c.voltage_v.toFixed(3)} V`;
                tempEl.textContent = `${c.temperature_c.toFixed(1)}°C`;
                const normSoc = Math.max(0, Math.min(100, c.soc * 100));
                barEl.style.width = `${normSoc}%`;

                if (c.voltage_v >= 3.60) {
                    card.className = "cell-card card-fault";
                    badgeEl.textContent = "OVERVOLT";
                    badgeEl.className = "cell-badge badge-red";
                } else if (c.voltage_v <= 2.00) {
                    card.className = "cell-card card-fault";
                    badgeEl.textContent = "UNDERVOLT";
                    badgeEl.className = "cell-badge badge-red";
                } else if (c.temperature_c >= 65.0) {
                    card.className = "cell-card card-fault";
                    badgeEl.textContent = "OVERTEMP";
                    badgeEl.className = "cell-badge badge-red";
                } else if (c.balancing) {
                    card.className = "cell-card card-balancing";
                    badgeEl.textContent = "BALANCING";
                    badgeEl.className = "cell-badge badge-purple";
                } else {
                    card.className = "cell-card";
                    badgeEl.textContent = "NOMINAL";
                    badgeEl.className = "cell-badge badge-green";
                }

                // Balancing icon active
                if (balEl) {
                    balEl.style.display = c.balancing ? "inline-block" : "none";
                }
            }
        });
    }

    _updateBDUView(t) {
        const b = t.bdu;
        const c = b.contactors;

        // Contactor Visual Elements
        this._setContactorElement("contactor-main-pos", c.mainPositive, c.feedbackPos);
        this._setContactorElement("contactor-main-neg", c.mainNegative, c.feedbackNeg);
        this._setContactorElement("contactor-precharge", c.precharge, c.feedbackPre);

        // Precharge timer & Bus Voltage
        this._setText("bdu-bus-voltage", `${b.busVoltage_v.toFixed(1)} V`);
        this._setText("bdu-delta-v", `${b.deltaV_to_bus.toFixed(2)} V`);
        this._setText("bdu-precharge-elapsed", `${b.prechargeElapsed_s.toFixed(2)} s / 5.0 s`);
        this._setText("bdu-state-label", b.state);

        // Bus Bar Highlighting
        const posBus = document.getElementById("wire-dc-bus-pos");
        const negBus = document.getElementById("wire-dc-bus-neg");
        if (posBus && negBus) {
            const isEnergized = c.mainPositive || c.precharge;
            posBus.style.stroke = isEnergized ? "#10b981" : "#475569";
            negBus.style.stroke = c.mainNegative ? "#10b981" : "#475569";
        }
    }

    _setContactorElement(elemId, coilActive, feedback) {
        const el = document.getElementById(elemId);
        if (!el) return;
        const stateBadge = el.querySelector(".switch-state");
        const contactLine = el.querySelector(".contact-arm");

        if (coilActive) {
            el.classList.add("contactor-closed");
            el.classList.remove("contactor-open");
            if (stateBadge) stateBadge.textContent = "CLOSED";
            if (contactLine) contactLine.style.transform = "rotate(0deg)";
        } else {
            el.classList.add("contactor-open");
            el.classList.remove("contactor-closed");
            if (stateBadge) stateBadge.textContent = "OPEN";
            if (contactLine) contactLine.style.transform = "rotate(-35deg)";
        }
    }

    _updateBalancingView(t) {
        const bal = t.balancing;
        this._setText("bal-active-mode", bal.mode);
        this._setText("bal-status", bal.active ? "BALANCING ACTIVE" : "IDLE");
        this._setText("bal-total-energy", `${bal.totalEnergy_wh.toFixed(3)} Wh`);

        const transferBox = document.getElementById("active-transfer-details");
        if (transferBox) {
            if (bal.active && bal.activeTransfer.sourceCell) {
                transferBox.innerHTML = `
                    <div class="active-transfer-flux animate-pulse">
                        <span class="source-cell">CELL ${bal.activeTransfer.sourceCell} (High)</span>
                        <span class="flux-arrow"> &rarr; [Flyback Transformer] &rarr; </span>
                        <span class="target-cell">CELL ${bal.activeTransfer.targetCell} (Low)</span>
                        <span class="transfer-specs">I: ${bal.activeTransfer.current_a.toFixed(2)} A | P: ${bal.activeTransfer.power_w.toFixed(2)} W | Efficiency: 92%</span>
                    </div>
                `;
            } else {
                transferBox.innerHTML = `<span class="text-slate-400">Balancing Idle - Cell voltages within configured 15 mV start tolerance window.</span>`;
            }
        }
    }

    _updateEstimationView(t) {
        const sop = t.sop;
        this._setText("est-sop-disch-kw", `${(sop.maxDischargePower_w / 1000).toFixed(2)} kW`);
        this._setText("est-sop-chg-kw", `${(sop.maxChargePower_w / 1000).toFixed(2)} kW`);
        this._setText("est-sop-disch-a", `${sop.maxDischargeCurrent_a.toFixed(1)} A`);
        this._setText("est-sop-chg-a", `${sop.maxChargeCurrent_a.toFixed(1)} A`);
        this._setText("est-sop-derate", `${(sop.deratingFactor * 100).toFixed(0)}%`);
        this._setText("est-sop-reason", sop.reason);

        // Streaming SOC update
        const avgV = t.pack.avgCellV;
        const iPack = t.pack.current_a;
        const avgT = t.pack.avgTemp_c;
        const mlSoc = this.aiEstimators.updateStreamingSOC(avgV, iPack, avgT, 0.1);
        this._setText("est-ml-soc", `${mlSoc.soc_percent.toFixed(1)}%`);
        this._setText("est-ml-dvdt", `${(mlSoc.dv_dt * 1000).toFixed(2)} mV/s`);
    }

    _updateCANMonitorView(t) {
        const tbody = document.getElementById("can-messages-tbody");
        if (!tbody) return;

        const messages = this.canMonitor.getMessages().slice(0, 12);
        tbody.innerHTML = messages.map(m => `
            <tr>
                <td class="font-mono text-cyan-400">${m.time_s}s</td>
                <td class="font-mono font-bold text-amber-400">${m.id}</td>
                <td class="text-slate-300">${m.name}</td>
                <td class="text-slate-400 text-xs">${m.sender}</td>
                <td class="font-mono text-emerald-400 text-xs">${m.hex}</td>
                <td class="text-slate-200 text-xs">${m.decode}</td>
            </tr>
        `).join("");

        // CAN Stats
        this._setText("can-stat-busload", `${this.canMonitor.busLoadPercent.toFixed(1)}%`);
        this._setText("can-stat-tx", t.diagnostics.canTx);
        this._setText("can-stat-rx", t.diagnostics.canRx);
        this._setText("can-stat-errors", t.diagnostics.canErrors);
        this._setText("can-stat-status", this.canMonitor.busStatus);
    }

    _updateTimelineFeed(t) {
        const feed = document.getElementById("timeline-feed-container");
        if (!feed) return;

        feed.innerHTML = t.recentEvents.map(e => `
            <div class="timeline-item timeline-${e.severity.toLowerCase()}">
                <span class="timeline-time">${e.time_s.toFixed(1)}s [${e.timestamp}]</span>
                <span class="timeline-badge badge-${e.severity.toLowerCase()}">${e.code}</span>
                <span class="timeline-desc">${e.description}</span>
            </div>
        `).join("");
    }

    _updateCharts(t) {
        const p = t.pack;
        const b = t.bdu;
        const sop = t.sop;

        if (this.charts.packElectrical) {
            this.charts.packElectrical.pushData({
                time: t.time_s,
                packVoltage: p.voltage_v,
                busVoltage: b.busVoltage_v
            });
            this.charts.packElectrical.render();
        }

        if (this.charts.packCurrent) {
            this.charts.packCurrent.pushData({
                time: t.time_s,
                current: p.current_a
            });
            this.charts.packCurrent.render();
        }

        if (this.charts.cellVoltages) {
            this.charts.cellVoltages.pushData({
                time: t.time_s,
                maxV: p.maxCellV,
                avgV: p.avgCellV,
                minV: p.minCellV
            });
            this.charts.cellVoltages.render();
        }

        if (this.charts.balancingDelta) {
            this.charts.balancingDelta.pushData({
                time: t.time_s,
                deltaMv: p.deltaCellV * 1000.0
            });
            this.charts.balancingDelta.render();
        }

        if (this.charts.sopPower) {
            this.charts.sopPower.pushData({
                time: t.time_s,
                maxDischKw: sop.maxDischargePower_w / 1000.0,
                maxChgKw: sop.maxChargePower_w / 1000.0
            });
            this.charts.sopPower.render();
        }
    }

    /**
     * Cell Detail Modal popup.
     */
    openCellDetailModal(cellIndex) {
        this.selectedCellIndex = cellIndex;
        const modal = document.getElementById("cell-detail-modal");
        if (modal) {
            modal.style.display = "flex";
            this._updateCellDetailModal(this.engine.getTelemetry());
        }
    }

    closeCellDetailModal() {
        const modal = document.getElementById("cell-detail-modal");
        if (modal) modal.style.display = "none";
    }

    _updateCellDetailModal(t) {
        const modal = document.getElementById("cell-detail-modal");
        if (!modal || modal.style.display === "none") return;

        const cell = t.cells[this.selectedCellIndex - 1];
        if (!cell) return;

        this._setText("modal-cell-title", `Cell ${cell.index} - Diagnostic Telemetry`);
        this._setText("modal-cell-voltage", isNaN(cell.voltage_v) ? "DISCONNECTED" : `${cell.voltage_v.toFixed(3)} V`);
        this._setText("modal-cell-temp", `${cell.temperature_c.toFixed(1)} °C`);
        this._setText("modal-cell-soc", `${(cell.soc * 100).toFixed(1)}%`);
        this._setText("modal-cell-soh", `${cell.soh.toFixed(1)}%`);
        this._setText("modal-cell-res", `${cell.resistance_mohm} mOhm`);
        this._setText("modal-cell-delta", `${cell.deviation_mv} mV vs Pack Avg`);
        this._setText("modal-cell-bal-status", cell.balancing ? "ACTIVE (Bleed/Transfer)" : "IDLE");

        // Cell Modal Action Buttons
        const btnInjectCOV = document.getElementById("btn-modal-inject-cov");
        if (btnInjectCOV) {
            btnInjectCOV.onclick = () => this.engine.injectFault("CELL_OVERVOLTAGE", { cellIndex: cell.index });
        }
        const btnInjectCUV = document.getElementById("btn-modal-inject-cuv");
        if (btnInjectCUV) {
            btnInjectCUV.onclick = () => this.engine.injectFault("CELL_UNDERVOLTAGE", { cellIndex: cell.index });
        }
        const btnInjectCOT = document.getElementById("btn-modal-inject-cot");
        if (btnInjectCOT) {
            btnInjectCOT.onclick = () => this.engine.injectFault("OVERTEMPERATURE", { cellIndex: cell.index });
        }
        const btnInjectDisc = document.getElementById("btn-modal-inject-disc");
        if (btnInjectDisc) {
            btnInjectDisc.onclick = () => this.engine.injectFault("CELL_DISCONNECT", { cellIndex: cell.index });
        }
    }

    /**
     * Architecture Block Modal popup.
     */
    openArchitectureModal(blockKey) {
        const modal = document.getElementById("arch-detail-modal");
        if (!modal) return;

        const defs = {
            "pack": {
                name: "16S LFP Battery Pack",
                desc: "16 series-connected EVE LF100LA 100Ah Lithium Iron Phosphate cells providing 51.2V nominal (40.0V - 58.4V operating window).",
                inputs: "Traction charge current from Inverter/Charger, thermal cooling.",
                outputs: "Traction discharge current, 17 individual sense tap voltages (VC0-VC16), 3 NTC thermistor channels.",
                components: "16x EVE LF100LA cells, inter-cell busbars, high-current balance harness J30, Molex Micro-Fit sense harness J1.",
                comms: "Direct physical sense harness to BQ76952 AFE.",
                faults: "Cell overvoltage, cell undervoltage, internal short, thermal runaway, cell imbalance."
            },
            "cmu": {
                name: "Cell Monitoring Unit (CMU) - AFE Layer",
                desc: "Texas Instruments BQ76952 16-channel battery monitor and protector IC with 16-bit ADCs and autonomous hardware comparators.",
                inputs: "Filtered VC0-VC16 cell taps, TS1-TS3 thermistors, differential Kelvin current shunt SRP/SRN.",
                outputs: "I2C/SPI telemetry to BMU, hardwired ALERT / BMS_PERMIT output, passive balancing bleed control.",
                components: "TI BQ76952, 16x symmetric 100 Ohm / 220 nF low-pass RC filters, 10 kOhm NTCs, TVS surge diodes.",
                comms: "Isolated I2C/SPI to ESP32-S3 microcontroller.",
                faults: "Sense wire disconnection (open tap), ADC saturation, thermal sensor open/short."
            },
            "pmu": {
                name: "Power Management Unit (PMU) - Power Layer",
                desc: "High-current measurement, energy accumulation, power calculation, and instantaneous overcurrent protection supervisor.",
                inputs: "Differential voltage across external high-power Kelvin shunt, stack voltage.",
                outputs: "Calculated pack power (kW), accumulated Ah / kWh, PMU quality state, overcurrent trip flags.",
                components: "Kelvin shunt interface, 100 Ohm matched filter, software Coulomb counter.",
                comms: "Direct register read from BQ76952 current ADC.",
                faults: "Overcurrent charge (OCC), overcurrent discharge (OCD), current sensor saturation, sensor drift."
            },
            "bmu": {
                name: "Battery Management Unit (BMU) - Supervisory Master",
                desc: "Central supervisory processing controller based on Espressif ESP32-S3 running state estimation, thermal management, contactor sequencing, and AI analytics.",
                inputs: "CMU voltages, PMU currents, TMU temperatures, VCU commands via CAN bus, operator start/stop requests.",
                outputs: "Contactor coil enable commands (MAIN+, MAIN-, PRECHARGE), CAN broadcast frames, balancing coordination commands.",
                components: "ESP32-S3-WROOM-1, ISO1042 isolated CAN transceiver, hardware watchdog timer, TPS1H200A-Q1 driver gates.",
                comms: "Classic CAN 500 kbit/s, isolated SPI to LTC3300-2, I2C to BQ76952.",
                faults: "CAN communication loss, supervisory watchdog timeout, memory corruption."
            },
            "bdu": {
                name: "Battery Disconnect Unit (BDU) - Power Isolation",
                desc: "High-voltage electrical disconnect stage with pre-charge circuit protecting DC-link capacitors and external contactors.",
                inputs: "12V coil drive commands from BMU, hardwired BMS_PERMIT inhibit from BQ76952, auxiliary contact feedback.",
                outputs: "High-voltage traction connection to inverter, bus voltage measurement (V_bus).",
                components: "Main Positive Contactor, Main Negative Contactor, Precharge Contactor, 100 Ohm / 100W Precharge Resistor, 2 mF DC-link capacitor.",
                comms: "Auxiliary feedback dry contacts to MCU GPIO inputs.",
                faults: "Precharge timeout, contactor stuck open, contactor welded / stuck closed, feedback mismatch."
            },
            "load": {
                name: "External Traction Inverter / Charger",
                desc: "High-voltage motor inverter and CC/CV battery charger representing the external electrical powertrain load.",
                inputs: "51.2V traction power bus from BDU.",
                outputs: "Drive torque load current, regenerative braking current, charging current.",
                components: "Traction motor, three-phase inverter, DC fast charger, onboard charger (OBC).",
                comms: "CAN 500 kbit/s cyclic broadcast with BMU.",
                faults: "Short circuit, ground fault, uncommanded load surge."
            }
        };

        const def = defs[blockKey] || defs["bmu"];
        this._setText("modal-arch-title", def.name);
        this._setText("modal-arch-desc", def.desc);
        this._setText("modal-arch-inputs", def.inputs);
        this._setText("modal-arch-outputs", def.outputs);
        this._setText("modal-arch-components", def.components);
        this._setText("modal-arch-comms", def.comms);
        this._setText("modal-arch-faults", def.faults);

        modal.style.display = "flex";
    }

    closeArchitectureModal() {
        const modal = document.getElementById("arch-detail-modal");
        if (modal) modal.style.display = "none";
    }

    /**
     * Runs an academic examination scenario.
     */
    runScenario(scenarioId) {
        const banner = document.getElementById("scenario-banner");
        const titleEl = document.getElementById("scenario-active-title");
        const stepEl = document.getElementById("scenario-active-step");

        if (banner) banner.style.display = "flex";

        this.scenarios.startScenario(scenarioId, (progress) => {
            if (titleEl) titleEl.textContent = `Scenario ${progress.scenario.num}: ${progress.scenario.title}`;
            if (stepEl) stepEl.textContent = `[${progress.elapsedSeconds}s] ${progress.step.desc}`;

            if (progress.isComplete) {
                setTimeout(() => {
                    if (banner) banner.style.display = "none";
                }, 4000);
            }
        });
    }

    /**
     * Telemetry CSV exporter.
     */
    exportTelemetryCSV() {
        const t = this.engine.getTelemetry();
        let csv = "Time_s,Pack_Voltage_V,Pack_Current_A,Pack_Power_W,SOC_percent,SOH_percent,RUL_cycles,BDU_State,Operating_Mode,Max_Temp_C,Delta_Cell_V\n";
        
        // Export currently recorded points
        csv += `${t.time_s.toFixed(2)},${t.pack.voltage_v.toFixed(2)},${t.pack.current_a.toFixed(2)},${t.pack.power_w.toFixed(2)},${t.pack.soc_percent.toFixed(2)},${t.pack.soh_percent.toFixed(2)},${t.pack.rul_cycles},${t.bdu.state},${t.bdu.operatingMode},${t.pack.maxTemp_c.toFixed(2)},${(t.pack.deltaCellV * 1000).toFixed(2)}\n`;

        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `bms_16s_telemetry_${Date.now()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    _setText(id, text) {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    }

    _renderInitialViews() {
        // Initial empty state updates
        this._updateUI(this.engine.getTelemetry());
    }
}

// Instantiate upon DOM load
document.addEventListener("DOMContentLoaded", () => {
    window.BMSApp = new BMSUIController();
});
