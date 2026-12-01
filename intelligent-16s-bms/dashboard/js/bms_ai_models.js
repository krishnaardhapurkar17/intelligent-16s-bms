
/**
 * Intelligent 16S BMS
 * AI Model Interface - Backend Connected
 *
 * All predictions originate from trained model assets.
 *
 * Supported:
 *   LFP SOC Random Forest + Gradient Boosting Ensemble
 *   LFP SOH Random Forest
 *   LFP RUL Random Forest
 *
 * All predictions are RESEARCH_ONLY.
 * No synthetic predictions or fallback calculations.
 */

class BMSBatteryAIEstimators {
    constructor(options = {}) {
        this.apiBase = (options.apiBase || "/api/ai").replace(/\/$/, "");

        this.models = new Map();
        this.modelsLoaded = false;
        this.loadError = null;

        this.lastInference = new Map();
        this.inferenceHistory = [];
    }

    // ======================================================
    // MODEL IDENTIFIERS
    // ======================================================

    static get MODEL_IDS() {
        return {
            SOC: "SOC-LFP-SEVILLE-ENSEMBLE",
            SOH: "SOH-LFP-UCONN-RF",
            RUL: "RUL-LFP-UCONN-RF"
        };
    }

    // ======================================================
    // HTTP COMMUNICATION
    // ======================================================

    async request(endpoint, options = {}) {
        const response = await fetch(
            `${this.apiBase}${endpoint}`,
            {
                ...options,
                headers: {
                    "Content-Type": "application/json",
                    ...(options.headers || {})
                }
            }
        );

        let data;

        try {
            data = await response.json();
        } catch {
            throw new Error(
                "Invalid JSON response from BMS backend."
            );
        }

        if (!response.ok) {
            throw new Error(
                data.error ||
                `Backend request failed: ${response.status}`
            );
        }

        return data;
    }

    // ======================================================
    // MODEL DISCOVERY
    // ======================================================

    async loadModels() {
        this.modelsLoaded = false;
        this.models.clear();
        this.loadError = null;

        try {
            const response = await this.request("/models");

            if (!Array.isArray(response.models)) {
                throw new Error(
                    "Backend did not return a valid model catalog."
                );
            }

            for (const model of response.models) {
                if (
                    !model.id ||
                    typeof model.available !== "boolean"
                ) {
                    throw new Error(
                        "Invalid model metadata received."
                    );
                }

                this.models.set(model.id, { ...model });
            }

            this.modelsLoaded = true;

            console.info(
                "[BMS AI] Model catalog loaded",
                this.getStatus()
            );

            return this.getStatus();

        } catch (error) {
            this.loadError = error.message;

            console.error(
                "[BMS AI] Model discovery failed:",
                error
            );

            throw error;
        }
    }

    // ======================================================
    // MODEL AVAILABILITY
    // ======================================================

    getModel(modelId) {
        if (!this.modelsLoaded) {
            throw new Error(
                "Model catalog has not been loaded."
            );
        }

        const model = this.models.get(modelId);

        if (!model) {
            throw new Error(
                `Unknown model: ${modelId}`
            );
        }

        if (model.available !== true) {
            throw new Error(
                `${modelId} is unavailable: ${
                    model.reason ||
                    model.error ||
                    "Model not enabled."
                }`
            );
        }

        return model;
    }

    isModelAvailable(modelId) {
        if (!this.modelsLoaded) {
            return false;
        }

        const model = this.models.get(modelId);

        return Boolean(
            model && model.available === true
        );
    }

    // ======================================================
    // INPUT VALIDATION
    // ======================================================

    validateInputs(model, inputs) {
        if (
            !inputs ||
            typeof inputs !== "object" ||
            Array.isArray(inputs)
        ) {
            throw new TypeError(
                "Model input must be an object."
            );
        }

        if (!Array.isArray(model.features)) {
            throw new Error(
                "Model feature metadata is unavailable."
            );
        }

        const requiredFeatures = model.features;

        const missing = requiredFeatures.filter(
            feature =>
                !Object.prototype.hasOwnProperty.call(
                    inputs,
                    feature
                )
        );

        if (missing.length > 0) {
            throw new Error(
                `Missing model features: ${missing.join(", ")}`
            );
        }

        const invalid = requiredFeatures.filter(
            feature => {
                const value = inputs[feature];

                return (
                    typeof value !== "number" ||
                    !Number.isFinite(value)
                );
            }
        );

        if (invalid.length > 0) {
            throw new Error(
                `Invalid numerical features: ${invalid.join(", ")}`
            );
        }

        const extra = Object.keys(inputs).filter(
            feature =>
                !requiredFeatures.includes(feature)
        );

        if (extra.length > 0) {
            throw new Error(
                `Unexpected model features: ${extra.join(", ")}`
            );
        }

        return true;
    }

