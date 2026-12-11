-- ========================================================
-- SENTRY: ESQUEMA RELACIONAL DE BANCO DE DADOS
-- Compatibilidade: MariaDB 10.4+ / MySQL 8.0+
-- Suporte a ferramentas: HeidiSQL, phpMyAdmin, DBeaver, CLI
-- ========================================================

-- Criação do banco de dados se não existir
CREATE DATABASE IF NOT EXISTS `sentry_db`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE `sentry_db`;

-- Desativa checagem temporária de foreign keys para criação limpa
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Tabela de Perfis de Acesso Web (roles)
CREATE TABLE IF NOT EXISTS `roles` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `name` VARCHAR(30) NOT NULL UNIQUE COMMENT 'ADMIN ou USER',
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Tabela de Usuários (users)
CREATE TABLE IF NOT EXISTS `users` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `role_id` INT NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `email` VARCHAR(120) NOT NULL UNIQUE,
    `password_hash` VARCHAR(255) NOT NULL,
    `job_title` VARCHAR(80) DEFAULT 'PROFESSOR' COMMENT 'Cargo ou função na instituição',
    `institutional_id` VARCHAR(50) UNIQUE NULL COMMENT 'Matrícula ou crachá institucional',
    `status` VARCHAR(20) DEFAULT 'ACTIVE' COMMENT 'ACTIVE ou INACTIVE',
    `avatar_url` VARCHAR(255) NULL,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_users_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Tabela de Salas (rooms)
CREATE TABLE IF NOT EXISTS `rooms` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `room_code` VARCHAR(50) NOT NULL UNIQUE COMMENT 'Ex: LAB-ELETRO-1, SALA-101',
    `name` VARCHAR(100) NOT NULL COMMENT 'Nome de exibição amigável',
    `block` VARCHAR(50) NULL COMMENT 'Bloco predial ou setor',
    `description` TEXT NULL,
    `status` VARCHAR(20) DEFAULT 'ACTIVE' COMMENT 'ACTIVE ou INACTIVE',
    `map_area_id` VARCHAR(50) NULL COMMENT 'Id do ambiente na planta baixa (ex: p-sala-05)',
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Tabela de Dispositivos Controladores ESP32 (devices)
CREATE TABLE IF NOT EXISTS `devices` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `device_id` VARCHAR(64) NOT NULL UNIQUE COMMENT 'Identificador único do ESP32 (ex: ESP32-ELETRO-A)',
    `name` VARCHAR(100) NOT NULL COMMENT 'Identificação amigável (ex: Fechadura Lab 01)',
    `room_id` INT NOT NULL COMMENT 'Sala física associada ao dispositivo',
    `api_key_hash` VARCHAR(255) NOT NULL COMMENT 'Hash SHA-256 do token do dispositivo',
    `status` VARCHAR(20) DEFAULT 'ACTIVE' COMMENT 'ACTIVE, INACTIVE ou MAINTENANCE',
    `connection_status` VARCHAR(20) DEFAULT 'OFFLINE' COMMENT 'ONLINE ou OFFLINE',
    `last_heartbeat_at` DATETIME NULL COMMENT 'Momento da última comunicação',
    `firmware_version` VARCHAR(50) DEFAULT '1.0.0',
    `ip_address` VARCHAR(45) NULL,
    `mac_address` VARCHAR(17) NULL,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_devices_room` FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Tabela de Cartões RFID (rfid_cards)
CREATE TABLE IF NOT EXISTS `rfid_cards` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `user_id` INT NOT NULL COMMENT 'Usuário proprietário da credencial',
    `rfid_uid` VARCHAR(64) NOT NULL UNIQUE COMMENT 'UID RFID em hexadecimal maiúsculo',
    `label` VARCHAR(100) NULL COMMENT 'Rótulo ex: Cartão Titular',
    `status` VARCHAR(20) DEFAULT 'ACTIVE' COMMENT 'ACTIVE, INACTIVE, LOST ou REVOKED',
    `issued_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_cards_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Tabela de Permissões de Acesso por Sala (access_permissions)
-- REGRA FUNDAMENTAL: Sem datas de início/término (sem valid_from ou valid_until)
CREATE TABLE IF NOT EXISTS `access_permissions` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `user_id` INT NOT NULL,
    `room_id` INT NOT NULL,
    `status` VARCHAR(20) DEFAULT 'ACTIVE' COMMENT 'ACTIVE ou REVOKED',
    `granted_by_user_id` INT NULL COMMENT 'Administrador que concedeu a permissão',
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `uk_user_room_permission` UNIQUE (`user_id`, `room_id`),
    CONSTRAINT `fk_perm_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_perm_room` FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_perm_grantor` FOREIGN KEY (`granted_by_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Tabela de Logs de Tentativas de Acesso (access_logs)
