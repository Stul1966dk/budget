-- "Skjul samtale" under Rådgiver: beskeder slettes ikke længere, men får et
-- tidspunkt for hvornår de blev skjult. Skjulte beskeder vises ikke som
-- standard, men rådgiveren får dem stadig med som historik.
-- RLS-policyen på tabellen gælder uændret.
alter table budget.advisor_messages
  add column hidden_at timestamptz;
