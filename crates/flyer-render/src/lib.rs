//! The native flyer renderer (docs/plans/platform/flyer-render-plan.md): draws flyers with Skia exactly as the app's
//! Konva drawing does in WebView2.
//!   canvas  the browser's 2D canvas on Skia, set up like Blink's (N1: identical pixels on every recorded flyer)

#![allow(deprecated)]

pub mod canvas;
mod msvc_stl;
