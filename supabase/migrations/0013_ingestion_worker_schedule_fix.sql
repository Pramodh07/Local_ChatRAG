-- Append-only correction: schedule the ingestion worker only after each required
-- Vault secret exists independently. Migration 0012 used count(*) = 2 on a
-- grouped name query, which could never match either secret row.

do $schedule$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    return;
  end if;

  begin
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
  exception when others then
    return;
  end;

  if not exists (select 1 from pg_namespace where nspname = 'vault') then
    return;
  end if;

  if not exists (
    select 1
    from vault.secrets
    where name = 'atlas_ingestion_worker_url'
  ) then
    return;
  end if;

  if not exists (
    select 1
    from vault.secrets
    where name = 'atlas_ingestion_worker_secret'
  ) then
    return;
  end if;

  if not exists (select 1 from cron.job where jobname = 'atlas-ingestion-worker') then
    perform cron.schedule(
      'atlas-ingestion-worker',
      '* * * * *',
      $job$
      select net.http_post(
        url := (
          select decrypted_secret from vault.decrypted_secrets
          where name = 'atlas_ingestion_worker_url' limit 1
        ),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (
            select decrypted_secret from vault.decrypted_secrets
            where name = 'atlas_ingestion_worker_secret' limit 1
          )
        ),
        body := '{}'::jsonb
      )
      $job$
    );
  end if;
end
$schedule$;
