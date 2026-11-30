# Studio Caroline Silva

Sistema de agendamento com catálogo, calendário, área da proprietária e identidade visual do studio.

## Importação para Lovable

A interface está em `public/` e chama as rotas de `/api/` no mesmo domínio. Preserve a capa, os recursos da interface e as regras de disponibilidade e conflito de horários durante a migração.

O servidor original em `studio.mjs` usa um Worker, a base D1 e a autenticação do ChatGPT Sites. Ao importar para Lovable, adapte as rotas e operações ao backend do novo projeto e configure o login e a autorização da proprietária antes da publicação. O acesso administrativo no novo backend deve depender de uma conta autorizada explicitamente. Agendamentos devem continuar a impedir horários sobrepostos na mesma operação que grava a reserva.

A exportação inclui a estrutura inicial do banco e o catálogo demonstrativo. Ajuste os valores, as durações e os horários de atendimento antes de ativar agendamentos reais.

## Desenvolvimento local

Execute `npm run dev` com Node.js 24 e acesse `http://localhost:3000`. A prévia local usa um banco em memória e simula o login. Ela serve apenas ao desenvolvimento.
