-- Filernas innehåll. Demon behöver då bara en databas och ingen separat fillagring.
create table stored_files (
  path text primary key,
  content bytea not null,
  created_at timestamptz not null default now()
);
alter table stored_files enable row level security;
