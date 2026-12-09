-- =====================================================================
-- Controle de Crochê — estrutura do banco (cole tudo no SQL Editor do
-- Supabase e clique em "Run"). Pode rodar uma única vez.
-- Depois rode também o supabase-v2-carrinho.sql.
-- =====================================================================

-- ---------- Tabelas ----------

create table if not exists produtos (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  legenda     text not null,
  preco       numeric(10,2) not null check (preco >= 0),
  quantidade  int not null default 1 check (quantidade >= 0),
  foto_url    text,
  ativo       boolean not null default true   -- false = arquivado (some do estoque e da vitrine)
);

create table if not exists vendas (
  id              uuid primary key default gen_random_uuid(),
  criado_em       timestamptz not null default now(),
  produto_id      uuid references produtos(id),
  produto_legenda text not null,               -- cópia do nome, caso o produto mude depois
  cliente         text not null,
  telefone        text,
  quantidade      int not null check (quantidade > 0),
  preco_unitario  numeric(10,2) not null,
  total           numeric(10,2) not null,
  num_parcelas    int not null check (num_parcelas between 1 and 24),
  vendedor_id     uuid default auth.uid(),
  vendedor_email  text
);

create table if not exists parcelas (
  id          uuid primary key default gen_random_uuid(),
  venda_id    uuid not null references vendas(id) on delete cascade,
  numero      int not null,
  valor       numeric(10,2) not null,
  vencimento  date not null,
  pago_em     timestamptz                       -- null = ainda não pago
);

create index if not exists parcelas_vencimento_idx on parcelas (vencimento);
create index if not exists parcelas_venda_idx      on parcelas (venda_id);
create index if not exists vendas_criado_idx       on vendas (criado_em);

-- ---------- Registrar venda (tudo de uma vez: venda + parcelas + baixa no estoque) ----------

create or replace function registrar_venda(
  p_produto_id          uuid,
  p_cliente             text,
  p_telefone            text,
  p_quantidade          int,
  p_num_parcelas        int,
  p_primeiro_vencimento date
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_prod    produtos%rowtype;
  v_total   numeric(10,2);
  v_parcela numeric(10,2);
  v_venda   uuid;
  i         int;
begin
  if coalesce(trim(p_cliente), '') = '' then
    raise exception 'Informe quem comprou';
  end if;
  if p_quantidade is null or p_quantidade < 1 then
    raise exception 'Quantidade inválida';
  end if;
  if p_num_parcelas is null or p_num_parcelas < 1 or p_num_parcelas > 24 then
    raise exception 'Número de parcelas inválido';
  end if;

  select * into v_prod from produtos where id = p_produto_id for update;
  if not found or not v_prod.ativo then
    raise exception 'Peça não encontrada no estoque';
  end if;
  if v_prod.quantidade < p_quantidade then
    raise exception 'Só há % peça(s) em estoque', v_prod.quantidade;
  end if;

  v_total   := v_prod.preco * p_quantidade;
  v_parcela := trunc(v_total / p_num_parcelas, 2);   -- os centavos que sobram vão na última

  insert into vendas (produto_id, produto_legenda, cliente, telefone, quantidade,
                      preco_unitario, total, num_parcelas, vendedor_email)
  values (p_produto_id, v_prod.legenda, trim(p_cliente), nullif(trim(p_telefone), ''),
          p_quantidade, v_prod.preco, v_total, p_num_parcelas, auth.jwt() ->> 'email')
  returning id into v_venda;

  for i in 1..p_num_parcelas loop
    insert into parcelas (venda_id, numero, valor, vencimento)
    values (
      v_venda,
      i,
      case when i = p_num_parcelas then v_total - v_parcela * (p_num_parcelas - 1) else v_parcela end,
      (p_primeiro_vencimento + make_interval(months => i - 1))::date
    );
  end loop;

  update produtos set quantidade = quantidade - p_quantidade where id = p_produto_id;

  return v_venda;
end;
$$;

-- ---------- Cancelar venda (apaga venda e parcelas e devolve a peça ao estoque) ----------

create or replace function cancelar_venda(p_venda_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v vendas%rowtype;
begin
  select * into v from vendas where id = p_venda_id for update;
  if not found then
    raise exception 'Venda não encontrada';
  end if;
  update produtos set quantidade = quantidade + v.quantidade where id = v.produto_id;
  delete from vendas where id = p_venda_id;
end;
$$;

revoke execute on function registrar_venda(uuid, text, text, int, int, date) from public, anon;
revoke execute on function cancelar_venda(uuid) from public, anon;
grant  execute on function registrar_venda(uuid, text, text, int, int, date) to authenticated;
grant  execute on function cancelar_venda(uuid) to authenticated;

-- ---------- Permissões das tabelas ----------
-- Projetos novos do Supabase não liberam sozinhos as tabelas criadas aqui.

grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on produtos, vendas, parcelas to authenticated;
grant select on produtos to anon;
revoke all on vendas, parcelas from anon;

-- ---------- Segurança (RLS) ----------
-- Quem fez login (mãe e vendedoras) pode tudo.
-- Visitante sem login só enxerga peças ativas e com estoque (para a vitrine).

alter table produtos enable row level security;
alter table vendas   enable row level security;
alter table parcelas enable row level security;

drop policy if exists "equipe produtos" on produtos;
drop policy if exists "vitrine publica" on produtos;
drop policy if exists "equipe vendas"   on vendas;
drop policy if exists "equipe parcelas" on parcelas;

create policy "equipe produtos" on produtos for all    to authenticated using (true) with check (true);
create policy "vitrine publica" on produtos for select to anon          using (ativo and quantidade > 0);
create policy "equipe vendas"   on vendas   for all    to authenticated using (true) with check (true);
create policy "equipe parcelas" on parcelas for all    to authenticated using (true) with check (true);

-- ---------- Fotos (Storage) ----------

insert into storage.buckets (id, name, public)
values ('fotos', 'fotos', true)
on conflict (id) do nothing;

drop policy if exists "equipe envia fotos" on storage.objects;
drop policy if exists "equipe apaga fotos" on storage.objects;

create policy "equipe envia fotos" on storage.objects for insert to authenticated with check (bucket_id = 'fotos');
create policy "equipe apaga fotos" on storage.objects for delete to authenticated using (bucket_id = 'fotos');
