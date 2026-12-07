// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};
use std::time::Instant;

/// Canonical progress payload shared across Import, Enhance, and MOM generation.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnifiedProgressPayload {
    pub job_id: String,
    pub phase: String,
    pub phase_percent: u8,
    pub overall_percent: u8,
    pub message: String,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waiting: Option<bool>,
}

/// Phase weight descriptor (sum of weights should equal 100 for active pipelines).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WeightedPhase {
    pub name: &'static str,
    pub weight: u8,
}

/// Canonical MOM generation phase weights: 5 + 55 + 30 + 5 + 5 = 100.
pub const MOM_PIPELINE_PHASES: [WeightedPhase; 5] = [
    WeightedPhase { name: "reading", weight: 5 },
    WeightedPhase { name: "extracting", weight: 55 },
    WeightedPhase { name: "writing", weight: 30 },
    WeightedPhase { name: "validating", weight: 5 },
    WeightedPhase { name: "saving", weight: 5 },
];

/// Canonical Transcript Enhance phase weights: 10 + 80 + 10 = 100.
pub const ENHANCE_PIPELINE_PHASES: [WeightedPhase; 3] = [
    WeightedPhase { name: "reading", weight: 10 },
    WeightedPhase { name: "enhancing", weight: 80 },
    WeightedPhase { name: "saving", weight: 10 },
];

/// Monotonic weighted progress tracker that holds overall percent in 1..=99 until commit.
#[derive(Debug, Clone)]
pub struct WeightedProgressTracker {
    job_id: String,
    phases: Vec<WeightedPhase>,
    started_at: Instant,
    last_overall: u8,
}

impl WeightedProgressTracker {
    pub fn new(job_id: impl Into<String>, phases: &[WeightedPhase]) -> Self {
        Self {
            job_id: job_id.into(),
            phases: phases.to_vec(),
            started_at: Instant::now(),
            last_overall: 1,
        }
    }

    pub fn job_id(&self) -> &str {
        &self.job_id
    }

    pub fn elapsed_ms(&self) -> u64 {
        self.started_at.elapsed().as_millis() as u64
    }

    pub fn compute_overall(&mut self, phase_name: &str, phase_percent: u8) -> u8 {
        let clamped_phase = phase_percent.min(100);
        let mut prior_weight: f64 = 0.0;
        let mut matched_weight: f64 = 0.0;
        let mut found = false;

        for phase in &self.phases {
            if phase.name == phase_name {
                matched_weight = phase.weight as f64;
                found = true;
                break;
            }
            prior_weight += phase.weight as f64;
        }

        let total_weight: f64 = self.phases.iter().map(|p| p.weight as f64).sum::<f64>().max(1.0);
        let raw = if found {
            ((prior_weight + matched_weight * (clamped_phase as f64 / 100.0)) / total_weight) * 99.0
        } else {
            clamped_phase.min(99) as f64
        };

        let bounded = (raw.round() as u8).clamp(1, 99);
        if bounded > self.last_overall {
            self.last_overall = bounded;
        }
        self.last_overall
    }

    pub fn advance(
        &mut self,
        phase: &str,
        phase_percent: u8,
        message: impl Into<String>,
        waiting: bool,
    ) -> UnifiedProgressPayload {
        let clamped_phase = phase_percent.min(100);
        let overall = self.compute_overall(phase, clamped_phase);
        UnifiedProgressPayload {
            job_id: self.job_id.clone(),
            phase: phase.to_string(),
            phase_percent: clamped_phase,
            overall_percent: overall,
            message: message.into(),
            elapsed_ms: self.elapsed_ms(),
            waiting: Some(waiting),
        }
    }

    /// Emits 100% ONLY after final state has been committed to persistence.
    pub fn finish(&mut self, message: impl Into<String>) -> UnifiedProgressPayload {
        self.last_overall = 100;
        UnifiedProgressPayload {
            job_id: self.job_id.clone(),
            phase: "done".to_string(),
            phase_percent: 100,
            overall_percent: 100,
            message: message.into(),
            elapsed_ms: self.elapsed_ms(),
            waiting: Some(false),
        }
    }

    /// Emits a terminal non-100 payload for "cancelled" or "failed".
    pub fn terminal(&self, phase: &str, message: impl Into<String>) -> UnifiedProgressPayload {
        UnifiedProgressPayload {
            job_id: self.job_id.clone(),
            phase: phase.to_string(),
            phase_percent: 0,
            overall_percent: self.last_overall.clamp(1, 99),
            message: message.into(),
            elapsed_ms: self.elapsed_ms(),
            waiting: Some(false),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mom_weights_sum_to_100_and_never_reach_100_before_finish() {
        let sum: u32 = MOM_PIPELINE_PHASES.iter().map(|p| p.weight as u32).sum();
        assert_eq!(sum, 100);

        let enhance_sum: u32 = ENHANCE_PIPELINE_PHASES.iter().map(|p| p.weight as u32).sum();
        assert_eq!(enhance_sum, 100);

        let mut tracker = WeightedProgressTracker::new("job-1", &MOM_PIPELINE_PHASES);
        let mut prev = 0u8;
        for (phase, pct) in [
            ("reading", 100),
            ("extracting", 25),
            ("extracting", 100),
            ("writing", 50),
            ("writing", 100),
            ("validating", 100),
            ("saving", 100),
        ] {
            let p = tracker.advance(phase, pct, "working", false);
            assert!(p.overall_percent >= prev && p.overall_percent <= 99);
            prev = p.overall_percent;
        }
        let done = tracker.finish("Saved");
        assert_eq!(done.overall_percent, 100);
        assert_eq!(done.phase, "done");
    }

    #[test]
    fn progress_never_regresses_on_out_of_order_phase_percent() {
        let mut tracker = WeightedProgressTracker::new("job-2", &MOM_PIPELINE_PHASES);
        let p1 = tracker.advance("writing", 80, "Writing", false);
        let p2 = tracker.advance("extracting", 10, "Late chunk", false);
        assert!(p2.overall_percent >= p1.overall_percent);
        let cancelled = tracker.terminal("cancelled", "Cancelled");
        assert!(cancelled.overall_percent <= 99);
    }
}
