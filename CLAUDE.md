# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project purpose

Athena is a general-purpose MBSE (Model-Based Systems Engineering) desktop application built on SysML v2. The first feature is a split-pane text editor (left) + live React Flow graph (right) for authoring `.sysml` files. Future work will add diagram views, model validation, and cross-model navigation.

## Commands

```bash
# Frontend dev server only (port 1420)
npm run dev

# Full desktop app with hot reload (runs Vite + Rust/Tauri together)
npm run tauri dev

# Type check + frontend build
npm run build

# Production desktop build
npm run tauri build
```

TypeScript strict mode (`tsc`) is the primary correctness check — run `npm run build` to catch type errors. No test runner is configured.

## Architecture

Athena is a **Tauri 2 desktop app** with a React/TypeScript frontend and Rust backend.

**Communication model**: The frontend calls Rust commands via `@tauri-apps/api`. Commands are registered in `src-tauri/src/lib.rs` with `.invoke_handler(tauri::generate_handler![...])` and called from the frontend with `invoke("command_name", { args })`.

**Frontend** (`/src`): React 19 + TypeScript + Vite. Entry: `src/main.tsx` → `src/App.tsx`. `App` owns `sysmlContent` string state; `SysMLEditor` fires `onContentChange` on every keystroke and on file open/mount; `SysMLGraph` is a pure function of that string.

**Backend** (`/src-tauri`): Rust crate. Entry: `src-tauri/src/main.rs` → `athena_lib::run()` in `src-tauri/src/lib.rs`. Registered Tauri plugins: `opener`, `fs`, `dialog`. Config: `src-tauri/tauri.conf.json` (1280×800 window, `com.snibo.athena`). Permissions: `src-tauri/capabilities/default.json`.

**syster-base**: Custom internal crate (`syster-base = "0.4.0-alpha"`) — system ML utility layer from the broader Athena ecosystem.

## Layout

Horizontal 50/50 split: Monaco editor (left pane) | React Flow graph (right pane). Separated by a 3px `.pane-divider`.

## SysML v2 pipeline

```
Editor keystroke
  → onContentChange(content)
    → parseSysML(content)          src/lib/sysml-parser.ts
      → layoutWithDagre(parsed)    src/lib/graph-layout.ts
        → useNodesState / useEdgesState  (SysMLGraph)
          → React Flow renders
```

## SysML v2 parser (`src/lib/sysml-parser.ts`)

Hand-written token-stream parser. Strips comments, tokenizes (handles `::>`, `==>`, `:>>`, `:>`, `~>`, `.` for port notation, `=` for defaults), then walks a context stack.

**Extracts:**
- Named definitions (`package`, `part def`, `port def`, `action def`, `state def`, `requirement def`, `connection def`, `interface def`, `allocation def`, `item def`, `enum def`) → `SysMLNode`
- Attributes with direction (`in`/`out`/`inout`) and default values
- Typed usages (`part engine : Engine`) → attribute on parent + edge to type definition
- `connect part1.port to part2.port` → deferred `PendingConnect` resolved to a cross-type edge after full parse
- `satisfy` / `verify` → typed edges

Edge targets are resolved by `node.name` after full parse. `SysMLNode extends Record<string, unknown>` to satisfy React Flow's `Node.data` constraint.

## Graph layout (`src/lib/graph-layout.ts`)

Runs `@dagrejs/dagre` (TB direction). Node width auto-scales from longest attribute string; height computed from attribute count. Edge labels formatted as `«stereotype»` (`«part»`, `«port»`, `«attr» name`, `powerOut → powerIn`, etc.).

## SysML v2 editor (`src/components/SysMLEditor.tsx`)

Monaco Editor (`@monaco-editor/react`) with SysML v2 language registered in `src/lib/sysml-language.ts` (idempotent). Toolbar: Open / Save / Save As via `@tauri-apps/plugin-dialog` + `@tauri-apps/plugin-fs`. Cmd/Ctrl+S registered via stable ref pattern. Structural validation (brace matching, unterminated strings) runs on every keystroke as Monaco model markers.

## SysML v2 domain reference

### Naming conventions
- Definitions: `UpperCamelCase` (e.g. `MotorController`)
- Usages: `lowerCamelCase` (e.g. `myMotor`)
- Packages: `UpperCase` acceptable

### Key relationships & symbols
| Symbol | Keyword | Meaning |
|--------|---------|---------|
| `:` | defined by | Links usage to definition |
| `:>` | specializes / subsets | Inherits or narrows a feature |
| `:>>` | redefines | Replaces an inherited feature |
| `::>` | references | Pointer to a related element |
| `=` | bind | Enforces equality between features |
| `~` | conjugate | Reverses port direction |
| `→` | allocate | Maps responsibility for realization |

### Element kind hierarchy
| Kind | Keyword | Notes |
|------|---------|-------|
| Package | `package` | Namespace/organizer |
| Part | `part def` | Structural component; exhibits behavior |
| Port | `port def` | Interaction point; `~` conjugates direction |
| Interface | `interface def` | Connection definition between ports; has ≥2 ends |
| Connection | `connection def` | Connects two or more occurrences |
| Item | `item def` | Flow item (data or energy) |
| Action | `action def` | Behavioral unit; has in/out attributes |
| State | `state def` | Discrete lifecycle; transitions between states |
| Requirement | `requirement def` | Computable; can carry `satisfy`/`verify` edges |
| Allocation | `allocation def` | Maps logical → physical responsibility |
| Enum | `enum def` | Restricts attribute to predefined literals |

### Flow & analysis
- **Control Signal** (CPU → MotorController): Data / PWM / CAN, latency constraint, Digital I/O ports
- **Power Flow** (Battery → MotorController): Energy / Current / Voltage, Loss = I²R, High-Voltage DC ports
- `item def` carries the payload on a flow connection

### Standard view types (SysML-G)
`gv` General · `iv` Interconnection · `av` Action Flow · `stv` State Transition · `sv` Sequence · `gev` Geometry · `grv` Grid · `bv` Browser

### Hardware Stack reference model (default sample)
`Battery` → `MotorController` ← `CPU`; `MotorController` → `Motor`. Connections via `powerOut/powerIn`, `signalOut/signalIn`, `driveOut/driveIn` ports.
