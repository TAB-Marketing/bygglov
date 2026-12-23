-- Byggflöde, grundschema. Samma SQL körs i demoläget (PGlite) och är tänkt för Supabase.
-- RLS är påslaget utan policies: allt nekas för anon/authenticated tills policies skrivs.
-- Appens server är enda vägen in, och kontrollerar organisation och roll i src/services.

create type case_status as enum (
  'draft','documents_received','reviewing','customer_action_required','ready_for_submission',
  'submitting','submitted','registered','supplementation_required','supplementation_review',
  'under_municipal_review','approved','rejected','withdrawn','archived'
);
create type document_type as enum (
  'floor_plan','facade_drawing','section_drawing','site_plan','zoning_plan','land_section',
  'technical_description','control_plan','new_construction_map','application_form',
  'power_of_attorney','municipal_decision','municipal_correspondence','other'
);
create type organization_role as enum ('owner','project_manager','viewer');

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  organization_number text,
  slug text not null unique,
  email text,
  created_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text not null,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table organization_members (
  organization_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role organization_role not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table internal_users (
  user_id uuid primary key references profiles(id) on delete cascade,
  role text not null check (role in ('reviewer','super_admin')),
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table municipalities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  municipality_code text not null unique,
  county text,
  building_permit_email text,
  submission_method text not null default 'unknown' check (submission_method in ('email','e_service','manual','unknown')),
  max_attachment_size_mb integer,
  submission_instructions text,
  verification_status text not null default 'unverified' check (verification_status in ('demo','unverified','verified','outdated')),
  last_verified_at timestamptz
);

create table municipal_rule_sets (
  id uuid primary key default gen_random_uuid(),
  municipality_id uuid not null references municipalities(id) on delete cascade,
  project_type text not null,
  version integer not null default 1,
  title text not null,
  source_url text,
  verification_status text not null default 'draft' check (verification_status in ('demo','draft','verified','outdated')),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (municipality_id, project_type, version)
);
create unique index one_active_rule_set on municipal_rule_sets (municipality_id, project_type) where is_active;

create table municipal_requirements (
  id uuid primary key default gen_random_uuid(),
  rule_set_id uuid not null references municipal_rule_sets(id) on delete cascade,
  requirement_key text not null,
  title text not null,
  description text not null,
  document_type document_type,
  is_required boolean not null,
  source_reference text,
  sort_order integer not null default 0,
  unique (rule_set_id, requirement_key)
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  first_name text not null,
  last_name text not null,
  email text not null,
  phone text,
  created_at timestamptz not null default now(),
  unique (id, organization_id)
);

create table case_number_counters (year integer primary key, last_number integer not null);

create function next_case_number() returns text language plpgsql as $$
declare y integer := extract(year from now() at time zone 'Europe/Stockholm'); n integer;
begin
  insert into case_number_counters (year, last_number) values (y, 1)
    on conflict (year) do update set last_number = case_number_counters.last_number + 1
    returning last_number into n;
  return 'BF-' || y || '-' || lpad(n::text, 4, '0');
end $$;

create table cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  case_number text not null unique,
  external_reference text,
  title text not null,
  property_designation text not null,
  property_address text,
  postal_code text,
  city text,
  municipality_id uuid not null references municipalities(id),
  customer_id uuid not null,
  assigned_to uuid references profiles(id),
  reviewer_id uuid references profiles(id),
  created_by uuid references profiles(id),
  project_type text not null,
  house_model text,
  description text,
  status case_status not null default 'draft',
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  municipal_case_number text,
  submitted_at timestamptz,
  registered_at timestamptz,
  decision_date date,
  decision_type text check (decision_type in ('approved','rejected','withdrawn')),
  -- Kommunens tidsfrist. Skrivs aldrig över av interna datum, de ligger på uppgifterna.
  municipal_deadline date,
  review_requested_at timestamptz,
  last_activity_at timestamptz not null default now(),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (customer_id, organization_id) references customers (id, organization_id)
);
create index cases_org_status on cases (organization_id, status);
create index cases_org_activity on cases (organization_id, last_activity_at desc);
create index cases_municipal_number on cases (municipal_case_number);

