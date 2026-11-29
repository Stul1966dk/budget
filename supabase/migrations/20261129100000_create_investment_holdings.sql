-- Beholdningen fra bankens Performance filer (gevinst/tab pr. værdipapir).
-- Én række for husstanden: hver upload erstatter den forrige. links husker,
-- hvilket papir på listen bankens navne hører til, og overlever nye uploads.
create table budget.investment_holdings (
  id int primary key default 1 check (id = 1),
  -- [{name, primo, transactions, dividends, ultimo, realised, unrealised, total}]
  holdings jsonb not null default '[]'::jsonb check (jsonb_typeof(holdings) = 'array'),
  files int not null default 0 check (files >= 0),
  -- null = ingen filer indlæst.
  imported_at timestamptz,
  -- { "bankens navn": "papirets id" eller "" for "ikke på listen" }
  links jsonb not null default '{}'::jsonb check (jsonb_typeof(links) = 'object'),
  updated_at timestamptz not null default now()
);

alter table budget.investment_holdings enable row level security;

create policy "husstanden har fuld adgang til investment_holdings"
  on budget.investment_holdings
  for all
  using (budget.is_household_member())
  with check (budget.is_household_member());

insert into budget.investment_holdings (id) values (1);
