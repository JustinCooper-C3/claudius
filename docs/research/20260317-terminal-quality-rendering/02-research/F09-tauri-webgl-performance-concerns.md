# F09: Tauri WebGL Performance Degradation

> **Status:** unclaimed
> **Scout:** GUI Terminal Implementations
> **Relevance:** G3 (WebView2 constraints), G4 (performance)

## Summary

There is a known, unresolved performance issue where WebGL rendering in Tauri-built applications runs significantly slower than the same code in a standalone browser. The issue affects both Windows (WebView2) and macOS (WKWebView), suggesting it's a Tauri framework-level problem rather than platform-specific. This is a risk factor for any WebGL-based rendering approach in Claudius.

## Key Findings

### The Problem

- WebGL content that runs "buttery smooth" in a browser becomes laggy when wrapped in Tauri
- Identical WebView2 versions in dev mode vs production build
- The issue was reported on Tauri GitHub as #8020
- Closed as "not planned" in December 2024 — no fix provided

### Affected Platforms

| Platform | WebView | Affected |
|----------|---------|----------|
| Windows | WebView2 (Chromium) | Yes |
| macOS | WKWebView (WebKit) | Yes |
| Linux | WebKitGTK | Unknown |

### Suspected Causes

- File serving difference: dev mode uses HTTP dev server, production uses Tauri's custom protocol handler (`tauri://`)
- The custom protocol may not support the same optimizations as HTTP serving
- Possible GPU context initialization differences when running embedded vs standalone

### No Confirmed Workaround

The issue thread contains no confirmed fix. Suggestions included:
- Running a local HTTP server instead of Tauri's file serving (untested)
- Checking GPU driver settings
- Using Canvas 2D as fallback

## Relevance to Claudius

**Critical risk finding.** If we choose a WebGL-based rendering approach (e.g., xterm.js WebGL addon), we may hit this performance degradation in production builds. Mitigations:

1. **Canvas 2D as primary target** — Canvas 2D API doesn't appear to be affected by this issue, and its performance (5-45x over DOM per VS Code's measurements) may be sufficient for our code block rendering needs
2. **WebGL as optional upgrade** — detect performance and fall back gracefully
3. **Test early in Tauri production builds** — don't assume dev-mode performance will carry over
4. **Monitor the Tauri issue** — if Tauri v3 or WebView2 updates resolve this, WebGL becomes viable

This finding tilts the recommendation toward **Canvas 2D over WebGL** for our initial implementation.

## Sources

- [Tauri WebGL Lag Issue #8020](https://github.com/tauri-apps/tauri/issues/8020)
- [Tauri WebGL2 Support Discussion #2866](https://github.com/tauri-apps/tauri/issues/2866)
- [Tauri WebGPU Support Discussion #6381](https://github.com/tauri-apps/tauri/issues/6381)