create table documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  document_group_id uuid not null default gen_random_uuid(),
  document_type document_type not null,
  original_filename text not null,
  storage_path text not null unique,
  mime_type text not null,
  file_size_bytes bigint not null,
  checksum_sha256 text not null,
  version integer not null default 1,
  is_current boolean not null default true,
  source text not null check (source in ('customer_upload','internal_upload','municipality','generated','signature')),
  review_status text not null default 'pending' check (review_status in ('pending','passed','warning','failed','manual_review')),
  uploaded_by uuid references profiles(id),
  page_count integer,
  text_content text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  unique (document_group_id, version),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade
);
create unique index one_current_version on documents (document_group_id) where is_current;
create index documents_case on documents (case_id, document_type);

create table authorizations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  customer_id uuid not null,
  provider text not null default 'mock' check (provider in ('mock','verified','scrive')),
  status text not null check (status in ('pending','signed','declined','expired','revoked')),
  scope text not null,
  authorization_text text not null,
  signing_token_hash text unique,
  signing_token_expires_at timestamptz,
  requested_at timestamptz not null default now(),
  signed_at timestamptz,
  expires_at timestamptz,
  signed_document_id uuid references documents(id),
  is_simulated boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade,
  foreign key (customer_id, organization_id) references customers (id, organization_id)
);
create index authorizations_case on authorizations (case_id, status);
-- Högst en levande fullmakt per ärende och undertecknare.
create unique index one_live_authorization on authorizations (case_id, customer_id) where status in ('pending','signed');

create table preflight_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  rule_set_id uuid references municipal_rule_sets(id),
  status text not null check (status in ('queued','processing','completed','failed','stale')),
  step text,
  provider text not null,
  prompt_version text not null,
  input_fingerprint text not null,
  overall_result text check (overall_result in ('passed','warnings','blocked')),
  summary text,
  error_message text,
  triggered_by uuid references profiles(id),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade
);
create index preflight_runs_case on preflight_runs (case_id, created_at desc);
create unique index one_running_preflight on preflight_runs (case_id) where status in ('queued','processing');

create table preflight_results (
  id uuid primary key default gen_random_uuid(),
  preflight_run_id uuid not null references preflight_runs(id) on delete cascade,
  document_id uuid references documents(id),
  document_type document_type,
  check_key text not null,
  title text not null,
  -- rule = räknas fram ur ärendets data, text = läst ur PDF:ens textlager, ai = AI-leverantören
  method text not null check (method in ('rule','text','ai')),
  result text not null check (result in ('passed','warning','failed','not_applicable','unable_to_verify')),
  severity text not null check (severity in ('info','warning','blocking')),
  confidence numeric check (confidence is null or confidence between 0 and 1),
  explanation text not null,
  recommendation text,
  page integer,
  source_reference text,
  override_result text check (override_result in ('passed','failed','not_applicable')),
  override_reason text,
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  sort_order integer not null default 0
);
create index preflight_results_run on preflight_results (preflight_run_id);

create table submission_drafts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  submission_type text not null check (submission_type in ('initial','supplementation')),
  version integer not null,
  channel text not null check (channel in ('email','e_service','manual')),
  recipient_email text,
  subject text not null,
  body_text text not null,
  status text not null check (status in ('draft','invalidated','sent')),
  input_fingerprint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, version),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade
);
create unique index one_open_draft on submission_drafts (case_id) where status = 'draft';

create table submission_draft_documents (
  draft_id uuid not null references submission_drafts(id) on delete cascade,
  document_id uuid not null references documents(id),
  included boolean not null default true,
  sort_order integer not null,
  primary key (draft_id, document_id)
);

