-- Fanen Investeringer: en liste over aktier, ETF'er og investeringsforeninger
-- med kurser (Yahoo Finance), nyheder (Google News) og AI analyser. Bygget
-- efter den lokale app Aktieradar. Data er fælles for husstanden som resten
-- af appen, og tabellerne rører ikke budgettets egne tabeller.

-- Et papir på listen. id er et læsbart slug (fx 'NOVO-B'), som bruges i
-- adressen /investeringer/<id> - det ændres ikke, når navn eller ticker
-- rettes, så links og bogmærker bliver ved med at virke.
create table budget.investments (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Navnet bruges også som søgeord til nyhederne.
  name text not null check (char_length(btrim(name)) between 1 and 80),
  ticker text not null default '' check (char_length(ticker) <= 20),
  -- Yahoo Finance symbolet (fx 'NOVO-B.CO'). Slås op én gang og gemmes.
  symbol text check (char_length(symbol) <= 40),
  -- Seneste kurs: {symbol, price, currency, changePct, ytdPct, m6Pct, y1Pct, marketTime, exchange, at}
  quote jsonb,
  -- AI beskrivelse af selskabet.
  profile jsonb,
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- To papirer må ikke have samme navn (uden forskel på store og små bogstaver).
create unique index investments_name_lower_key on budget.investments (lower(name));

alter table budget.investments enable row level security;

create policy "husstanden har fuld adgang til investments"
  on budget.investments
  for all
  using (budget.is_household_member())
  with check (budget.is_household_member());

-- Hentede nyheder pr. papir og periode (7, 14 eller 28 dage).
create table budget.investment_news (
  investment_id text not null
    references budget.investments(id) on delete cascade on update cascade,
  period int not null check (period in (7, 14, 28)),
  fetched_at timestamptz not null default now(),
  -- [{title, source, url, date (ms), kind, tone?}], højst 120.
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  primary key (investment_id, period)
);

alter table budget.investment_news enable row level security;

create policy "husstanden har fuld adgang til investment_news"
  on budget.investment_news
  for all
  using (budget.is_household_member())
  with check (budget.is_household_member());

-- Antal nyheder pr. papir og periode, uden selve overskrifterne. Bruges af
-- listen og oversigten, så de ikke skal hente alle overskrifter.
-- security_invoker: RLS på investment_news gælder også gennem viewet.
create view budget.investment_news_counts
  with (security_invoker = true)
as
  select investment_id, period, fetched_at, jsonb_array_length(items) as item_count
  from budget.investment_news;

-- Seneste AI analyse pr. papir og periode. data har samme form som i
-- Aktieradar: {stance, confidence, headline, summary, drivers, risks,
-- outlook, watch, createdAt, basedOn, newsFetchedAt, by}.
create table budget.investment_analyses (
  investment_id text not null
    references budget.investments(id) on delete cascade on update cascade,
  period int not null check (period in (7, 14, 28)),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  primary key (investment_id, period)
);

alter table budget.investment_analyses enable row level security;

create policy "husstanden har fuld adgang til investment_analyses"
  on budget.investment_analyses
  for all
  using (budget.is_household_member())
  with check (budget.is_household_member());

-- Én række med indstillinger og status for den daglige opdatering.
create table budget.investment_settings (
  id int primary key default 1 check (id = 1),
  auto_update boolean not null default true,
  -- Den automatiske opdatering laver også AI analyser (koster penge).
  auto_update_ai boolean not null default true,
  -- Dato (dansk tid) for seneste kørsel. Sættes, når kørslen STARTER, så en
  -- fejl ikke får den til at starte igen og igen samme dag.
  last_update_date date,
  last_update_at timestamptz,
  -- Kørslens plan og fremdrift: {running, steps, done, total, current, errors, finishedAt}.
  -- Browseren kører ét skridt ad gangen, så opdateringen tåler at fanen lukkes.
  update_job jsonb,
  -- Næste skridt i update_job. Et skridt tages med en betinget opdatering
  -- (cursor = n -> n + 1), så to åbne faner ikke kører samme skridt.
  update_cursor int not null default 0,
  updated_at timestamptz not null default now()
);

alter table budget.investment_settings enable row level security;

create policy "husstanden har fuld adgang til investment_settings"
  on budget.investment_settings
  for all
  using (budget.is_household_member())
  with check (budget.is_household_member());

insert into budget.investment_settings (id) values (1);
