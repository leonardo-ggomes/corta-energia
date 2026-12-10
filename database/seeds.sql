-- ========================================================
-- SENTRY: CARGA DE DADOS INICIAIS (SEEDS)
-- Compatibilidade: MariaDB 10.4+ / MySQL 8.0+ / HeidiSQL
-- ========================================================

USE `sentry_db`;

SET FOREIGN_KEY_CHECKS = 0;

-- 1. Perfis de Acesso
INSERT INTO `roles` (`id`, `name`, `description`) VALUES
(1, 'ADMIN', 'Administrador da Coordenação e Gestores de Segurança'),
(2, 'USER', 'Usuário Comum (Professores e Funcionários Institucionais)')
ON DUPLICATE KEY UPDATE `name` = VALUES(`name`);

-- 2. Usuários
-- Senha do admin: admin123
-- Senha dos demais: senha123
INSERT INTO `users` (`id`, `role_id`, `name`, `email`, `password_hash`, `job_title`, `institutional_id`, `status`) VALUES
(1, 1, 'Administrador do Sistema', 'admin@sentry.senai.br', '$2b$10$3cXnjuR6YNewMz.hcEydWezGnVp.JQOG7Mu6NfcDn5.LGsvWTCURa', 'COORDENADOR', 'INST-ADM-001', 'ACTIVE'),
(2, 2, 'Prof. José Pereira de Oliveira', 'jose.oliveira@sentry.senai.br', '$2b$10$yLOzENJEMCjDJwyjAPqlVOpLhbzPQuaWHaLLT2qbruD4RyJpbYc4O', 'PROFESSOR', 'INST-PROF-002', 'ACTIVE'),
(3, 2, 'Prof. Ronaldo Neto Garcia', 'ronaldo.garcia@sentry.senai.br', '$2b$10$yLOzENJEMCjDJwyjAPqlVOpLhbzPQuaWHaLLT2qbruD4RyJpbYc4O', 'PROFESSOR', 'INST-PROF-005', 'ACTIVE'),
(4, 2, 'Carlos Eduardo (Conta Desativada)', 'carlos.inativo@sentry.senai.br', '$2b$10$yLOzENJEMCjDJwyjAPqlVOpLhbzPQuaWHaLLT2qbruD4RyJpbYc4O', 'TECNICO_LAB', 'INST-TEC-099', 'INACTIVE')
ON DUPLICATE KEY UPDATE `email` = VALUES(`email`);

-- 3. Salas
INSERT INTO `rooms` (`id`, `room_code`, `name`, `block`, `description`, `status`) VALUES
(1, 'LAB-ELETRO-A', 'Laboratório de Eletroeletrônica A', 'Bloco Tecnológico', 'Bancadas de osciloscópios e kits didáticos', 'ACTIVE'),
(2, 'LAB-DEV-1', 'Laboratório de Software 01', 'Bloco A', 'Laboratório de programação com 30 computadores', 'ACTIVE'),
(3, 'SALA-ADM', 'Coordenação Pedagógica', 'Bloco Central', 'Sala de reuniões e arquivos da coordenação', 'ACTIVE'),
(4, 'SALA-DEPOSITO-4', 'Depósito de Materiais 04', 'Bloco C', 'Sala desativada para reformas', 'INACTIVE')
ON DUPLICATE KEY UPDATE `room_code` = VALUES(`room_code`);

-- 4. Dispositivos ESP32
-- API Key Tokens de Demonstração / Teste:
-- ESP32-ELETRO-A -> sentry_esp32_secret_token_lab_a_2026
-- ESP32-DEV-1    -> sentry_esp32_secret_token_dev_1_2026
-- ESP32-ADM      -> sentry_esp32_secret_token_adm_2026
INSERT INTO `devices` (`id`, `device_id`, `name`, `room_id`, `api_key_hash`, `status`, `connection_status`, `firmware_version`) VALUES
(1, 'ESP32-ELETRO-A', 'Controlador Lab Eletro A', 1, '96ef7f993abb1e091b0adb0406e0bc5b2d824ba783170bd55d0870bec16a569a', 'ACTIVE', 'ONLINE', '1.0.0'),
(2, 'ESP32-DEV-1', 'Controlador Lab Dev 01', 2, '5f1e9b960df4ef4663d6ffa04815f5e132b0deb2c81eff558d32f0e25a8dfdfa', 'ACTIVE', 'ONLINE', '1.0.0'),
(3, 'ESP32-ADM', 'Controlador Coordenação', 3, 'e7125804860c978891c7e94fe78ce84cbdb291f1240616bb5394d8fed7ad0b36', 'ACTIVE', 'OFFLINE', '1.0.0')
ON DUPLICATE KEY UPDATE `device_id` = VALUES(`device_id`);

