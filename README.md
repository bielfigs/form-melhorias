# Formulário de Melhorias — Wise Imob

Front em HTML/React (arquivo único, sem build) + API Express + banco Supabase.

## Estrutura

```
.
├── public/
│   ├── index.html          # o formulário inteiro
│   └── icone-colorido.png  # coloque a logo aqui
├── src/
│   ├── server.js           # Express, CORS, helmet, rate limit
│   ├── routes.js           # endpoints
│   ├── schema.js           # validação Zod
│   └── supabase.js         # cliente (service_role)
├── supabase/schema.sql     # tabelas, RLS, função de gravação e views
├── teste.mjs               # bateria de testes com Supabase simulado
├── .env.example
└── package.json
```

## Passo a passo

**1. Criar o banco**

Painel do Supabase → SQL Editor → cole `supabase/schema.sql` inteiro → Run.

Isso cria as tabelas `respostas` e `melhorias`, a função `registrar_resposta()` e as views de leitura. Pode rodar de novo depois sem quebrar nada.

**2. Configurar as variáveis**

```bash
cp .env.example .env
```

Em Settings → API do Supabase, copie a *Project URL* e a chave **service_role**. Gere o `ADMIN_TOKEN` com:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**3. Rodar**

```bash
npm install
npm start
```

Formulário em `http://localhost:3000`, API em `http://localhost:3000/api`.

**4. Conferir**

```bash
npm run teste   # ou: node teste.mjs
```

Roda 19 verificações contra um Supabase falso, sem tocar no banco real.

## Endpoints

| Método | Rota                  | Acesso  | Descrição |
| ------ | --------------------- | ------- | --------- |
| POST   | `/api/respostas`      | público | Grava uma resposta. Máx. 10 envios por IP a cada 15 min |
| GET    | `/api/respostas`      | admin   | Lista paginada. Filtros: `pagina`, `limite`, `imobiliaria`, `volume`, `notaMin`, `notaMax` |
| GET    | `/api/respostas/:id`  | admin   | Uma resposta com seus textos |
| DELETE | `/api/respostas/:id`  | admin   | Exclui (os textos vão junto) |
| GET    | `/api/estatisticas`   | admin   | Nota média, distribuição e recorte por volume |
| GET    | `/api/health`         | público | Status do servidor e do banco |

Rotas admin exigem o header `Authorization: Bearer SEU_ADMIN_TOKEN`.

```bash
curl http://localhost:3000/api/estatisticas -H "Authorization: Bearer SEU_ADMIN_TOKEN"
```

## Contrato entre front e API

O front só mostra a tela de "Respostas registradas" se a API devolver:

```json
{ "sucesso": true, "id": "uuid-do-registro", "criadoEm": "2026-01-01T00:00:00Z" }
```

O `id` vem do banco. Sem ele, o front trata como falha e pede reenvio. Se você mexer no formato da resposta do POST, ajuste o bloco de confirmação no `index.html` junto.

## Hospedar o front separado da API

Em `public/index.html`, no bloco `CONFIG`:

```js
API_URL: "https://sua-api.exemplo.com",
```

E preencha `CORS_ORIGIN` no `.env` com o domínio do front.

## Notas

- A chave `service_role` ignora RLS e dá acesso total ao banco. Ela vive **apenas** no servidor, nunca no HTML.
- RLS está ligado nas duas tabelas e sem nenhuma policy, de propósito: isso bloqueia `anon` e `authenticated` por completo. O acesso às views também foi revogado desses papéis — senão a API pública do Supabase leria tudo.
- O campo aberto não tem limite de caracteres. O que segura abuso é o teto do corpo da requisição (`LIMITE_CORPO`, padrão 256kb) e o máximo de 10 textos por envio.
- `ip_address` e `user_agent` são gravados para auditoria. Para não coletar, remova as duas colunas do `schema.sql` e os campos correspondentes da função `registrar_resposta()`.
