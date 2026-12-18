-- Additive internal collaboration tables for 51自营询价接待 (ocean / victor / super_admin shared desk).
-- Safe to run multiple times (CREATE TABLE IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS official_mall_inquiry_claims (
  conversationId INT NOT NULL PRIMARY KEY,
  claimedByAdminUserId INT NOT NULL,
  claimedByName VARCHAR(128) NOT NULL,
  claimedByUsername VARCHAR(64) NOT NULL,
  claimedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS official_mall_inquiry_reply_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  messageId INT NOT NULL,
  conversationId INT NOT NULL,
  adminUserId INT NOT NULL,
  adminName VARCHAR(128) NOT NULL,
  adminUsername VARCHAR(64) NOT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_om_reply_message (messageId),
  KEY idx_om_reply_conv (conversationId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
