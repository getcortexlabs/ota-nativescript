# Roadmap e escopo futuro

Todos os quatro marcos da v0.1 (**M0** a **M3**) estão concluídos e validados em builds release de iOS e Android físico.

## Marcos concluídos

| Marco                                                        | Escopo                                                                                                                                                                        | Status                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **M0: Viabilidade e Contrato** (#2–#5)                       | Workspaces, protocolo assinado + vetores RFC 8032, spikes nativos iOS e Android                                                                                               | <StatusBadge status="verified" label="Concluído" /> |
| **M1: SDK On-Device** (#6–#10)                               | Máquina de estados, CryptoKit & Google Tink, downloader em streaming, staging atômico + GC, upgrade de loja, API `updates` e hook `after-prepare`                             | <StatusBadge status="verified" label="Concluído" /> |
| **M2: Compatibilidade e CLI** (#11–#12)                      | Fingerprint por plataforma (5 seções), detecção de drift nativo e CLI `ota-ns` (`keygen`, `fingerprint`, `pack`, `verify`, `serve`)                                           | <StatusBadge status="verified" label="Concluído" /> |
| **M3: Validação e Docs v0.1** (#13–#14)                      | 8/8 cenários no app NativeScript-Vue 3 + Mavis + Jolt (iOS 26.2 + Android 16 físico R8) e documentação operacional em VitePress + Jolt                                        | <StatusBadge status="verified" label="Concluído" /> |
| **Vite 8, Snapshots V8 Android e Reúso de Assets** (#15–#17) | Validação 8/8 em `@nativescript/vite` 8.0.24 (ESM nativo), bloqueio de snapshots V8 legados + prova de `codeCache: true` no Android e reúso local por hash (>99% de economia) | <StatusBadge status="verified" label="Concluído" /> |

## Próximas integrações de ecossistema

- <StatusBadge status="beta" label="Beta" /> **Otto Console** — workspaces, equipe, canais, publicação imutável, rollouts graduais, diagnóstico de entrega, fingerprints nativos, relatos e instalações observadas. Proteção opcional e limpeza com carência ficam nas configurações do app. A validação do domínio e SMTP depende da configuração da hospedagem. Veja [Operando o Otto](./otto).
- <StatusBadge status="beta" label="Beta" /> **CLI da Mavis (`getcortexlabs/mavis-ui#493`)** — comandos guiados `init` / `publish` encapsulando `ota-ns keygen`, `fingerprint`, `pack`, `verify` e upload direto para o Otto.
