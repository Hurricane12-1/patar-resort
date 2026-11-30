# Rock View Beach Resort — System Documentation

Documentation for **Rock View Beach Resort** (Bolinao, Pangasinan). If you are not a developer, start with [What the System Does](./FEATURES.md). It explains every feature in plain words and lists what is still missing. The other documents in this folder are technical and are written for the project team.

---

## Documentation Directory Map

```
docs/
├── FEATURES.md                     <-- What the system does, in plain words, including what is still missing
├── architecture/                   <-- System Architecture Diagrams & Flowcharts
│   ├── README.md                   <-- High-level architecture specification
│   ├── system_architecture_diagram.png  <-- 1904x1516 high-res raster diagram
│   ├── system_architecture_diagram.svg  <-- Infinite vector zoom diagram
│   └── view_diagram.html           <-- Browser viewer for architecture diagram
├── data-hierarchy/                 <-- 📊 Dedicated Data Hierarchy & ER Diagrams Hub
│   ├── README.md                   <-- Full diagrams documentation & specifications
│   ├── entity_relationship_diagram.svg  <-- Normalized ER diagram (Infinite zoom vector)
│   ├── entity_relationship_diagram.png  <-- Rendered 4K PNG ER diagram
│   ├── entity_relationship_diagram.drawio <-- Draw.io native format
│   ├── entity_relationship_diagram.xml  <-- XML diagram format
│   ├── view_er_diagram.html        <-- Dedicated browser viewer for ER diagram
│   ├── data_hierarchy_diagram.svg  <-- Tier 0-5 flowchart (Infinite zoom vector)
│   ├── data_hierarchy_diagram.png  <-- Rendered 4K PNG flowchart
│   ├── data_hierarchy_diagram.drawio <-- Draw.io native format
│   ├── data_hierarchy_diagram.xml  <-- XML diagram format
│   └── view_data_hierarchy.html    <-- Interactive dual diagram browser viewer
├── api/                            <-- REST API, WebSocket & Frontend Architecture Hub
│   ├── README.md                   <-- Frontend API Architecture & 5-Layer Stack Guide
│   ├── frontend_api_architecture.drawio <-- Draw.io native format
│   ├── frontend_api_architecture.xml    <-- Universal XML diagram format
│   ├── frontend_api_architecture.svg    <-- Infinite zoom vector SVG
│   ├── frontend_api_architecture.png    <-- Rendered 4K PNG raster diagram
│   ├── view_frontend_api_architecture.html <-- Interactive browser viewer
│   └── API_REFERENCE.md            <-- All endpoints, request schemas & socket events
├── database/                       <-- PostgreSQL Schemas & BaaS Specifications
│   ├── DATABASE_SCHEMA.md          <-- Tables, enums, triggers, RLS, & GiST constraints
│   ├── DATA_HIERARCHY.md           <-- Domains, entity trees, RBAC, & storage lifecycle
│   └── DATA_HIERARCHY_DIAGRAM.md   <-- Raw Mermaid diagram code specifications
├── guides/                         <-- Setup, Deployment & Disaster Recovery
│   ├── DEPLOYMENT_AND_SETUP.md     <-- Installation, dev setup & production deployment
│   ├── BACKUP_AND_RESTORE.md       <-- Backup procedures, snapshots & emergency rollback
│   └── MCP_SERVER_GUIDE.md         <-- Command Prompt & Project MCP Server guide
├── roadmap/                        <-- Feature Milestones & Future Updates
│   └── FEATURE_ROADMAP.md          <-- Phased implementation checklist (from UNFINISHED_FEATURES.txt)
├── security/                       <-- Security reports, release checks & message limits
│   └── auth-message-limits.md      <-- Limits and checks for sign-up, sign-in code & reset messages
├── ui-inventory/                   <-- Labeled screenshots of every screen
│   └── README.md                   <-- Screen list, findings & how the screenshots were made
├── audit/                          <-- Audit report for version 1.5.1
├── deployment/                     <-- Version-controlled deployment folders
├── design/                         <-- Typography notes
├── performance/                    <-- Load, speed & stress test reports
├── facebook-auto-login-setup.md    <-- Setting up Facebook sign-in
└── README.md                       <-- This root document
```

---

## Quick Navigation

| Topic | Document Link | Description |
| :--- | :--- | :--- |
| **What the System Does** | [Features and gaps](./FEATURES.md) | Every feature in plain words for guests, staff, and the owner, with what is still missing. |
| **Frontend API Architecture** | [Frontend API Architecture](./api/README.md) | 5-layer reactive frontend architecture specification & diagrams. |
| **Frontend API Viewer** | [View Frontend API (HTML)](./api/view_frontend_api_architecture.html) | Interactive browser viewer with zoom & layer breakdown. |
| **Data Hierarchy Hub** | [Data Hierarchy Diagrams](./data-hierarchy/README.md) | Dedicated folder with native Mermaid flowchart & ER diagrams. |
| **Data Hierarchy Viewer** | [View Data Hierarchy (HTML)](./data-hierarchy/view_data_hierarchy.html) | Interactive browser viewer for live vector Mermaid diagrams. |
| **System Architecture** | [Architecture Guide](./architecture/README.md) | High-res diagrams, system layers, and edge data flows. |
| **Interactive Diagram** | [View Diagram (HTML)](./architecture/view_diagram.html) | Interactive vector visualizer for system components. |
| **Data Hierarchy Spec** | [Data Hierarchy Spec](./database/DATA_HIERARCHY.md) | Domains, parent-child entity trees, RBAC tiers & retention. |
| **API Endpoints** | [API Reference](./api/API_REFERENCE.md) | Full endpoint contracts, payloads, and WebSocket events. |
| **Database Design** | [Database Schema](./database/DATABASE_SCHEMA.md) | Supabase PostgreSQL tables, RLS security, and GiST guard. |
| **Setup & Deploy** | [Deployment Guide](./guides/DEPLOYMENT_AND_SETUP.md) | Environment configuration, running locally and production. |
| **Disaster Recovery** | [Backup & Restore Guide](./guides/BACKUP_AND_RESTORE.md) | How to execute one-click backups and restore previous states. |
| **MCP Server Tools** | [MCP Server Guide](./guides/MCP_SERVER_GUIDE.md) | Windows Command Prompt MCP server setup, tool schemas & testing. |
| **Upcoming Features** | [Feature Roadmap](./roadmap/FEATURE_ROADMAP.md) | Prioritized phases for payments, AI, and smart door locks. Planned from the September 2026 audit, so [FEATURES.md](./FEATURES.md) has the current status. |
| **Message Limits** | [Sign-up, sign-in code & reset limits](./security/auth-message-limits.md) | Which routes send messages, the limits on each, and manual checks to run. |
| **Screen Inventory** | [UI Inventory](./ui-inventory/README.md) | Labeled screenshots of every screen and what was found on each. |

---

## Repository Governance & Versioning

- **Version Strategy**: Semantic Versioning (`v1.0.0`, `v1.1.0`, etc.).
- **Backups**: Stored in `backups/database/` via `scripts/backup.bat` / `scripts/backup.js`.
- **Updates**: Release notes and migrations tracked in `updates/`.
- **Styles**: Modular TypeScript styling housed in `client/src/styles/modules/`.
