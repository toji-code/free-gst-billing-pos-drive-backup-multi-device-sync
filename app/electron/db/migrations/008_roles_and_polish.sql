-- ====================================================================
-- MIGRATION 008: User Roles & Permissions, PIN Lock & Application Polish
-- ====================================================================

-- 1. Users & Roles Master (urp_users)
CREATE TABLE IF NOT EXISTS urp_users (
    user_id INTEGER PRIMARY KEY AUTOINCREMENT,
    username VARCHAR(64) NOT NULL UNIQUE,
    role VARCHAR(32) NOT NULL DEFAULT 'ADMIN', -- ADMIN, BILLER, ACCOUNTANT
    pin_hash VARCHAR(128) DEFAULT NULL,        -- Optional 4-digit PIN hash (SHA-256)
    is_active INTEGER DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Indexes for fast user lookup
CREATE INDEX IF NOT EXISTS idx_users_username ON urp_users(username);
CREATE INDEX IF NOT EXISTS idx_users_role ON urp_users(role);

-- 3. Seed Default System Users
INSERT OR IGNORE INTO urp_users (user_id, username, role, pin_hash, is_active)
VALUES 
    (1, 'Owner', 'OWNER', NULL, 1),
    (2, 'Counter Biller', 'BILLER', NULL, 1),
    (3, 'Senior Accountant', 'ACCOUNTANT', NULL, 1);
