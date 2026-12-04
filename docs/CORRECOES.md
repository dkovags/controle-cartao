# Correções preparadas pelo Claude

Cada pacote de correção de dados é um documento do Firestore em `data/<ambiente>/correcoes/<id>`
(`data/main` = produção, `data/homolog` = homologação), com os campos `titulo`, `descricao`, `criadoEm` e `ops`.
Até 04/12/2026 eram arquivos `.json` publicados no site, legíveis por qualquer pessoa; agora as regras do Firestore
só deixam ler quem tem a permissão "Gerir usuários" e só o administrador fixo grava (o Claude grava com o login dele).
O administrador aplica ou recusa cada pacote no menu **Correções**. Um pacote decidido não aparece de novo (registro no campo `corr` do documento).

Operações suportadas (cada uma confere o valor esperado em `de` antes de alterar):

| op | campos |
|---|---|
| `compra.alterar` | `id`, `de` (campos esperados), `para` (campos novos) |
| `compra.incluir` | `compra` (registro completo) |
| `compra.excluir` | `id`, `de` |
| `loja.renomear` | `de`, `para` (nomes de loja) |
| `baixa.alterar` | `mes`, `de` (`amount`/`date` esperados), `para` |
| `baixa.incluir` | `mes`, `baixa` |
| `baixa.excluir` | `mes`, `de` |
