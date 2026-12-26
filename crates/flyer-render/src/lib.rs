//! The native flyer renderer (docs/plans/platform/flyer-render-plan.md): draws flyers with Skia exactly as the app's
//! Konva drawing does in WebView2.
//!   api      the API (R6): Engine::render(doc, width, assets) → pixels, png/jpeg; no call log
//!   canvas   the browser's 2D canvas on Skia, set up like Blink's (N1: identical pixels on every recorded flyer)
//!   calls    call streams in the trace format and the first-difference check against a recorded trace
//!   inputs   a flyer's document and decoded photos/logos, as n1-replay.mjs writes them
//!   konva    the parts of Konva the flyers use, ported call for call
//!   render   the renderer: runs each canvas call on `canvas`, logging it for checks
//!   scene    the port of draw.ts
//!   text     Konva's Text: layout and drawing
//!   textpath Konva's TextPath (text on an arc)
//!   label    the shapes behind labelled text (box, pill, starburst)
//!   photo    photos: soft fill, mirrored crops, the node cache, filters, tape
//!   js       JavaScript string and number behaviour the port relies on
//!   jsmath   Math.sin/cos/atan2/exp/pow correctly rounded, as V8 computes them

#![allow(deprecated)]

pub mod api;
pub mod calls;
pub mod canvas;
pub mod inputs;
pub mod js;
pub mod jsmath;
pub mod konva;
pub mod label;
pub mod photo;
pub mod render;
pub mod scene;
pub mod text;
pub mod textpath;
mod msvc_stl;