CREATE TABLE IF NOT EXISTS `access_logs` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `request_id` VARCHAR(128) NOT NULL UNIQUE COMMENT 'UUID exclusivo da solicitação para rastreamento',
    `device_id` INT NULL COMMENT 'Dispositivo identificado (NULL se desconhecido)',
    `room_id` INT NULL COMMENT 'Sala vinculada ao dispositivo no momento da tentativa',
    `user_id` INT NULL COMMENT 'Usuário identificado pelo RFID (NULL se desconhecido)',
    `card_id` INT NULL COMMENT 'Cartão identificado (NULL se desconhecido)',
    `device_code_received` VARCHAR(64) NOT NULL COMMENT 'Valor de device_id bruto recebido',
    `rfid_uid_received` VARCHAR(64) NOT NULL COMMENT 'UID RFID recebido bruto',
    `decision` VARCHAR(20) NOT NULL COMMENT 'APPROVED, DENIED ou ERROR',
    `reason_code` VARCHAR(50) NOT NULL COMMENT 'Código do motivo (ex: ACCESS_GRANTED, UNKNOWN_CARD)',
    `door_open_confirmed_at` DATETIME NULL COMMENT 'Preenchido APENAS após confirmação física do ESP32',
    `ip_address` VARCHAR(45) NULL,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_logs_device` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_logs_room` FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_logs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_logs_card` FOREIGN KEY (`card_id`) REFERENCES `rfid_cards` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Tabela de Notificações Administrativas (notifications)
CREATE TABLE IF NOT EXISTS `notifications` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `title` VARCHAR(150) NOT NULL,
    `message` TEXT NOT NULL,
    `severity` VARCHAR(20) DEFAULT 'INFO' COMMENT 'INFO, WARNING, CRITICAL ou SUCCESS',
    `read_status` VARCHAR(20) DEFAULT 'UNREAD' COMMENT 'UNREAD ou READ',
    `device_id` INT NULL,
    `room_id` INT NULL,
    `access_log_id` INT NULL,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_notif_device` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_notif_room` FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_notif_log` FOREIGN KEY (`access_log_id`) REFERENCES `access_logs` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Tabela de Auditoria Administrativa (admin_audit_logs)
CREATE TABLE IF NOT EXISTS `admin_audit_logs` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `actor_user_id` INT NULL COMMENT 'Administrador que realizou a ação',
    `action` VARCHAR(64) NOT NULL COMMENT 'Ex: CREATE_USER, REVOKE_CARD, GRANT_PERMISSION',
    `target_type` VARCHAR(50) NOT NULL COMMENT 'USER, CARD, ROOM, DEVICE, PERMISSION',
    `target_id` VARCHAR(64) NOT NULL,
    `details` TEXT NULL COMMENT 'JSON com detalhes das alterações sem expor credenciais',
    `ip_address` VARCHAR(45) NULL,
    `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_audit_actor` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Índices para otimização de consultas e relatórios
CREATE INDEX `idx_users_email` ON `users` (`email`);
CREATE INDEX `idx_devices_code` ON `devices` (`device_id`);
CREATE INDEX `idx_rfid_cards_uid` ON `rfid_cards` (`rfid_uid`);
CREATE INDEX `idx_permissions_user_room` ON `access_permissions` (`user_id`, `room_id`);
CREATE INDEX `idx_access_logs_created` ON `access_logs` (`created_at` DESC);
CREATE INDEX `idx_access_logs_user` ON `access_logs` (`user_id`);
CREATE INDEX `idx_access_logs_room` ON `access_logs` (`room_id`);
CREATE INDEX `idx_access_logs_device` ON `access_logs` (`device_id`);
CREATE INDEX `idx_access_logs_decision` ON `access_logs` (`decision`);
CREATE INDEX `idx_notif_created` ON `notifications` (`created_at` DESC);

-- Visão Detalhada para Consulta de Histórico de Acessos
CREATE OR REPLACE VIEW `vw_access_log_details` AS
SELECT 
    al.id AS log_id,
    al.request_id,
    al.created_at AS event_time,
    al.decision,
    al.reason_code,
    al.rfid_uid_received,
    al.device_code_received,
    al.door_open_confirmed_at,
    al.ip_address,
    -- Dados da Sala
    r.id AS room_id,
    COALESCE(r.room_code, 'N/A') AS room_code,
    COALESCE(r.name, 'Sala Desconhecida') AS room_name,
    r.block AS room_block,
    -- Dados do Dispositivo
    d.id AS device_internal_id,
    d.device_id AS registered_device_code,
    COALESCE(d.name, 'Dispositivo Não Identificado') AS device_name,
    d.connection_status AS device_connection_status,
    -- Dados do Usuário
    u.id AS user_id,
    COALESCE(u.name, 'Usuário Não Identificado') AS user_name,
    u.email AS user_email,
    u.job_title AS user_job_title,
    u.status AS user_status,
    -- Dados do Cartão
    c.id AS card_id,
    c.label AS card_label,
    c.status AS card_status
FROM `access_logs` al
LEFT JOIN `devices` d ON al.device_id = d.id
LEFT JOIN `rooms` r ON al.room_id = r.id
LEFT JOIN `users` u ON al.user_id = u.id
LEFT JOIN `rfid_cards` c ON al.card_id = c.id;

SET FOREIGN_KEY_CHECKS = 1;
