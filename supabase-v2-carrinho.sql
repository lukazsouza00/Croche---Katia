-- =====================================================================
-- Versão 2: carrinho, papéis (dona / vendedora) e limite de parcelas
--
-- Rode DEPOIS do supabase.sql e do supabase-permissoes.sql.
-- Cole tudo no SQL Editor do Supabase e clique em "Run".
-- Pode rodar mais de uma vez sem problema. Vendas já feitas são mantidas.
-- =====================================================================

-- ---------- 1. Equipe: quem é dona e quem é vendedora ----------

create table if not exists equipe (
  email  text primary key,               -- e-mail de login (ex.: katia@croche.app)
  nome   text not null,
  papel  text not null check (papel in ('dona', 'vendedora'))
);

insert into equipe (email, nome, papel) values
  ('katia@croche.app',   'Katia',   'dona'),
  ('liliane@croche.app', 'Liliane', 'vendedora')
on conflict (email) do update set nome = excluded.nome, papel = excluded.papel;

-- Papel de quem está logado ('dona', 'vendedora' ou null se não for da equipe)
create or replace function meu_papel() returns text
language sql stable security definer set search_path = public as $$
  select papel from equipe where email = lower(auth.jwt() ->> 'email')
$$;

create or replace function eh_dona() returns boolean
language sql stable set search_path = public as $$
  select coalesce(meu_papel() = 'dona', false)
$$;

create or replace function eh_equipe() returns boolean
language sql stable set search_path = public as $$
  select meu_papel() is not null
$$;

-- ---------- 2. Configurações (a Katia define o parcelamento máximo) ----------

create table if not exists configuracoes (
  id            int primary key default 1 check (id = 1),   -- só existe uma linha
  max_parcelas  int not null default 3 check (max_parcelas between 1 and 24)
);
insert into configuracoes (id) values (1) on conflict (id) do nothing;

-- ---------- 3. Itens da venda (uma venda pode ter várias peças) ----------

create table if not exists venda_itens (
  id              uuid primary key default gen_random_uuid(),
  venda_id        uuid not null references vendas(id) on delete cascade,
  produto_id      uuid references produtos(id),
  produto_legenda text not null,
  quantidade      int not null check (quantidade > 0),
  preco_unitario  numeric(10,2) not null,
  subtotal        numeric(10,2) not null
);
create index if not exists venda_itens_venda_idx on venda_itens (venda_id);

-- Vendas antigas (de uma peça só) ganham o seu item, para o cancelamento funcionar igual
insert into venda_itens (venda_id, produto_id, produto_legenda, quantidade, preco_unitario, subtotal)
select v.id, v.produto_id, v.produto_legenda, v.quantidade, v.preco_unitario, v.total
from vendas v
where not exists (select 1 from venda_itens i where i.venda_id = v.id);

-- Em vendas de carrinho o preço fica em cada item
alter table vendas alter column preco_unitario drop not null;

-- ---------- 4. Registrar venda do carrinho ----------
-- p_itens: [{"produto_id": "...", "quantidade": 2}, ...]
-- Tudo de uma vez: venda + itens + parcelas + baixa no estoque. Se algo falhar, nada é gravado.

drop function if exists registrar_venda(uuid, text, text, int, int, date);

create or replace function registrar_venda_carrinho(
  p_cliente             text,
  p_telefone            text,
  p_itens               jsonb,
  p_num_parcelas        int,
  p_primeiro_vencimento date
) returns uuid
language plpgsql
security definer          -- a vendedora não mexe direto nas tabelas; só por aqui
set search_path = public
as $$
declare
  v_max      int;
  v_total    numeric(10,2) := 0;
  v_qtd      int := 0;
  v_parcela  numeric(10,2);
  v_venda    uuid;
  v_resumo   text;
  v_prod     produtos%rowtype;
  it         record;
  i          int;
begin
  if not eh_equipe() then
    raise exception 'Usuário sem permissão para vender';
  end if;
  if coalesce(trim(p_cliente), '') = '' then
    raise exception 'Informe quem comprou';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'O carrinho está vazio';
  end if;
  if p_num_parcelas is null or p_num_parcelas < 1 or p_num_parcelas > 24 then
    raise exception 'Número de parcelas inválido';
  end if;
  if p_primeiro_vencimento is null then
    raise exception 'Informe a data do 1º pagamento';
  end if;

  select max_parcelas into v_max from configuracoes where id = 1;
  if not eh_dona() and p_num_parcelas > coalesce(v_max, 1) then
    raise exception 'Parcelamento máximo permitido: %x', coalesce(v_max, 1);
  end if;

  insert into vendas (produto_id, produto_legenda, cliente, telefone, quantidade,
                      preco_unitario, total, num_parcelas, vendedor_id, vendedor_email)
  values (null, '', trim(p_cliente), nullif(trim(p_telefone), ''), 1,
          null, 0, p_num_parcelas, auth.uid(), auth.jwt() ->> 'email')
  returning id into v_venda;

  -- junta itens repetidos e trava os produtos sempre na mesma ordem
  for it in
    select (e ->> 'produto_id')::uuid as produto_id, sum((e ->> 'quantidade')::int) as qtd
    from jsonb_array_elements(p_itens) e
    group by 1
    order by 1
  loop
    if it.qtd is null or it.qtd < 1 then
      raise exception 'Quantidade inválida';
    end if;
    select * into v_prod from produtos where id = it.produto_id for update;
    if not found or not v_prod.ativo then
      raise exception 'Uma das peças não está mais no estoque';
    end if;
    if v_prod.quantidade < it.qtd then
      raise exception 'Só há % unidade(s) de "%" no estoque', v_prod.quantidade, v_prod.legenda;
    end if;

    insert into venda_itens (venda_id, produto_id, produto_legenda, quantidade, preco_unitario, subtotal)
    values (v_venda, v_prod.id, v_prod.legenda, it.qtd, v_prod.preco, v_prod.preco * it.qtd);

    update produtos set quantidade = quantidade - it.qtd where id = v_prod.id;
    v_total := v_total + v_prod.preco * it.qtd;
    v_qtd   := v_qtd + it.qtd;
  end loop;

  select string_agg(case when quantidade > 1 then quantidade || '× ' || produto_legenda
                         else produto_legenda end, ', ' order by produto_legenda)
    into v_resumo
  from venda_itens where venda_id = v_venda;

  update vendas set produto_legenda = v_resumo, quantidade = v_qtd, total = v_total
  where id = v_venda;

  v_parcela := trunc(v_total / p_num_parcelas, 2);   -- os centavos que sobram vão na última
  for i in 1..p_num_parcelas loop
    insert into parcelas (venda_id, numero, valor, vencimento)
    values (
      v_venda,
      i,
      case when i = p_num_parcelas then v_total - v_parcela * (p_num_parcelas - 1) else v_parcela end,
      (p_primeiro_vencimento + make_interval(months => i - 1))::date
    );
  end loop;

  return v_venda;
