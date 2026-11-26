-- Migration: Add duration column to meetings table
-- Supports tracking meeting duration in seconds
ALTER TABLE meetings ADD COLUMN duration REAL;
