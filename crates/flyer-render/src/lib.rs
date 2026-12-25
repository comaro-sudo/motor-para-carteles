//! The native flyer renderer (docs/plans/platform/flyer-render-plan.md): draws flyers with Skia exactly as the app's
//! Konva drawing does in WebView2.
//!   canvas  the browser's 2D canvas on Skia, set up like Blink's (N1: identical pixels on every recorded flyer)
//!   calls   call streams in the trace format and the first-difference check against a recorded trace
//!   inputs  a flyer's document and decoded photos/logos, as n1-replay.mjs writes them
//!   konva   the parts of Konva the flyers use, ported call for call
//!   render  the renderer: logs each canvas call and runs it on `canvas`
//!   scene   the port of draw.ts and Konva (R2–R4)

#![allow(deprecated)]

pub mod calls;
pub mod canvas;
pub mod inputs;
pub mod konva;
pub mod render;
pub mod scene;
mod msvc_stl;