    // ======================================================
    // INFERENCE RESPONSE VALIDATION
    // ======================================================

    validateInferenceResponse(response, modelId) {
        if (
            !response ||
            response.model_id !== modelId ||
            typeof response.prediction !== "number" ||
            !Number.isFinite(response.prediction)
        ) {
            throw new Error(
                `Invalid prediction returned by ${modelId}.`
            );
        }

        if (response.safety_authorized !== false) {
            throw new Error(
                "Unexpected safety authorization metadata."
            );
        }

        if (response.quality !== "RESEARCH_ONLY") {
            throw new Error(
                "Unexpected model quality classification."
            );
        }

        return true;
    }

    // ======================================================
    // GENERIC AI INFERENCE
    // ======================================================

    async infer(modelId, inputs) {
        const model = this.getModel(modelId);

        this.validateInputs(model, inputs);

        const response = await this.request("/infer", {
            method: "POST",
            body: JSON.stringify({
                model_id: modelId,
                inputs
            })
        });

        this.validateInferenceResponse(
            response,
            modelId
        );

        const record = {
            model_id: response.model_id,
            prediction: response.prediction,
            unit: response.unit || model.unit || null,
            target: response.target || model.target || null,
            timestamp: response.timestamp || null,
            model_version: response.model_version || null,
            input_features: response.input_features || { ...inputs },
            source: response.source || null,
            quality: response.quality,
            safety_authorized: false
        };

        this.lastInference.set(modelId, record);
        this.inferenceHistory.push(record);

        return record;
    }

    // ======================================================
    // SOC INFERENCE
    // ======================================================

    async predictLfpSOC(inputs) {
        const modelId = BMSBatteryAIEstimators.MODEL_IDS.SOC;

        if (!inputs) {
            throw new Error(
                "SOC inference requires all seven engineered measurement features."
            );
        }

        return this.infer(modelId, inputs);
    }

    // ======================================================
    // SOC STREAMING INTERFACE
    // ======================================================

    /**
     * Performs one backend SOC inference from a complete
     * engineered feature vector.
     *
     * This method does not calculate rolling statistics,
     * elapsed time, voltage derivatives, or removed capacity.
     * The caller must supply genuine, correctly engineered inputs.
     *
     * This is a stateless inference request, not a persistent
     * server-side measurement stream.
     */
    async updateStreamingSOC(measurements) {
        return this.predictLfpSOC(measurements);
    }

    // ======================================================
    // SOH INFERENCE
    // ======================================================

    async predictLfpSOH(inputs) {
        return this.infer(
            BMSBatteryAIEstimators.MODEL_IDS.SOH,
            inputs
        );
    }

    // ======================================================
    // RUL INFERENCE
    // ======================================================

    async predictLfpRUL(inputs) {
        return this.infer(
            BMSBatteryAIEstimators.MODEL_IDS.RUL,
            inputs
        );
    }

    // ======================================================
    // INFERENCE HISTORY
    // ======================================================

    getLastInference(modelId) {
        return this.lastInference.get(modelId) || null;
    }

    getInferenceHistory() {
        return [...this.inferenceHistory];
    }

    clearInferenceHistory() {
        this.lastInference.clear();
        this.inferenceHistory = [];
    }

    // ======================================================
    // MODEL STATUS
    // ======================================================

    getModelCatalog() {
        return Array.from(this.models.values());
    }

    getStatus() {
        const catalog = this.getModelCatalog();

        return {
            models_loaded: this.modelsLoaded,

            model_count: catalog.length,

            available_models: catalog.filter(
                model => model.available === true
            ).length,

            unavailable_models: catalog.filter(
                model => model.available !== true
            ).length,

            load_error: this.loadError,

            inference_count: this.inferenceHistory.length
        };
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
        BMSBatteryAIEstimators
    };
}

if (typeof window !== "undefined") {
    window.BMSBatteryAIEstimators =
        BMSBatteryAIEstimators;
}
