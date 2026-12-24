-- Live Canvas: an app that was brought in can need a setting of its own, such as where its dev database is.
-- It is kept like the other keys (sealed by the canvas, readable only by the canvas), one row for each app.
alter table canvas.keys drop constraint keys_kind_check;
alter table canvas.keys add constraint keys_kind_check
  check (kind in ('ai', 'github', 'vercel', 'cloudflare') or kind ~ '^env:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');