end;
$$;

-- ---------- 5. Cancelar venda (só a dona; devolve todas as peças ao estoque) ----------

create or replace function cancelar_venda(p_venda_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not eh_dona() then
    raise exception 'Só a Katia pode cancelar vendas';
  end if;
  perform 1 from vendas where id = p_venda_id for update;
  if not found then
    raise exception 'Venda não encontrada';
  end if;
  update produtos p set quantidade = p.quantidade + i.quantidade
  from venda_itens i
  where i.venda_id = p_venda_id and p.id = i.produto_id;
  delete from vendas where id = p_venda_id;
end;
$$;

revoke execute on function meu_papel() from public, anon;
revoke execute on function eh_dona() from public, anon;
revoke execute on function eh_equipe() from public, anon;
revoke execute on function registrar_venda_carrinho(text, text, jsonb, int, date) from public, anon;
revoke execute on function cancelar_venda(uuid) from public, anon;
grant  execute on function meu_papel() to authenticated;
grant  execute on function eh_dona() to authenticated;
grant  execute on function eh_equipe() to authenticated;
grant  execute on function registrar_venda_carrinho(text, text, jsonb, int, date) to authenticated;
grant  execute on function cancelar_venda(uuid) to authenticated;

-- ---------- 6. Permissões das tabelas novas ----------

grant select on equipe to authenticated;
grant select, update on configuracoes to authenticated;
grant select, insert, update, delete on venda_itens to authenticated;
revoke all on equipe, configuracoes, venda_itens from anon;

-- ---------- 7. Regras (RLS) ----------
-- Katia (dona): pode tudo.
-- Liliane (vendedora): só vê o estoque e registra vendas (pela função acima).
--   Não cadastra peças, não vê o financeiro, não cancela vendas.

alter table equipe        enable row level security;
alter table configuracoes enable row level security;
alter table venda_itens   enable row level security;

drop policy if exists "equipe produtos"      on produtos;
drop policy if exists "equipe ve produtos"   on produtos;
drop policy if exists "dona edita produtos"  on produtos;
drop policy if exists "equipe vendas"        on vendas;
drop policy if exists "dona vendas"          on vendas;
drop policy if exists "equipe parcelas"      on parcelas;
drop policy if exists "dona parcelas"        on parcelas;
drop policy if exists "dona itens"           on venda_itens;
drop policy if exists "ve proprio papel"     on equipe;
drop policy if exists "equipe le config"     on configuracoes;
drop policy if exists "dona muda config"     on configuracoes;

create policy "equipe ve produtos"  on produtos      for select to authenticated using (eh_equipe());
create policy "dona edita produtos" on produtos      for all    to authenticated using (eh_dona()) with check (eh_dona());
create policy "dona vendas"         on vendas        for all    to authenticated using (eh_dona()) with check (eh_dona());
create policy "dona parcelas"       on parcelas      for all    to authenticated using (eh_dona()) with check (eh_dona());
create policy "dona itens"          on venda_itens   for all    to authenticated using (eh_dona()) with check (eh_dona());
create policy "ve proprio papel"    on equipe        for select to authenticated using (email = lower(auth.jwt() ->> 'email') or eh_dona());
create policy "equipe le config"    on configuracoes for select to authenticated using (eh_equipe());
create policy "dona muda config"    on configuracoes for update to authenticated using (eh_dona()) with check (eh_dona());
-- (a política "vitrine publica" de produtos continua valendo para visitantes)

-- ---------- 8. Fotos: só a dona envia e apaga ----------

drop policy if exists "equipe envia fotos" on storage.objects;
drop policy if exists "equipe apaga fotos" on storage.objects;
drop policy if exists "dona envia fotos"   on storage.objects;
drop policy if exists "dona apaga fotos"   on storage.objects;

create policy "dona envia fotos" on storage.objects for insert to authenticated with check (bucket_id = 'fotos' and public.eh_dona());
create policy "dona apaga fotos" on storage.objects for delete to authenticated using (bucket_id = 'fotos' and public.eh_dona());
