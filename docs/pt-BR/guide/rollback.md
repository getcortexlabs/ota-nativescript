# Rollback e limites de dados persistidos

`otto-nativescript` garante recuperação offline do **código JavaScript e dos assets atualizáveis**. Conhecer os limites operacionais é essencial antes de rodar em produção.

<OttoRecoveryLab />

## Ciclo de recuperação antes do V8

1. **Upgrade de binário da loja:** se `targetBuild` ou `runtimeContract` mudar, o bootstrapper limpa ponteiros OTA, remove `releases/` antigas e inicia o novo bundle embarcado imediatamente.
2. **Candidato não confirmado:** se `pendingLaunch` ainda estiver marcado no próximo boot, `markReady()` não concluiu. Ao atingir `maxLaunchAttempts`, a release entra em `failedReleaseIds`, grava `lastRecovery` e volta offline para `confirmedReleaseId` (ou para o bundle embarcado).
3. **Promoção:** chamar `updates.markReady()` na primeira tela utilizável confirma o candidato offline.

## Limites explícitos

### 1. Fechar o app durante a abertura parece um boot não confirmado

O código nativo só sabe se `updates.markReady()` rodou antes do processo encerrar. Se o usuário fechar o app no meio da splash screen, a próxima abertura verá um `pendingLaunch` não confirmado.

- Chame `updates.markReady()` cedo — logo após montar a primeira tela útil — sem nunca depender de rede.
- O padrão `maxLaunchAttempts: 1` prioriza recuperação rápida; apps com cold start mais longo podem usar `2`.

### 2. Rollback de código NÃO desfaz alterações em dados locais

::: danger Regra de dados persistidos
Voltar o JavaScript para a versão anterior **não reverte** migrações de SQLite, chaves alteradas em `ApplicationSettings`, arquivos em cache ou mudanças já enviadas ao servidor.
:::

- Faça apenas **migrações aditivas** (novas colunas opcionais ou novas tabelas) em releases OTA.
- Reserve alterações destrutivas de schema local (remover/renomear colunas) para um novo binário publicado nas lojas.
- Leia estruturas JSON persistidas de forma defensiva para tolerar campos desconhecidos.

### 3. Sem troca a quente no meio da sessão

`otto-nativescript` não troca módulos JS enquanto telas, listeners e navegação estão vivos. Todo download ocorre em segundo plano e ativa apenas no próximo cold launch completo.
