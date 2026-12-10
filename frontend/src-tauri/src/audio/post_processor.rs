// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::sync::Arc;
use tokio::sync::mpsc;
use anyhow::Result;
use log::{info, warn, error};

/// Post-processing request for transcript text
#[derive(Debug, Clone)]
pub struct PostProcessRequest {
    pub sequence_id: u32,
    pub raw_text: String,
    pub is_partial: bool,
    pub timestamp: String,
}

/// Post-processing response with refined text
#[derive(Debug, Clone)]
pub struct PostProcessResponse {
    pub sequence_id: u32,
    pub processed_text: String,
    pub confidence: f32,
    pub is_partial: bool,
    pub timestamp: String,
    pub processing_time_ms: u64,
}

/// Background post-processing pipeline for transcript text
pub struct PostProcessor {
    request_sender: mpsc::UnboundedSender<PostProcessRequest>,
    response_receiver: Arc<tokio::sync::Mutex<mpsc::UnboundedReceiver<PostProcessResponse>>>,
    _handle: tokio::task::JoinHandle<()>,
}

impl PostProcessor {
    /// Create a new post-processor with background processing
    pub fn new() -> Self {
        let (request_sender, mut request_receiver) = mpsc::unbounded_channel();
        let (response_sender, response_receiver) = mpsc::unbounded_channel();

        let handle = tokio::spawn(async move {
            info!("Background post-processor started");

            while let Some(request) = request_receiver.recv().await {
                let start_time = std::time::Instant::now();

                match Self::process_text(&request).await {
                    Ok(processed_text) => {
                        let processing_time = start_time.elapsed().as_millis() as u64;

                        let response = PostProcessResponse {
                            sequence_id: request.sequence_id,
                            processed_text,
                            confidence: if request.is_partial { 0.8 } else { 0.95 }, // Processed text has higher confidence
                            is_partial: request.is_partial,
                            timestamp: request.timestamp,
                            processing_time_ms: processing_time,
                        };

                        if let Err(e) = response_sender.send(response) {
                            error!("Failed to send post-processing response: {}", e);
                            break;
                        }

                        if processing_time > 100 {
                            warn!("Slow post-processing for sequence {}: {}ms", request.sequence_id, processing_time);
                        }
                    }
                    Err(e) => {
                        warn!("Post-processing failed for sequence {}: {}", request.sequence_id, e);
                        // Send original text as fallback
                        let response = PostProcessResponse {
                            sequence_id: request.sequence_id,
                            processed_text: request.raw_text.clone(),
                            confidence: 0.5, // Lower confidence for failed processing
                            is_partial: request.is_partial,
                            timestamp: request.timestamp,
                            processing_time_ms: start_time.elapsed().as_millis() as u64,
                        };

                        if let Err(e) = response_sender.send(response) {
                            error!("Failed to send fallback response: {}", e);
                            break;
                        }
                    }
                }
            }

            info!("Background post-processor stopped");
        });

        Self {
            request_sender,
            response_receiver: Arc::new(tokio::sync::Mutex::new(response_receiver)),
            _handle: handle,
        }
    }

    /// Submit text for background post-processing
    pub fn process_async(&self, request: PostProcessRequest) -> Result<()> {
        self.request_sender
            .send(request)
            .map_err(|e| anyhow::anyhow!("Failed to submit post-processing request: {}", e))
    }

    /// Try to receive processed results (non-blocking)
    pub async fn try_recv(&self) -> Option<PostProcessResponse> {
        let mut receiver = self.response_receiver.lock().await;
        receiver.try_recv().ok()
    }

    /// Wait for the next processed result
    pub async fn recv(&self) -> Option<PostProcessResponse> {
        let mut receiver = self.response_receiver.lock().await;
        receiver.recv().await
    }

    /// Process text synchronously (for testing or direct use)
    async fn process_text(request: &PostProcessRequest) -> Result<String> {
        let text = &request.raw_text;

        // Skip processing for empty or very short text
        if text.trim().len() < 3 {
            return Ok(text.clone());
        }

        // Step 1: Clean repetitive text (most expensive operation)
        let deduplicated = Self::clean_repetitive_text(text);

        // Step 2: Remove common transcription artifacts
        let cleaned = Self::remove_artifacts(&deduplicated);

        // Step 3: Normalize whitespace and punctuation
        let normalized = Self::normalize_text(&cleaned);

        // Step 4: Apply contextual improvements (if not partial)
        let final_text = if !request.is_partial {
            Self::apply_contextual_improvements(&normalized)
        } else {
            normalized
        };

        Ok(final_text)
    }

    /// Clean repetitive text patterns (same as whisper_engine but moved to background)
    fn clean_repetitive_text(text: &str) -> String {
        let words: Vec<&str> = text.split_whitespace().collect();
        if words.len() < 4 {
            return text.to_string();
        }

        let mut result = Vec::new();
        let mut i = 0;

        while i < words.len() {
            let current_word = words[i];

            // Check for immediate repetitions (same word repeated)
            if i + 1 < words.len() && words[i + 1] == current_word {
                result.push(current_word);
                // Skip repeated instances
                while i + 1 < words.len() && words[i + 1] == current_word {
                    i += 1;
                }
            }
            // Check for phrase repetitions
            else if i + 3 < words.len() {
                let phrase = &words[i..i+2];
                let next_phrase = &words[i+2..i+4];

                if phrase == next_phrase {
                    result.extend_from_slice(phrase);
                    i += 4; // Skip both phrases

                    // Skip additional repetitions of the same phrase
                    while i + 1 < words.len() && i + 1 < words.len() - 1 {
                        let check_phrase = &words[i..std::cmp::min(i+2, words.len())];
                        if check_phrase == phrase && check_phrase.len() == 2 {
                            i += 2;
                        } else {
                            break;
                        }
                    }
                    continue;
                }
                result.push(current_word);
            } else {
                result.push(current_word);
            }
            i += 1;
        }

        result.join(" ")
    }