-- 5. Cartões RFID
INSERT INTO `rfid_cards` (`id`, `user_id`, `rfid_uid`, `label`, `status`) VALUES
(1, 2, '00A1B2C3D4', 'Crachá Titular José', 'ACTIVE'),
(2, 3, '11E2F3A4B5', 'Crachá Titular Ronaldo', 'ACTIVE'),
(3, 2, '99DEADBEEF', 'Cartão Provisório Perdido', 'REVOKED'),
(4, 4, '55AABBCCDD', 'Crachá Carlos Inativo', 'ACTIVE')
ON DUPLICATE KEY UPDATE `rfid_uid` = VALUES(`rfid_uid`);

-- 6. Permissões de Acesso (Sem valid_from nem valid_until)
-- José tem acesso ao LAB-ELETRO-A e ao LAB-DEV-1
-- Ronaldo tem acesso apenas à SALA-ADM
INSERT INTO `access_permissions` (`id`, `user_id`, `room_id`, `status`, `granted_by_user_id`) VALUES
(1, 2, 1, 'ACTIVE', 1), -- José no Lab Eletro A
(2, 2, 2, 'ACTIVE', 1), -- José no Lab Dev 1
(3, 3, 3, 'ACTIVE', 1)  -- Ronaldo na Coordenação
ON DUPLICATE KEY UPDATE `status` = VALUES(`status`);

-- 7. Notificações Iniciais
INSERT INTO `notifications` (`id`, `title`, `message`, `severity`, `read_status`, `device_id`, `room_id`) VALUES
(1, 'Dispositivo Offline Detectado', 'O dispositivo ESP32-ADM da sala Coordenação Pedagógica está sem comunicação recente.', 'WARNING', 'UNREAD', 3, 3),
(2, 'Sistema SENTRY Inicializado', 'Serviço de controle de acesso ativo e aguardando solicitações dos ESP32.', 'INFO', 'READ', NULL, NULL);

-- 8. Registros Demonstrativos em access_logs
INSERT INTO `access_logs` (`id`, `request_id`, `device_id`, `room_id`, `user_id`, `card_id`, `device_code_received`, `rfid_uid_received`, `decision`, `reason_code`, `created_at`) VALUES
(1, 'REQ-DEMO-001', 1, 1, 2, 1, 'ESP32-ELETRO-A', '00A1B2C3D4', 'APPROVED', 'ACCESS_GRANTED', DATE_SUB(NOW(), INTERVAL 2 HOUR)),
(2, 'REQ-DEMO-002', 2, 2, 2, 1, 'ESP32-DEV-1', '00A1B2C3D4', 'APPROVED', 'ACCESS_GRANTED', DATE_SUB(NOW(), INTERVAL 1 HOUR)),
(3, 'REQ-DEMO-003', 1, 1, 3, 2, 'ESP32-ELETRO-A', '11E2F3A4B5', 'DENIED', 'NO_ROOM_PERMISSION', DATE_SUB(NOW(), INTERVAL 30 MINUTE)),
(4, 'REQ-DEMO-004', 1, 1, NULL, NULL, 'ESP32-ELETRO-A', '9999999999', 'DENIED', 'UNKNOWN_CARD', DATE_SUB(NOW(), INTERVAL 10 MINUTE))
ON DUPLICATE KEY UPDATE `request_id` = VALUES(`request_id`);

SET FOREIGN_KEY_CHECKS = 1;
