-- The PDF maker stores the compiled PDF on the queued row: it needs to update bytes_b64.
grant update (bytes_b64) on jobs.files to authenticated;
