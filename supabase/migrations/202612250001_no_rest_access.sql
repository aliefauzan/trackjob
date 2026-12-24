-- TrackJob reads and writes its tables only through the server, over SUPABASE_DATABASE_URL. The browser uses Supabase
-- for signing in, nothing else. An account that could write rows through the REST API with the public key could name
-- another account's PDF in `documents`, or put a task or a setting in place that the server never checks.
-- Row level security stays on as the second lock.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
