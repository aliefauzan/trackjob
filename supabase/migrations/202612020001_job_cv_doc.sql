-- The CV actually sent for a job lives as a tab in the CV Google Doc, not in TrackJob.
-- Store that tab's link (and its tab name) per job.
alter table public.jobs add column if not exists cv_doc_url text;
alter table public.jobs add column if not exists cv_doc_label text;
