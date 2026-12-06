-- ====================================================================
-- MIGRATION 024: Direct Website Checkout API Relay Identity & Settings
-- ====================================================================
-- Added columns to online_store_config (idempotently via runner.ts ensureColumn):
--   store_uid TEXT
--   store_api_secret TEXT
--   order_relay_url TEXT DEFAULT 'https://bgs-order-relay.mrxunknowngaming.workers.dev'
--   enable_direct_web_orders INTEGER NOT NULL DEFAULT 1

UPDATE online_store_config
SET order_relay_url = 'https://bgs-order-relay.mrxunknowngaming.workers.dev'
WHERE order_relay_url IS NULL OR TRIM(order_relay_url) = '';
