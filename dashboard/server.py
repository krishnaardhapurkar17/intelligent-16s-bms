#!/usr/bin/env python3
"""
Intelligent 16S Battery Management System (BMS) - Digital Twin Server
Industry-Grade Interactive Demonstration Platform for Major Project Examination.

Serves the zero-dependency BMS Digital Twin dashboard on http://localhost:8050
Includes an API endpoint to retrieve project telemetry, version metadata, and logs.
"""

import sys
import os
import json
import http.server
import socketserver
import urllib.parse
from pathlib import Path

PORT = 8050
DASHBOARD_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = DASHBOARD_DIR.parent

class BMSHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DASHBOARD_DIR), **kwargs)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        
        # API Endpoints
        if parsed.path == "/api/status":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            status_data = {
                "system": "Industry-Grade 16S LFP BMS Digital Twin",
                "version": "1.0.0-PROD",
                "status": "OPERATIONAL",
                "chemistry": "LiFePO4 (EVE LF100LA 100Ah)",
                "configuration": "16S1P (51.2V nom / 58.4V max)",
                "afe": "Texas Instruments BQ76952",
                "mcu": "ESP32-S3-WROOM-1 / FreeRTOS",
                "can_speed": "500 kbps (ISO 1042 isolated)",
                "simulation_frequency": "10 Hz",
                "active_balancer": "Bidirectional Flyback (Simulated/Deferred)",
                "ai_models": {
                    "soh_model": "UConn LFP 64-Cell Random Forest (MAE 2.66%)",
                    "rul_model": "UConn LFP Random Forest (MAE 564 cycles)",
                    "soc_model": "Streaming Coulomb Counting + OCV-SOC Thevenin"
                }
            }
            self.wfile.write(json.dumps(status_data, indent=2).encode("utf-8"))
            return
            
        elif parsed.path == "/api/project-meta":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            meta_data = {
                "project_root": str(PROJECT_ROOT),
                "dashboard_dir": str(DASHBOARD_DIR),
                "documentation": {
                    "audit_report": "docs/PROJECT_AUDIT_REPORT.md",
                    "technical_documentation": "docs/TECHNICAL_DOCUMENTATION.md"
                }
            }
            self.wfile.write(json.dumps(meta_data, indent=2).encode("utf-8"))
            return

        # Default static file serving
        return super().do_GET()

    def end_headers(self):
        # Prevent aggressive browser caching during examination live demos
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, format, *args):
        # Concise logging
        sys.stderr.write(f"[BMS-SERVER] {self.address_string()} - {format % args}\n")

def run(port=PORT):
    # Allow port reuse immediately
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", port), BMSHandler) as httpd:
        print("=" * 72)
        print(" INTELLIGENT 16S BMS DIGITAL TWIN & VIRTUAL DEMONSTRATION PLATFORM")
        print("=" * 72)
        print(f" [+] HTTP Server active at: http://localhost:{port}/")
        print(f" [+] Digital Twin UI:      http://localhost:{port}/index.html")
        print(f" [+] Telemetry API:        http://localhost:{port}/api/status")
        print(" [+] Simulation:           10 Hz Unified Thevenin ECM + BDU State Machine")
        print(" [+] Ready for engineering project examination presentation.")
        print("=" * 72)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n[-] Shutting down BMS Digital Twin server.")
            httpd.shutdown()

if __name__ == "__main__":
    p = PORT
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        p = int(sys.argv[1])
    run(p)
