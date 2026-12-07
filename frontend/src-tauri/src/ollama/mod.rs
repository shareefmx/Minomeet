// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

pub mod ollama;
pub mod commands;
pub mod metadata;

pub use ollama::*;
// Don't re-export commands to avoid conflicts - lib.rs will import directly
