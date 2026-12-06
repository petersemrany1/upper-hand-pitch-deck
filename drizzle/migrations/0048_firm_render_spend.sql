-- Price approval is specific to one immutable greeting revision.
alter table public.legal_firm_final_videos add column if not exists authorised_render_key text;
