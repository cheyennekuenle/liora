-- Keep presets in vaults the general workspace routes never select.
ALTER TABLE liora_vaults
  DROP CONSTRAINT liora_vaults_vault_id_check,
  ADD CONSTRAINT liora_vaults_vault_id_check CHECK (
    vault_id IN ('owner', 'preset:owner') OR
    vault_id ~ '^(preset:)?member:[0-9a-f-]{36}$'
  );