create table submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  draft_id uuid not null references submission_drafts(id),
  submission_type text not null,
  channel text not null,
  status text not null check (status in ('sending','sent','failed','uncertain','manually_confirmed')),
  recipient_email text,
  subject_snapshot text not null,
  body_snapshot text not null,
  approved_by uuid not null references profiles(id),
  approved_at timestamptz not null default now(),
  sent_at timestamptz,
  provider text not null,
  provider_message_id text,
  idempotency_key text not null unique,
  is_simulated boolean not null default true,
  receipt_reference text,
  error_message text,
  created_at timestamptz not null default now(),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade
);
-- Ett utkast kan bara leda till ett lyckat inskick, även vid dubbelklick och samtidiga administratörer.
create unique index one_live_submission_per_draft on submissions (draft_id) where status <> 'failed';

create table submission_documents (
  submission_id uuid not null references submissions(id) on delete cascade,
  document_id uuid not null references documents(id),
  filename_snapshot text not null,
  checksum_snapshot text not null,
  version_snapshot integer not null,
  sort_order integer not null,
  primary key (submission_id, document_id)
);

create table email_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id) on delete cascade,
  case_id uuid references cases(id) on delete cascade,
  submission_id uuid references submissions(id) on delete cascade,
  direction text not null check (direction in ('inbound','outbound')),
  -- customer = till slutkund eller byggföretag, municipality = till eller från kommunen
  audience text not null check (audience in ('customer','municipality')),
  provider text not null,
  provider_message_id text not null unique,
  in_reply_to text,
  sender_email text not null,
  recipient_email text not null,
  subject text not null,
  body_text text not null,
  status text not null check (status in ('received','sent','failed','unmatched','pending_review','processed','dismissed')),
  matching_method text,
  sender_trusted boolean,
  is_simulated boolean not null default true,
  created_at timestamptz not null default now()
);
create index email_messages_case on email_messages (case_id, created_at desc);

create table email_parse_results (
  id uuid primary key default gen_random_uuid(),
  email_message_id uuid not null unique references email_messages(id) on delete cascade,
  parser_version text not null,
  classification text not null,
  result jsonb not null,
  review_reasons jsonb not null default '[]',
  processing_status text not null check (processing_status in ('pending','applied','rejected')),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table supplementation_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  source text not null check (source in ('internal','municipality')),
  source_email_id uuid references email_messages(id) on delete set null,
  round_number integer not null,
  title text not null,
  description text not null,
  deadline date,
  status text not null check (status in ('open','ready_for_review','resolved')),
  created_by uuid references profiles(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (case_id, source, round_number),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  supplementation_request_id uuid references supplementation_requests(id) on delete cascade,
  title text not null,
  description text,
  document_type document_type,
  audience text not null default 'customer' check (audience in ('customer','internal')),
  status text not null default 'open' check (status in ('open','in_progress','completed','cancelled')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  assigned_to uuid references profiles(id),
  due_date date,
  completed_at timestamptz,
  completed_by uuid references profiles(id),
  deduplication_key text unique,
  created_at timestamptz not null default now(),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade
);
create index tasks_org on tasks (organization_id, status, due_date);

create table case_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  event_type text not null,
  title text not null,
  description text,
  actor_type text not null check (actor_type in ('user','internal','system','ai','municipality','customer')),
  actor_id uuid references profiles(id),
  visibility text not null default 'customer' check (visibility in ('customer','internal')),
  old_status case_status,
  new_status case_status,
  created_at timestamptz not null default now(),
  foreign key (case_id, organization_id) references cases (id, organization_id) on delete cascade
);
create index case_events_case on case_events (case_id, created_at desc);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  case_id uuid references cases(id) on delete cascade,
  title text not null,
  message text not null,
  action_url text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on notifications (user_id, read_at);

create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid,
  actor_id uuid,
  actor_type text not null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb,
  created_at timestamptz not null default now()
);

-- Tidslinje och audit-logg är append-only.
create function forbid_change() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name; end $$;
create trigger case_events_append_only before update on case_events for each row execute function forbid_change();
create trigger audit_logs_append_only before update or delete on audit_logs for each row execute function forbid_change();

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = current_schema() loop
    execute format('alter table %I.%I enable row level security', current_schema(), t);
  end loop;
end $$;
