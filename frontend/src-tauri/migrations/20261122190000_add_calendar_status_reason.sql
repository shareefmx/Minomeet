-- Add status_reason to calendar_accounts to store specific OAuth / store failure explanations
ALTER TABLE calendar_accounts ADD COLUMN status_reason TEXT;
