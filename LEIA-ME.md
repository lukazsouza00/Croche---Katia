# Controle de Crochê

Página web com 3 telas, mais uma vitrine pública:

| Página | Quem usa | O que faz |
|---|---|---|
| **Cadastrar** | Mãe | Foto + legenda + preço + quantidade → vai pro estoque |
| **Estoque** | Vendedora | Escolhe a peça, informa quem comprou, quantas e em quantas vezes |
| **Financeiro** | As duas | Parcelas do mês por data, atrasadas, botão "Confirmar pagamento", lembrete no WhatsApp |
| **vitrine.html** | Clientes (público) | Mostra as peças em estoque com botão "Quero esta" no WhatsApp |

Custo: **R$ 0**. Vercel (hospedagem) e Supabase (banco + fotos + login), ambos no plano gratuito.

---

## Passo a passo (uns 20 minutos)

### 1. Banco de dados (Supabase)
1. Crie uma conta em **supabase.com** e clique em **New project**. Escolha a região **South America (São Paulo)**.
2. No menu da esquerda, abra **SQL Editor**, cole todo o conteúdo do arquivo `supabase.sql` e clique em **Run**.
3. Vá em **Authentication → Users → Add user → Create new user** e crie um usuário para sua mãe e outro para a vendedora (e-mail + senha, com "Auto Confirm User" marcado).
4. **Importante:** em **Authentication → Sign In / Providers**, desligue **"Allow new users to sign up"**. Assim ninguém consegue criar conta sozinho.
5. Em **Project Settings → API Keys** (e **Data API** para a URL), copie a **Project URL** e a chave **anon** (ou **publishable**).

### 2. Configurar
Abra o arquivo `config.js` e cole a URL e a chave. Aproveite para trocar o nome da loja e o WhatsApp da vitrine.

> A chave anon/publishable é pública por natureza; quem protege os dados são as regras do banco.
> Nunca coloque a chave **service_role / secret** no site.

### 3. Testar no computador (opcional)
Na pasta do projeto, rode `npx serve .` ou `python3 -m http.server` e abra o endereço que aparecer.
Abrir o `index.html` com duplo clique não funciona, porque o navegador bloqueia módulos em `file://`.

### 4. Publicar na Vercel
1. Crie um repositório no **GitHub** e envie estes arquivos (dá para arrastar os arquivos pelo próprio site do GitHub).
2. Em **vercel.com**, clique em **Add New → Project**, importe o repositório e use Framework Preset: **Other** (não há build).
3. Clique em **Deploy**. O endereço fica algo como `croche-da-mae.vercel.app`, e você pode trocar o nome em Settings → Domains.

### 5. No celular
Abra o endereço no celular e use **"Adicionar à tela inicial"**. A página passa a abrir como um aplicativo.

---

## Bom saber
- **Supabase pausa projetos gratuitos parados por cerca de 7 dias.** Se isso acontecer, é só entrar no painel e clicar em *Restore*; nenhum dado se perde. Com uso semanal, isso não acontece.
- As fotos são reduzidas para no máximo 1200 px antes de subir (cerca de 150–300 KB cada). O espaço grátis comporta milhares de peças.
- **Parcelas:** os centavos que sobram ficam na última parcela (R$ 100 em 3x = 33,33 + 33,33 + 33,34). Os vencimentos são mensais a partir da data do 1º pagamento.
- **Cancelar venda** (no Financeiro) apaga as parcelas e devolve a peça ao estoque.
- **Arquivar** uma peça tira ela do estoque e da vitrine, mas o histórico de vendas continua.

- **Erro "permission denied for table ..."**: rode o arquivo `supabase-permissoes.sql` no SQL Editor (já incluído no `supabase.sql` para instalações novas).

## Próximos passos possíveis
- Vários vendedores, cada um vendo só as próprias vendas (as vendas já guardam quem vendeu).
- Comissão por vendedora.
- Categorias na vitrine (tapetes, bolsas, jogos de banheiro…).
