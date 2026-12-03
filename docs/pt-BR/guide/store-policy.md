# Regras e limites das lojas

Elegibilidade técnica para OTA é diferente das políticas de revisão da App Store e da Google Play. O SDK aplica travas técnicas (bloqueando binários nativos e drift de runtime), mas o conteúdo publicado continua sujeito às políticas das lojas.

## Apple App Store (Seção 2.5.2)

As diretrizes da App Store permitem carregar scripts interpretados (JavaScript) e assets atualizáveis desde que:

- A atualização **não altere o propósito principal do aplicativo** nem introduza funcionalidades relevantes fora do escopo revisado pela Apple.
- O bundle use apenas APIs nativas já compiladas no binário aprovado (nunca baixando binários Mach-O, frameworks ou bibliotecas dinâmicas).
- Não contorne regras de In-App Purchase, declarações de privacidade ou App Tracking Transparency.

## Google Play

As políticas da Google Play proíbem baixar código executável nativo (`.dex`, `.jar`, `.aar`, `.so`, APKs) fora da Play Store. JavaScript interpretado dentro do runtime V8 já instalado e assets estáticos são permitidos mantendo o propósito e a privacidade declarados.

`ota-ns pack` bloqueia automaticamente artefatos binários nativos (`.dex`, `.jar`, `.aar`, `.so`, `.dylib`, `.framework`, `.xcframework`, `AndroidManifest.xml`, `Info.plist`, `metadata-*.bin`, `treeNodeStream.dat`). Novas permissões, SDKs nativos e upgrades do runtime sempre exigem build de loja.
