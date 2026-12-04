-- Renombrar email → username en users
ALTER TABLE `users` DROP INDEX `users_email_key`;
ALTER TABLE `users` CHANGE `email` `username` VARCHAR(32) NOT NULL;
UPDATE `users`
SET `username` = LOWER(SUBSTRING_INDEX(`username`, '@', 1))
WHERE `username` LIKE '%@%';
CREATE UNIQUE INDEX `users_username_key` ON `users`(`username`);

-- Renombrar email → username en login_attempts
ALTER TABLE `login_attempts` DROP INDEX `login_attempts_email_created_at_idx`;
ALTER TABLE `login_attempts` CHANGE `email` `username` VARCHAR(32) NOT NULL;
UPDATE `login_attempts`
SET `username` = LOWER(SUBSTRING_INDEX(`username`, '@', 1))
WHERE `username` LIKE '%@%';
CREATE INDEX `login_attempts_username_created_at_idx` ON `login_attempts`(`username`, `created_at`);