    /// Remove common transcription artifacts using simple string matching
    fn remove_artifacts(text: &str) -> String {
        let mut words: Vec<String> = text.split_whitespace()
            .map(|w| w.to_string())
            .collect();

        // Remove common filler words and sounds
        let fillers = [
            "uh", "um", "er", "ah", "oh", "hm", "hmm",
            "uhh", "umm", "err", "ahh", "ohh",
        ];

        words.retain(|word| {
            let clean_word_temp = word.to_lowercase();
            let clean_word = clean_word_temp.trim_matches(|c: char| !c.is_alphabetic());
            !fillers.contains(&clean_word) || clean_word.len() > 3
        });

        words.join(" ")
    }

    /// Normalize text formatting
    fn normalize_text(text: &str) -> String {
        let mut normalized = text.trim().to_string();

        // Fix spacing around punctuation
        normalized = normalized.replace(" .", ".");
        normalized = normalized.replace(" ,", ",");
        normalized = normalized.replace(" ?", "?");
        normalized = normalized.replace(" !", "!");

        // Ensure single space after sentence endings
        normalized = normalized.replace(".  ", ". ");
        normalized = normalized.replace("?  ", "? ");
        normalized = normalized.replace("!  ", "! ");

        // Capitalize first letter of sentences
        if let Some(first_char) = normalized.chars().next() {
            if first_char.is_lowercase() {
                normalized = first_char.to_uppercase().collect::<String>() + &normalized[1..];
            }
        }

        normalized
    }

    /// Apply contextual improvements for final transcripts
    fn apply_contextual_improvements(text: &str) -> String {
        let mut improved = text.to_string();

        // Common word corrections (could be expanded with a dictionary)
        let corrections = [
            ("cant", "can't"),
            ("wont", "won't"),
            ("dont", "don't"),
            ("doesnt", "doesn't"),
            ("didnt", "didn't"),
            ("wouldnt", "wouldn't"),
            ("couldnt", "couldn't"),
            ("shouldnt", "shouldn't"),
            ("isnt", "isn't"),
            ("arent", "aren't"),
            ("wasnt", "wasn't"),
            ("werent", "weren't"),
            ("hasnt", "hasn't"),
            ("havent", "haven't"),
            ("hadnt", "hadn't"),
        ];

        for (incorrect, correct) in &corrections {
            improved = improved.replace(incorrect, correct);
        }

        improved
    }
}

impl Default for PostProcessor {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(raw_text: &str, is_partial: bool) -> PostProcessRequest {
        PostProcessRequest {
            sequence_id: 7,
            raw_text: raw_text.to_string(),
            is_partial,
            timestamp: "00:00:07".to_string(),
        }
    }

    #[test]
    fn text_helpers_remove_repetition_artifacts_and_normalize_sentences() {
        assert_eq!(
            PostProcessor::clean_repetitive_text("we we we need to go"),
            "we need to go"
        );
        assert_eq!(
            PostProcessor::clean_repetitive_text("we need we need to go"),
            "we need to go"
        );
        assert_eq!(
            PostProcessor::clean_repetitive_text("one two"),
            "one two"
        );
        assert_eq!(
            PostProcessor::remove_artifacts("uh I um think hmm maybe uhh now"),
            "I think maybe now"
        );
        assert_eq!(
            PostProcessor::normalize_text("  hello .  how are you ?  "),
            "Hello. how are you?"
        );
        assert_eq!(PostProcessor::normalize_text(""), "");
        assert_eq!(
            PostProcessor::apply_contextual_improvements(
                "cant wont dont doesnt didnt wouldnt couldnt shouldnt isnt arent wasnt werent hasnt havent hadnt"
            ),
            "can't won't don't doesn't didn't wouldn't couldn't shouldn't isn't aren't wasn't weren't hasn't haven't hadn't"
        );
    }

    #[tokio::test]
    async fn processing_skips_short_text_and_contextual_edits_for_partials() {
        assert_eq!(
            PostProcessor::process_text(&request("uh", false))
                .await
                .unwrap(),
            "uh"
        );
        assert_eq!(
            PostProcessor::process_text(&request("we cant do that", true))
                .await
                .unwrap(),
            "We cant do that"
        );
        assert_eq!(
            PostProcessor::process_text(&request("we cant do that", false))
                .await
                .unwrap(),
            "We can't do that"
        );
    }

    #[tokio::test]
    async fn background_worker_preserves_request_metadata_and_confidence() {
        let processor = PostProcessor::new();
        processor
            .process_async(request("hello hello um world", true))
            .unwrap();
        let response = processor.recv().await.unwrap();
        assert_eq!(response.sequence_id, 7);
        assert_eq!(response.processed_text, "Hello world");
        assert_eq!(response.confidence, 0.8);
        assert!(response.is_partial);
        assert_eq!(response.timestamp, "00:00:07");

        assert!(processor.try_recv().await.is_none());

        processor
            .process_async(request("we dont need that", false))
            .unwrap();
        let final_response = processor.recv().await.unwrap();
        assert_eq!(final_response.processed_text, "We don't need that");
        assert_eq!(final_response.confidence, 0.95);
        assert!(!final_response.is_partial);
    }
}
