-- =====================================================================
-- Correção: "permission denied for table produtos"
--
-- Projetos novos do Supabase não liberam automaticamente as tabelas
-- criadas pelo SQL Editor para o site. Este script dá essa permissão.
-- Quem pode ver/alterar o quê continua sendo decidido pelas regras (RLS)
-- do supabase.sql: equipe logada pode tudo, visitante só vê a vitrine.
--
-- Cole no SQL Editor do Supabase e clique em "Run". Pode rodar mais de
-- uma vez sem problema.
-- =====================================================================

-- Equipe logada (Katia e Liliane)
grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on produtos, vendas, parcelas to authenticated;

-- Visitante da vitrine: só leitura de produtos (o RLS limita às peças ativas e com estoque)
grant select on produtos to anon;

-- Garantia: visitante não mexe em vendas nem parcelas
revoke all on vendas, parcelas from anon;
