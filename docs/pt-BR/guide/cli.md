# Referência da CLI (`otto`)

`@getcortexlabs/otto-cli` expõe o binário `otto` para gestão de chaves, fingerprint por plataforma, empacotamento Webpack 5, verificação offline e servidor local de testes. Todos os comandos aceitam `--json` e `--help`.

## `otto keygen`

Gera chave privada Ed25519 PKCS8 (`0600`), chave pública PEM e snippet `publicKeys` para `otto.config.json`. Recusa gravar chaves dentro de `src/`, `app/`, `App_Resources/` ou `platforms/` por padrão.

```sh
otto keygen --key-id prod-2026 --out-dir ~/.otto-keys
```

## `otto fingerprint`

Calcula o contrato nativo por plataforma, grava baselines (`--write-baseline`), atualiza `otto.config.json` (`--write-config`) ou compara contra um baseline (`--baseline`, retornando código `2` em caso de drift).

```sh
otto fingerprint --platform android --project . \
  --write-baseline ./otto.baseline.android.json --write-config
```

## `otto pack`

Empacota um bundle Webpack 5 ou `@nativescript/vite` preparado (`platforms/.../app` ou fallback `.ns-vite-build/<platform>`), valida entrada (`main` / `.mjs` / `.js` / `.cjs`), bloqueia snapshots V8 legados no Android (`libsnapshot.so`, `TNSSnapshot.blob`, `useV8Snapshot: true`, exceto com `--allow-snapshot`), bloqueia symlinks e binários nativos (`.dex`, `.jar`, `.aar`, `.so`, `.blob`, `.framework`, `AndroidManifest.xml`, `Info.plist`, `metadata-*.bin`, `treeNodeStream.dat`), checa drift contra `--baseline` e assina `manifest.json` com Ed25519.

```sh
otto pack --platform ios --project . --baseline ./otto.baseline.ios.json \
  --release-id ota-105 --private-key ~/.otto-keys/prod-2026.private.pem \
  --key-id prod-2026 --out ./dist-otto/ota-105
```

## `otto verify`

Gate offline de CI que valida schema, assinatura Ed25519 (`--public-key` ou `--config`), compatibilidade contra `--baseline`, tamanhos exatos e SHA-256 de 100% dos arquivos em `<bundle>/files/`.

```sh
otto verify --bundle ./dist-otto/ota-105 --config ./otto.config.json \
  --baseline ./otto.baseline.ios.json
```

## `otto serve`

Inicia o servidor local HTTP/TLS com 9 modos de resposta e injeção de falha. Veja [Servidor local de falhas](/pt-BR/guide/fixture-server).

## `otto publish`

No Otto Console, cadastre o identificador do app, fixe a chave pública de release exibida por `otto keygen` e crie um token de publicação. Salve o token como `OTTO_TOKEN` no terminal ou nos secrets da CI. Envie um pacote gerado por `otto pack`.

```sh
otto publish --bundle ./dist-otto --endpoint https://otto.getcortexlabs.com/api/publish --channel beta
```

Novos apps começam com `beta` e `production`. Responsáveis podem criar outros canais em **Configurações → App**. Use um canal cadastrado e ativo: letras minúsculas, números e hífens, começando por letra, até 48 caracteres; `all` é reservado. O SDK precisa usar exatamente o mesmo nome. A CLI confere os arquivos do pacote antes do envio. O Otto verifica a assinatura do manifesto com a chave fixada. O servidor aceita até 32 MiB de arquivos por pacote. Repetir a mesma publicação preserva pausas e rollbacks feitos depois. Use `--json` para obter o recibo em JSON.

Anexe o fingerprint do build nativo exato ao publicar:

```sh
otto publish --bundle ./dist-otto --endpoint https://otto.getcortexlabs.com/api/publish --channel internal --fingerprint ./otto.baseline.ios.json
```

`--fingerprint` aceita o JSON original salvo por `otto fingerprint --write-baseline`. A CLI confere os hashes das seções, contrato de runtime, plataforma e build alvo antes do envio. O Otto repete a conferência e salva o relatório junto da publicação. O relatório opcional fica separado do pacote assinado e não altera sua assinatura. O limite é de 2 MiB e 10.000 entradas. Chaves privadas de assinatura continuam locais.

### Operando uma release no Console

**Releases → Comparar** compara inventários assinados da mesma plataforma: arquivos adicionados, alterados, removidos e idênticos, tamanhos dos pacotes, IDs das chaves e destinos nativos. Bytes idênticos indicam potencial de reuso; o reuso real depende dos arquivos presentes em cada aparelho.

**Releases → Compatibilidade** reúne rotas nativas, resultados de consultas reais e uma simulação com as mesmas regras de `/api/check`. O ensaio não emite diretivas nem salva relatos. Consultas reais são agrupadas por hora UTC e resultado: até 2.000 grupos por app por 7 dias, com os últimos 200 exibidos no Console. IDs de instalação entram no cálculo de rollout, mas não são armazenados nesses diagnósticos. As contagens representam consultas, não aparelhos únicos.

Importe outro fingerprint nessa tela para comparar runtime, plugins nativos, recursos nativos, metadados gerados e bindings estáticos. A importação pelo navegador também aceita o resultado `{ fingerprint, diff }` de `fingerprint --json`. Um relatório `static-only` está incompleto: faça o build nativo e gere novamente antes de decidir a compatibilidade. Os relatórios são fornecidos pela equipe e não atestam um binário instalado. Cada app guarda até 100 relatórios nativos distintos.

**Atividade** preserva bytes baixados e reaproveitados, arquivos, duração de preparação, tentativas de inicialização e destino da recuperação automática. As métricas seguem os filtros em todos os eventos retidos, não apenas na página atual; a Visão geral usa as últimas 24 horas. Relatos antigos sem métricas continuam visíveis e ficam fora dos totais. O envio é best effort: não são métricas de adoção por aparelhos únicos ou faturamento.

Arquivar um canal interrompe novas publicações e diretivas por ele, preservando histórico e pacotes baixados. Restaurar retoma as regras de entrega salvas. Responsáveis gerenciam canais; publicadores despacham releases e importam relatórios nativos; leitores consultam e simulam. Cada app pode ter até 20 canais, incluindo os arquivados.
