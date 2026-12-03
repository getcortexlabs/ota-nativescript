# Roadmap e escopo futuro

Todos os quatro marcos da v0.1 (**M0** a **M3**) estão concluídos e validados em builds release de iOS e Android físico.

## Marcos concluídos

| Marco                                   | Escopo                                                                                                                                            | Status                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **M0: Viabilidade e Contrato** (#2–#5)  | Workspaces, protocolo assinado + vetores RFC 8032, spikes nativos iOS e Android                                                                   | <StatusBadge status="verified" label="Concluído" /> |
| **M1: SDK On-Device** (#6–#10)          | Máquina de estados, CryptoKit & Google Tink, downloader em streaming, staging atômico + GC, upgrade de loja, API `updates` e hook `after-prepare` | <StatusBadge status="verified" label="Concluído" /> |
| **M2: Compatibilidade e CLI** (#11–#12) | Fingerprint por plataforma (5 seções), detecção de drift nativo e CLI `ota-ns` (`keygen`, `fingerprint`, `pack`, `verify`, `serve`)               | <StatusBadge status="verified" label="Concluído" /> |
| **M3: Validação e Docs v0.1** (#13–#14) | 8/8 cenários no app NativeScript-Vue 3 + Mavis + Jolt (iOS 26.2 + Android 16 físico R8) e documentação operacional em VitePress + Jolt            | <StatusBadge status="verified" label="Concluído" /> |

## Próximas etapas (`stage:later`)

- <StatusBadge status="beta" label="Beta" /> **Suporte a NativeScript 9.1 Vite / Rollup ([#15](https://github.com/getcortexlabs/ota-nativescript/issues/15))**
- <StatusBadge status="beta" label="Beta" /> **Compatibilidade com Android V8 heap snapshots ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))**
- <StatusBadge status="beta" label="Beta" /> **Reúso incremental de assets por hash entre releases ([#17](https://github.com/getcortexlabs/ota-nativescript/issues/17))**
- <StatusBadge status="beta" label="Beta" /> **Integração Orbit + CLI Mavis** — canais gerenciados, rollouts graduais, histórico de releases e setup guiado.
